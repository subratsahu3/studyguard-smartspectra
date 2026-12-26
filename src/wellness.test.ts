import { describe, expect, it } from 'vitest';
import {
  decodeSmartSpectraMetrics,
  StudyGuardTracker,
  type RawSignalFrame,
} from './wellness.js';

function makeFrame(overrides: Partial<RawSignalFrame> = {}): RawSignalFrame {
  return {
    ts: 0,
    source: 'smartspectra-live',
    pulseBpm: 72,
    pulseConfidence: 90,
    pulseStable: true,
    breathingRpm: 14,
    breathingConfidence: 88,
    breathingStable: true,
    hrvRmssd: 45,
    baevskyStress: 95,
    blinking: false,
    talking: false,
    pulseWaveform: [0, 0.5, 0],
    breathingWaveform: [0, 0.4, 0],
    ...overrides,
  };
}

describe('decodeSmartSpectraMetrics', () => {
  it('extracts latest pulse, breathing, HRV, and blink state', () => {
    const decoded = decodeSmartSpectraMetrics(
      {
        cardio: {
          pulseRate: [{ value: 68.44, confidence: 91.6, stable: true }],
          hrv: [{ rmssd: 42.38, baevsky: 102.1 }],
          arterialPressureTrace: [{ value: 0.12345 }],
        },
        breathing: {
          rate: [{ value: 13.76, confidence: 85.2, stable: true }],
          upperTrace: [{ value: -0.4567 }],
        },
        face: {
          blinking: [{ detected: true }],
          talking: [{ detected: false }],
        },
      },
      'smartspectra-live',
      1000,
    );

    expect(decoded.pulseBpm).toBe(68.4);
    expect(decoded.pulseConfidence).toBe(92);
    expect(decoded.breathingRpm).toBe(13.8);
    expect(decoded.hrvRmssd).toBe(42.4);
    expect(decoded.baevskyStress).toBe(102.1);
    expect(decoded.blinking).toBe(true);
    expect(decoded.pulseWaveform).toEqual([0.123]);
    expect(decoded.breathingWaveform).toEqual([-0.457]);
  });
});

describe('StudyGuardTracker', () => {
  it('calibrates personal baseline before emitting adaptive cues', () => {
    const tracker = new StudyGuardTracker({ calibrationMs: 10_000 });
    const start = 1_000;
    tracker.reset(start, 'smartspectra-live');

    const early = tracker.ingest(makeFrame({ ts: start + 2_000, pulseBpm: 70, breathingRpm: 13 }));
    expect(early.baseline.ready).toBe(false);
    expect(early.cue.type).toBe('calibrating');

    const calibrated = tracker.ingest(makeFrame({ ts: start + 11_000, pulseBpm: 72, breathingRpm: 13 }));
    expect(calibrated.baseline.ready).toBe(true);
    expect(calibrated.baseline.pulseBpm).toBe(70);
    expect(calibrated.baseline.breathingRpm).toBe(13);
  });

  it('triggers a 20-20-20 eye-rest cue when blink rate drops below 10/min', () => {
    const tracker = new StudyGuardTracker({ calibrationMs: 5_000 });
    const start = 0;
    tracker.reset(start, 'smartspectra-live');

    // Calibrate cleanly
    tracker.ingest(makeFrame({ ts: start + 1_000, blinking: true }));
    tracker.ingest(makeFrame({ ts: start + 2_000, blinking: false }));
    const afterStrain = tracker.ingest(makeFrame({ ts: start + 25_000, blinking: false }));

    expect(afterStrain.cue.type).toBe('blink-break');
    expect(afterStrain.blinkRatePerMin).toBeLessThan(10);
  });

  it('triggers a box-breathing reset when pulse rises well above personal baseline', () => {
    const tracker = new StudyGuardTracker({ calibrationMs: 5_000 });
    const start = 0;
    tracker.reset(start, 'smartspectra-live');

    tracker.ingest(makeFrame({ ts: start + 1_000, pulseBpm: 68, breathingRpm: 12 }));
    const stressed = tracker.ingest(makeFrame({ ts: start + 8_000, pulseBpm: 86, breathingRpm: 18 }));

    expect(stressed.cue.type).toBe('breath-reset');
    expect(stressed.loadScore).toBeGreaterThan(50);
  });

  it('tracks completed breaks and exports privacy-safe aggregate summary', () => {
    const tracker = new StudyGuardTracker({ calibrationMs: 5_000 });
    const start = 10_000;
    tracker.reset(start, 'smartspectra-live');

    tracker.ingest(makeFrame({ ts: start + 1_000, blinking: true, pulseBpm: 70, breathingRpm: 13 }));
    tracker.ingest(makeFrame({ ts: start + 6_000, blinking: false, pulseBpm: 74, breathingRpm: 15 }));
    tracker.recordBreakCompleted(start + 7_000);

    const summary = tracker.getSummary(start + 10_000);
    expect(summary.totalBlinks).toBe(1);
    expect(summary.breaksTaken).toBe(1);
    expect(summary.avgPulseBpm).toBe(72);
    expect(summary.avgBreathingRpm).toBe(14);
    expect(summary.privacyNote).toMatch(/No camera video/i);
  });
});
