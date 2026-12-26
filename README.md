# StudyGuard

**Consent-first contactless focus, eye-strain, and breathing recovery companion** built with the **Presage SmartSpectra SDK** (`@smartspectra/node-sdk`) for the **Presage SmartSpectra SDK Challenge: Round Two** (*Best Thoughtful Real-World Use*).

**[▶ Watch Demo Video (Google Drive)](https://drive.google.com/file/d/1zrYqiEQZE4_ayWu--NJ20rmeimEaxKLO/view?usp=drivesdk)**

## Why StudyGuard?
Students and developers routinely stare at screens for hours without realizing their blink rate has dropped (digital eye strain) or that their breathing and pulse have crept upward during late-night study sessions.

StudyGuard uses your existing webcam—**no wearables, no saved video, no account required**—to turn real-time Presage SmartSpectra signals into calm, practical recovery cues:

- **Personal Baseline Calibration:** Learns *your* resting pulse and breathing rate during the first ~18 seconds rather than relying on generic alarms.
- **20-20-20 Eye-Rest Guard:** Tracks rising-edge blinks in a 60-second rolling window and nudges you to look 20 feet away for 20 seconds when blink rate dips below 10/min or focus hits 20 minutes.
- **60s Box-Breathing Reset:** Surfaces a gentle animated `4-4-4-4` breathing orb when pulse or breathing rises meaningfully above your personal baseline.
- **Consent-First Privacy:** Requires explicit opt-in before any capture starts, runs locally on `127.0.0.1:3040`, never records or uploads video/images, includes an instant **Stop & Release Camera** button, and exports only aggregate JSON metrics.
- **Non-Diagnostic Honesty:** Clearly displays a non-medical wellness notice and unmistakably distinguishes `LIVE SMARTSPECTRA` vs `DEMO SANDBOX` modes.

## Live SmartSpectra Signals Used
- `cardio.pulseRate` + `cardio.arterialPressureTrace` (pulse BPM, confidence, waveform)
- `cardio.hrv` (RMSSD, Baevsky stress index)
- `breathing.rate` + `breathing.upperTrace` (breathing rate & waveform)
- `face.blinking` (rolling blink-rate eye-strain detection)
- `face.talking` (context flag)

## Setup Instructions

### Prerequisites
- Node.js 20+
- A free **Presage SmartSpectra API key** from [physiology.presagetech.com](https://physiology.presagetech.com)

### 1. Install & Build
```bash
git clone https://github.com/subratsahu3/studyguard-smartspectra.git
cd studyguard-smartspectra
npm install
npm run build
```

### 2. Configure API Key
Copy `.env.example` to `.env` and add your key:
```env
SMARTSPECTRA_API_KEY=your_presage_api_key_here
PORT=3040
```

### 3. Run StudyGuard
```bash
npm start
```
Open `http://127.0.0.1:3040` in your browser, check the explicit consent box, choose **Live Webcam (SmartSpectra SDK)** (or **Native Camera** / **Demo Sandbox**), and click **Start Session**.

### 4. Run Unit Tests
```bash
npm test
```

## Privacy & Safety Model
- Explicit opt-in consent gate enforced on both client UI and server (`POST /api/start`).
- Telemetry disabled by default (`enableTelemetry: false`).
- Zero raw video frames, images, or facial screenshots stored on disk.
- Exported summaries contain only aggregated numerical statistics.
- Binds strictly to `127.0.0.1` (localhost).

## Disclaimer
StudyGuard is a general wellness and study-habit utility powered by Presage SmartSpectra SDK. It is **not** a medical device and does not diagnose, treat, cure, or prevent any medical condition.

## License
MIT
