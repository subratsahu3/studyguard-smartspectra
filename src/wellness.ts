export interface SmartSpectraMetrics {
  cardio?: {
    pulseRate?: Array<{ value?: number | null; confidence?: number | null; stable?: boolean | null }> | null;
    arterialPressureTrace?: Array<{ value?: number | null }> | null;
    hrv?: Array<{
      rmssd?: number | null;
      sdnn?: number | null;
      baevsky?: number | null;
      confidence?: number | null;
      stable?: boolean | null;
    }> | null;
  } | null;
  breathing?: {
    rate?: Array<{ value?: number | null; confidence?: number | null; stable?: boolean | null }> | null;
    upperTrace?: Array<{ value?: number | null }> | null;
  } | null;
  face?: {
    blinking?: Array<{ detected?: boolean | null; stable?: boolean | null }> | null;
    talking?: Array<{ detected?: boolean | null; stable?: boolean | null }> | null;
    expression?: Array<{ scores?: Array<{ type?: number | null; confidence?: number | null }> | null }> | null;
  } | null;
}

export type SignalSource = 'smartspectra-live' | 'smartspectra-file' | 'sandbox-demo';
export type CueType = 'calibrating' | 'optimal' | 'blink-break' | 'breath-reset';

export interface WellnessSnapshot {
  ts: number;
  source: SignalSource;
  pulseBpm: number | null;
  pulseConfidence: number;
  pulseStable: boolean;
  breathingRpm: number | null;
  breathingConfidence: number;
  breathingStable: boolean;
  hrvRmssd: number | null;
  baevskyStress: number | null;
  blinking: boolean;
  blinkRatePerMin: number;
  talking: boolean;
  pulseWaveform: number[];
  breathingWaveform: number[];
  calibrationProgress: number; // 0..1
  baseline: {
    ready: boolean;
    pulseBpm: number | null;
    breathingRpm: number | null;
  };
  loadScore: number; // 0..100 gentle non-diagnostic relative focus load
  cue: {
    type: CueType;
    title: string;
    message: string;
  };
  sessionElapsedSec: number;
  breaksTaken: number;
}

export interface SessionSummary {
  startedAt: string;
  endedAt: string;
  durationSec: number;
  source: SignalSource;
  samplesCount: number;
  baselinePulseBpm: number | null;
  baselineBreathingRpm: number | null;
  avgPulseBpm: number | null;
  avgBreathingRpm: number | null;
  totalBlinks: number;
  avgBlinkRatePerMin: number;
  breaksTaken: number;
  privacyNote: string;
}

function lastItem<T>(arr?: T[] | null): T | undefined {
  return arr && arr.length > 0 ? arr[arr.length - 1] : undefined;
}

function average(nums: number[]): number | null {
  if (nums.length === 0) return null;
  const sum = nums.reduce((acc, v) => acc + v, 0);
  return Math.round((sum / nums.length) * 10) / 10;
}

export interface RawSignalFrame {
  ts: number;
  source: SignalSource;
  pulseBpm: number | null;
  pulseConfidence: number;
  pulseStable: boolean;
  breathingRpm: number | null;
  breathingConfidence: number;
  breathingStable: boolean;
  hrvRmssd: number | null;
  baevskyStress: number | null;
  blinking: boolean;
  talking: boolean;
  pulseWaveform: number[];
  breathingWaveform: number[];
}

export function decodeSmartSpectraMetrics(
  metrics: SmartSpectraMetrics,
  source: 'smartspectra-live' | 'smartspectra-file',
  ts = Date.now(),
): RawSignalFrame {
  const pulse = lastItem(metrics.cardio?.pulseRate);
  const hrv = lastItem(metrics.cardio?.hrv);
  const breath = lastItem(metrics.breathing?.rate);
  const blink = lastItem(metrics.face?.blinking);
  const talk = lastItem(metrics.face?.talking);

  const pulseBpm = pulse?.value != null ? Math.round(pulse.value * 10) / 10 : null;
  const breathingRpm = breath?.value != null ? Math.round(breath.value * 10) / 10 : null;
  const hrvRmssd = hrv?.rmssd != null ? Math.round(hrv.rmssd * 10) / 10 : null;
  const baevskyStress = hrv?.baevsky != null ? Math.round(hrv.baevsky * 10) / 10 : null;

  const pulseWaveform = (metrics.cardio?.arterialPressureTrace ?? [])
    .slice(-24)
    .map((p) => Number((p.value ?? 0).toFixed(3)));
  const breathingWaveform = (metrics.breathing?.upperTrace ?? [])
    .slice(-24)
    .map((p) => Number((p.value ?? 0).toFixed(3)));

  return {
    ts,
    source,
    pulseBpm,
    pulseConfidence: Math.round(pulse?.confidence ?? 0),
    pulseStable: Boolean(pulse?.stable),
    breathingRpm,
    breathingConfidence: Math.round(breath?.confidence ?? 0),
    breathingStable: Boolean(breath?.stable),
    hrvRmssd,
    baevskyStress,
    blinking: Boolean(blink?.detected),
    talking: Boolean(talk?.detected),
    pulseWaveform,
    breathingWaveform,
  };
}

