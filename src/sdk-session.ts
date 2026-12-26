import { EventEmitter } from 'node:events';
import {
  breathingMetrics,
  cardioMetrics,
  CameraSelection,
  decodeMetrics,
  faceMetrics,
  FrameTransform,
  PixelFormat,
  ProcessingStatus,
  SmartSpectraLogLevel,
  SmartSpectraSDK,
  type ProcessingStatusValue,
  type ValidationCodeValue,
} from '@smartspectra/node-sdk';
import {
  decodeSmartSpectraMetrics,
  StudyGuardTracker,
  type RawSignalFrame,
  type SessionSummary,
  type SmartSpectraMetrics,
} from './wellness.js';

export type InputMode = 'browser-stream' | 'native-camera' | 'video-file' | 'sandbox-demo';

export interface SessionConfig {
  apiKey?: string;
  inputMode: InputMode;
  cameraId?: string;
  videoPath?: string;
  enableTelemetry: boolean;
  consentAccepted: boolean;
}

const VALIDATION_LABELS: Record<number, string> = {
  0: 'Signal ready',
  1: 'No face found — center your face in the camera frame',
  2: 'Multiple faces detected — keep one person in frame',
  3: 'Face not centered',
  5: 'Lighting too dark — add soft ambient light',
  6: 'Lighting too bright — reduce harsh backlight or glare',
  7: 'Chest not clearly visible — lean back slightly for breathing trace',
  10: 'Camera calibrating...',
  11: 'Frame rate too low',
  12: 'Hold steady for a clean reading',
  13: 'Face too close to camera',
  14: 'Face too far from camera',
  15: 'Face too high in frame',
  16: 'Face too low in frame',
  17: 'Look forward toward your screen',
};

export class StudyGuardSessionManager extends EventEmitter {
  private sdk: SmartSpectraSDK | null = null;
  private mode: InputMode = 'sandbox-demo';
  private demoTimer: NodeJS.Timeout | null = null;
  private lastFrameTsUs = 0;
  private processingStatus: ProcessingStatusValue = ProcessingStatus.kUninitialized;
  private readonly tracker = new StudyGuardTracker({ calibrationMs: 18_000 });

  getCameras() {
    try {
      return SmartSpectraSDK.availableCameras();
    } catch {
      return [];
    }
  }

  getStatus() {
    return {
      sdkVersion: SmartSpectraSDK.version,
      mode: this.mode,
      processingStatus: this.processingStatus,
      active: Boolean(this.sdk || this.demoTimer),
      hasEnvApiKey: Boolean((process.env.SMARTSPECTRA_API_KEY || '').trim()),
      cameras: this.getCameras(),
    };
  }

  getSummary(): SessionSummary {
    return this.tracker.getSummary();
  }

  completeBreak(): SessionSummary {
    this.tracker.recordBreakCompleted();
    return this.tracker.getSummary();
  }

  async start(cfg: SessionConfig): Promise<{ ok: boolean; mode: InputMode; note: string }> {
    await this.stop();

    if (!cfg.consentAccepted) {
      throw new Error('Explicit consent is required before starting StudyGuard.');
    }

    const apiKey = (cfg.apiKey || process.env.SMARTSPECTRA_API_KEY || '').trim();
    if (cfg.inputMode === 'sandbox-demo' || !apiKey) {
      this.mode = 'sandbox-demo';
      this.tracker.reset(Date.now(), 'sandbox-demo');
      this.startSandboxDemo();
      return {
        ok: true,
        mode: 'sandbox-demo',
        note: apiKey
          ? 'Running in clearly labeled Demo Sandbox mode.'
          : 'No SMARTSPECTRA_API_KEY configured — running in clearly labeled Demo Sandbox mode.',
      };
    }

    const sdk = new SmartSpectraSDK({
      apiKey,
      requestedMetrics: [...breathingMetrics, ...cardioMetrics, ...faceMetrics],
      enableAccumulatedOutput: true,
      logLevel: SmartSpectraLogLevel.kWarning,
      enableTelemetry: cfg.enableTelemetry,
    });

    const sourceLabel: 'smartspectra-live' | 'smartspectra-file' =
      cfg.inputMode === 'video-file' ? 'smartspectra-file' : 'smartspectra-live';

    this.tracker.reset(Date.now(), sourceLabel);

    sdk.on('processingStatus', (status: ProcessingStatusValue) => {
      this.processingStatus = status;
      this.emit('status', { processingStatus: status, mode: this.mode });
    });

    sdk.on('validationStatus', (code: ValidationCodeValue, timestampUs: number, hint: string) => {
      const readableHint = hint || VALIDATION_LABELS[Number(code)] || `Validation code ${code}`;
      this.emit('validation', { code, timestampUs, hint: readableHint });
    });

    const handleMetrics = (buf: Buffer) => {
      const decoded = decodeMetrics(buf) as SmartSpectraMetrics;
      const frame = decodeSmartSpectraMetrics(decoded, sourceLabel);
      const snapshot = this.tracker.ingest(frame);
      this.emit('wellness', snapshot);
    };

    sdk.on('metrics', handleMetrics);
    sdk.on('accumulatedMetrics', handleMetrics);

    sdk.on('error', (code, message, retryable) => {
      this.emit('sdkError', { code, message, retryable });
    });

    if (cfg.inputMode === 'native-camera') {
      const selection = cfg.cameraId ? CameraSelection.byId(cfg.cameraId) : CameraSelection.default;
      sdk.useCamera(selection, { width: 640, height: 480, fps: 30 });
    } else if (cfg.inputMode === 'video-file') {
      const videoPath = (cfg.videoPath || process.env.SMARTSPECTRA_VIDEO_PATH || '').trim();
      if (!videoPath) {
        await sdk.destroy();
        throw new Error('videoPath is required when inputMode is video-file.');
      }
      sdk.useFile(videoPath, { interframeDelayMs: 33 });
    } else {
      sdk.useCustomInput(FrameTransform.kNone);
    }

    this.sdk = sdk;
    this.mode = cfg.inputMode;
    this.lastFrameTsUs = 0;
    sdk.start();

    return {
      ok: true,
      mode: cfg.inputMode,
      note: `SmartSpectra SDK v${SmartSpectraSDK.version} started in ${cfg.inputMode} mode.`,
    };
  }

