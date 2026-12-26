---
title: StudyGuard: A Consent-First Focus & Eye-Strain Companion Built with Presage SmartSpectra SDK
published: false
tags: presagechallenge, devchallenge, webdev, wellness
---

*This is a submission for the [Presage SmartSpectra SDK Challenge: Round Two](https://dev.to/t/presagechallenge) — **Best Thoughtful Real-World Use**.*

## What I Built
**StudyGuard** is a local-first, consent-first study and coding wellness companion powered by the **Presage SmartSpectra SDK** (`@smartspectra/node-sdk`).

Students and developers often lose track of how long they have been staring at a screen: blink rates drop (causing dry, tired eyes), breathing becomes shallow, and pulse quietly climbs during exam prep or debugging marathons. StudyGuard turns live, contactless camera signals into calm, actionable micro-recovery cues—without wearables, accounts, or cloud video storage.

### Thoughtful Real-World Safeguards
- **Explicit Consent Gate:** Both the UI and the backend (`/api/start`) block capture until the user explicitly opts in.
- **Zero Video Stored:** Frames are streamed only in memory on `127.0.0.1:3040` and immediately discarded. Exported session summaries contain only aggregate numbers.
- **Personal Baseline Calibration:** Learns *your* resting pulse and breathing rate during the first ~18 seconds rather than triggering generic alarms.
- **Instant Kill Switch:** One-click **Stop & Release Camera** immediately tears down the webcam stream and SDK session.
- **Honest Non-Diagnostic Framing:** Clearly labeled as a wellness utility (not medical advice), with unmistakable `LIVE SMARTSPECTRA` vs `DEMO SANDBOX` mode badges.

## Demo
Watch the captioned walkthrough video on Google Drive:  
**[StudyGuard Demo Walkthrough (Google Drive)](https://drive.google.com/file/d/1zrYqiEQZE4_ayWu--NJ20rmeimEaxKLO/view?usp=drivesdk)**

*Chapters:*
- `0:00` StudyGuard overview
- `0:03` Step 1 — Consent-first privacy gate (no video stored or uploaded)
- `0:06` Step 2 — Personal baseline calibration
- `0:11` Step 3 — Live pulse, breathing, blink & relative focus load tracking
- `0:17` Step 4 — Guided `4-4-4-4` Box-Breathing recovery pacer
- `0:23` Step 5 — One-click **Stop & Release Camera** + aggregate JSON export

*(Note: This walkthrough uses the clearly labeled **Demo Sandbox** mode. For live webcam sensing, clone the repo, add your own free `SMARTSPECTRA_API_KEY` from [physiology.presagetech.com](https://physiology.presagetech.com) into `.env`, and select **Live Webcam (SmartSpectra SDK)**.)*

## SmartSpectra SDK Integration
StudyGuard integrates **`@smartspectra/node-sdk` (`^3.5.0`)** in TypeScript/Node.js:
- Requests `cardioMetrics`, `breathingMetrics`, and `faceMetrics` with `enableAccumulatedOutput: true` and `enableTelemetry: false`.
- Supports three live SDK modes:
  1. `browser-stream`: Streams RGB frames from the browser webcam over a local WebSocket directly into `sdk.sendFrame(..., PixelFormat.kRGB, nowUs)` via `useCustomInput(FrameTransform.kNone)`.
  2. `native-camera`: Direct webcam capture via `sdk.useCamera(...)`.
  3. `video-file`: Replay testing via `sdk.useFile(...)`.
- Maps live signals to real-world recovery cues inside `src/wellness.ts`:
  - **Pulse Rate & HRV** (`cardio.pulseRate`, `cardio.arterialPressureTrace`, `cardio.hrv`)
  - **Breathing Rate & Trace** (`breathing.rate`, `breathing.upperTrace`)
  - **Blink Rate (Eye-Strain Guard)** (`face.blinking` rising-edge counter over a 60s rolling window)
  - Triggers a **20-20-20 Eye-Rest Cue** when blink rate dips below 10/min (or every 20 minutes), and a **60s Box-Breathing Reset (`4-4-4-4`)** when pulse or breathing sits well above the user's personal baseline.

## Code Repository
[https://github.com/subratsahu3/studyguard-smartspectra](https://github.com/subratsahu3/studyguard-smartspectra)

Setup takes 3 commands:
```bash
npm install
npm run build
npm start
```
Then add your free `SMARTSPECTRA_API_KEY` from [physiology.presagetech.com](https://physiology.presagetech.com) to `.env` (see `.env.example`) and open `http://127.0.0.1:3040`.

## Prize Category
**Best Thoughtful Real-World Use**

*(Non-diagnostic wellness project built with Presage SmartSpectra SDK. Unit-tested with Vitest.)*