/**
 * Stateful in-memory session tracker that learns the user's personal baseline
 * and emits non-diagnostic focus & recovery cues. Never stores raw video frames.
 */
export class StudyGuardTracker {
  private readonly calibrationMs: number;
  private readonly blinkWindowMs = 60_000;
  private readonly eyeBreakIntervalSec = 20 * 60;

  private sessionStartTs: number | null = null;
  private lastSource: SignalSource = 'sandbox-demo';
  private lastBlinkEdge = false;
  private blinkTimestamps: number[] = [];
  private totalBlinks = 0;

  private calibrationPulses: number[] = [];
  private calibrationBreaths: number[] = [];
  private baselinePulse: number | null = null;
  private baselineBreath: number | null = null;

  private allPulses: number[] = [];
  private allBreaths: number[] = [];
  private samplesCount = 0;
  private breaksTaken = 0;
  private lastBreakTs = 0;

  constructor(options?: { calibrationMs?: number }) {
    this.calibrationMs = options?.calibrationMs ?? 20_000;
  }

  reset(startTs = Date.now(), source: SignalSource = 'sandbox-demo'): void {
    this.sessionStartTs = startTs;
    this.lastSource = source;
    this.lastBlinkEdge = false;
    this.blinkTimestamps = [];
    this.totalBlinks = 0;
    this.calibrationPulses = [];
    this.calibrationBreaths = [];
    this.baselinePulse = null;
    this.baselineBreath = null;
    this.allPulses = [];
    this.allBreaths = [];
    this.samplesCount = 0;
    this.breaksTaken = 0;
    this.lastBreakTs = startTs;
  }

  recordBreakCompleted(ts = Date.now()): void {
    this.breaksTaken += 1;
    this.lastBreakTs = ts;
  }