  pushBrowserRgbFrame(rgbBuffer: Buffer, width: number, height: number): boolean {
    if (!this.sdk || this.mode !== 'browser-stream') return false;
    const nowUs = Math.max(Date.now() * 1000, this.lastFrameTsUs + 1000);
    this.lastFrameTsUs = nowUs;
    const stride = width * 3;
    if (rgbBuffer.length < stride * height) return false;
    try {
      return this.sdk.sendFrame(rgbBuffer, width, height, stride, PixelFormat.kRGB, nowUs);
    } catch {
      return false;
    }
  }

  private startSandboxDemo(): void {
    let step = 0;
    this.processingStatus = ProcessingStatus.kRunning;
    this.emit('status', { processingStatus: ProcessingStatus.kRunning, mode: 'sandbox-demo' });

    this.demoTimer = setInterval(() => {
      step += 1;
      const t = step * 0.28;
      // Gently cycles through calm baseline -> mild eye-strain dip -> elevated breathing -> recovery
      const cycle = step % 160;
      const elevated = cycle >= 100 && cycle < 130;
      const strain = cycle >= 68 && cycle < 100;

      const bpm = Number((71 + (elevated ? 15 : 0) + Math.sin(t * 0.5) * 2.5).toFixed(1));
      const rpm = Number((13.5 + (elevated ? 5.5 : 0) + Math.sin(t * 0.35) * 1.1).toFixed(1));
      const rmssd = Number((48 - (elevated ? 16 : 0) + Math.cos(t * 0.3) * 3).toFixed(1));
      const baevsky = Number((88 + (elevated ? 85 : 0) + Math.sin(t * 0.25) * 8).toFixed(1));

      // Trigger realistic blink pulses (fewer blinks during strain segment)
      const blinking = strain ? step % 36 === 0 : step % 14 === 0;

      const frame: RawSignalFrame = {
        ts: Date.now(),
        source: 'sandbox-demo',
        pulseBpm: bpm,
        pulseConfidence: 90,
        pulseStable: true,
        breathingRpm: rpm,
        breathingConfidence: 87,
        breathingStable: true,
        hrvRmssd: rmssd,
        baevskyStress: baevsky,
        blinking,
        talking: false,
        pulseWaveform: Array.from({ length: 18 }, (_, i) =>
          Number((Math.sin(t * 2.2 + i * 0.45) * 0.65 + Math.sin(t * 4.4 + i * 0.9) * 0.2).toFixed(3)),
        ),
        breathingWaveform: Array.from({ length: 18 }, (_, i) =>
          Number((Math.sin(t * 0.65 + i * 0.22)).toFixed(3)),
        ),
      };

      const snapshot = this.tracker.ingest(frame);
      this.emit('wellness', snapshot);
    }, 350);
  }

  async stop(): Promise<void> {
    if (this.demoTimer) {
      clearInterval(this.demoTimer);
      this.demoTimer = null;
    }
    if (this.sdk) {
      const activeSdk = this.sdk;
      this.sdk = null;
      try {
        await activeSdk.stopAsync();
      } catch {}
      try {
        await activeSdk.destroy();
      } catch {}
    }
    this.processingStatus = ProcessingStatus.kIdle;
    this.emit('status', { processingStatus: ProcessingStatus.kIdle, mode: this.mode });
  }
}