  ingest(frame: RawSignalFrame): WellnessSnapshot {
    if (this.sessionStartTs === null) {
      this.reset(frame.ts, frame.source);
    }
    this.lastSource = frame.source;
    this.samplesCount += 1;

    const elapsedMs = Math.max(0, frame.ts - (this.sessionStartTs ?? frame.ts));
    const elapsedSec = Math.round(elapsedMs / 1000);

    // Rising-edge blink counting inside a 60s rolling window
    if (frame.blinking && !this.lastBlinkEdge) {
      this.blinkTimestamps.push(frame.ts);
      this.totalBlinks += 1;
    }
    this.lastBlinkEdge = frame.blinking;
    const cutoff = frame.ts - this.blinkWindowMs;
    while (this.blinkTimestamps.length > 0 && this.blinkTimestamps[0] < cutoff) {
      this.blinkTimestamps.shift();
    }

    const effectiveWindowMin = Math.max(0.25, Math.min(1, elapsedMs / this.blinkWindowMs));
    const blinkRatePerMin = elapsedMs < 4_000 ? 0 : Math.round(this.blinkTimestamps.length / effectiveWindowMin);

    // Record readings
    if (frame.pulseBpm != null && frame.pulseBpm > 30 && frame.pulseBpm < 210) {
      this.allPulses.push(frame.pulseBpm);
    }
    if (frame.breathingRpm != null && frame.breathingRpm > 4 && frame.breathingRpm < 45) {
      this.allBreaths.push(frame.breathingRpm);
    }

    // Personal baseline calibration (first N seconds)
    const calibrationProgress = Math.min(1, elapsedMs / this.calibrationMs);
    if (this.baselinePulse === null && calibrationProgress < 1) {
      if (frame.pulseBpm != null) this.calibrationPulses.push(frame.pulseBpm);
      if (frame.breathingRpm != null) this.calibrationBreaths.push(frame.breathingRpm);
    } else if (this.baselinePulse === null && calibrationProgress >= 1) {
      if (this.calibrationPulses.length === 0 && frame.pulseBpm != null) {
        this.calibrationPulses.push(frame.pulseBpm);
      }
      if (this.calibrationBreaths.length === 0 && frame.breathingRpm != null) {
        this.calibrationBreaths.push(frame.breathingRpm);
      }
      this.baselinePulse = average(this.calibrationPulses);
      this.baselineBreath = average(this.calibrationBreaths);
    }

    const baselineReady = calibrationProgress >= 1 && (this.baselinePulse !== null || this.baselineBreath !== null);

    // Relative gentle focus load score (0..100) compared against personal baseline
    let loadScore = 28;
    if (frame.pulseBpm != null) {
      const refPulse = this.baselinePulse ?? 72;
      const pulseDelta = Math.max(-10, frame.pulseBpm - refPulse);
      loadScore += pulseDelta * 2.1;
    }
    if (frame.breathingRpm != null) {
      const refBreath = this.baselineBreath ?? 14;
      const breathDelta = Math.max(-4, frame.breathingRpm - refBreath);
      loadScore += breathDelta * 4.5;
    }
    if (baselineReady && blinkRatePerMin > 0 && blinkRatePerMin < 10) {
      loadScore += 14;
    }
    loadScore = Math.round(Math.max(5, Math.min(100, loadScore)));

    // Adaptive cue decision
    const secSinceBreak = Math.round((frame.ts - this.lastBreakTs) / 1000);
    const pulseElevated =
      baselineReady && this.baselinePulse !== null && frame.pulseBpm !== null && frame.pulseBpm >= this.baselinePulse + 11;
    const breathElevated =
      baselineReady &&
      this.baselineBreath !== null &&
      frame.breathingRpm !== null &&
      frame.breathingRpm >= this.baselineBreath + 4;
    const lowBlinkStrain = baselineReady && elapsedMs >= 20_000 && blinkRatePerMin < 10;
    const twentyMinEyeCheck = secSinceBreak >= this.eyeBreakIntervalSec;

    let cue: WellnessSnapshot['cue'];
    if (!baselineReady) {
      cue = {
        type: 'calibrating',
        title: 'Learning your calm baseline',
        message: 'Sit comfortably and look at your screen for a few seconds so StudyGuard adapts to you.',
      };
    } else if (pulseElevated || breathElevated) {
      cue = {
        type: 'breath-reset',
        title: 'Try a 60s box-breathing reset',
        message: 'Your breathing or pulse is sitting above your session baseline. Inhale 4s, hold 4s, exhale 4s, hold 4s.',
      };
    } else if (lowBlinkStrain || twentyMinEyeCheck) {
      cue = {
        type: 'blink-break',
        title: '20-20-20 eye rest cue',
        message: lowBlinkStrain
          ? `Blink rate dipped to ~${blinkRatePerMin}/min. Look 20 feet away for 20 seconds and blink slowly.`
          : 'You have focused for 20 minutes. Look 20 feet away for 20 seconds to relax your eyes.',
      };
    } else {
      cue = {
        type: 'optimal',
        title: 'Steady focus zone',
        message: 'Signals are tracking close to your personal baseline. Keep your posture relaxed and lighting even.',
      };
    }

    return {
      ts: frame.ts,
      source: frame.source,
      pulseBpm: frame.pulseBpm,
      pulseConfidence: frame.pulseConfidence,
      pulseStable: frame.pulseStable,
      breathingRpm: frame.breathingRpm,
      breathingConfidence: frame.breathingConfidence,
      breathingStable: frame.breathingStable,
      hrvRmssd: frame.hrvRmssd,
      baevskyStress: frame.baevskyStress,
      blinking: frame.blinking,
      blinkRatePerMin,
      talking: frame.talking,
      pulseWaveform: frame.pulseWaveform,
      breathingWaveform: frame.breathingWaveform,
      calibrationProgress: Number(calibrationProgress.toFixed(2)),
      baseline: {
        ready: baselineReady,
        pulseBpm: this.baselinePulse,
        breathingRpm: this.baselineBreath,
      },
      loadScore,
      cue,
      sessionElapsedSec: elapsedSec,
      breaksTaken: this.breaksTaken,
    };
  }

  getSummary(endedAtTs = Date.now()): SessionSummary {
    const startTs = this.sessionStartTs ?? endedAtTs;
    const durationSec = Math.max(0, Math.round((endedAtTs - startTs) / 1000));
    const avgBlinkRatePerMin = durationSec > 0 ? Math.round((this.totalBlinks / durationSec) * 60) : 0;

    return {
      startedAt: new Date(startTs).toISOString(),
      endedAt: new Date(endedAtTs).toISOString(),
      durationSec,
      source: this.lastSource,
      samplesCount: this.samplesCount,
      baselinePulseBpm: this.baselinePulse,
      baselineBreathingRpm: this.baselineBreath,
      avgPulseBpm: average(this.allPulses),
      avgBreathingRpm: average(this.allBreaths),
      totalBlinks: this.totalBlinks,
      avgBlinkRatePerMin,
      breaksTaken: this.breaksTaken,
      privacyNote:
        'Aggregated numerical wellness metrics only. No camera video, images, or facial frames were saved or uploaded by StudyGuard.',
    };
  }
}
