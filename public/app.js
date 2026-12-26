const consentCheckbox = document.getElementById('consentCheckbox');
const modeSelect = document.getElementById('modeSelect');
const apiKeyInput = document.getElementById('apiKeyInput');
const startBtn = document.getElementById('startBtn');
const stopBtn = document.getElementById('stopBtn');
const modeBadge = document.getElementById('modeBadge');
const sdkBadge = document.getElementById('sdkBadge');
const validationBar = document.getElementById('validationBar');

const pulseVal = document.getElementById('pulseVal');
const pulseConf = document.getElementById('pulseConf');
const pulseBase = document.getElementById('pulseBase');
const breathVal = document.getElementById('breathVal');
const breathConf = document.getElementById('breathConf');
const breathBase = document.getElementById('breathBase');
const blinkVal = document.getElementById('blinkVal');
const blinkState = document.getElementById('blinkState');
const blinkMeter = document.getElementById('blinkMeter');
const loadVal = document.getElementById('loadVal');
const loadMeter = document.getElementById('loadMeter');
const hrvFoot = document.getElementById('hrvFoot');
const calBadge = document.getElementById('calBadge');

const cueCard = document.getElementById('cueCard');
const cueTitle = document.getElementById('cueTitle');
const cueMessage = document.getElementById('cueMessage');
const breathOrb = document.getElementById('breathOrb');
const orbLabel = document.getElementById('orbLabel');
const pacerStatus = document.getElementById('pacerStatus');
const startBreathBtn = document.getElementById('startBreathBtn');
const startEyeBtn = document.getElementById('startEyeBtn');

const webcamVideo = document.getElementById('webcamVideo');
const videoPlaceholder = document.getElementById('videoPlaceholder');
const captureCanvas = document.getElementById('captureCanvas');
const sessionTimer = document.getElementById('sessionTimer');
const breaksCount = document.getElementById('breaksCount');
const exportBtn = document.getElementById('exportBtn');

const pulseCanvas = document.getElementById('pulseWave');
const breathCanvas = document.getElementById('breathWave');

let ws = null;
let mediaStream = null;
let frameTimer = null;
let pacerTimer = null;

function formatTime(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, '0');
  const s = String(sec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function drawWave(canvas, values, color) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);
  if (!values || values.length < 2) return;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = Math.max(0.001, max - min);
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.2;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  values.forEach((v, i) => {
    const x = (i / (values.length - 1)) * (w - 8) + 4;
    const y = h - 8 - ((v - min) / span) * (h - 16);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();
}

function setModeBadge(mode, active) {
  if (!active) {
    modeBadge.textContent = 'Idle';
    modeBadge.className = 'badge badge-idle';
    return;
  }
  if (mode === 'sandbox-demo') {
    modeBadge.textContent = 'DEMO SANDBOX';
    modeBadge.className = 'badge badge-demo';
  } else {
    modeBadge.textContent = 'LIVE SMARTSPECTRA';
    modeBadge.className = 'badge badge-live';
  }
}

function stopCamera() {
  if (frameTimer) {
    clearInterval(frameTimer);
    frameTimer = null;
  }
  if (mediaStream) {
    mediaStream.getTracks().forEach((t) => t.stop());
    mediaStream = null;
  }
  webcamVideo.srcObject = null;
  videoPlaceholder.style.display = 'flex';
}

async function startBrowserWebcamStream() {
  const stream = await navigator.mediaDevices.getUserMedia({
    video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
    audio: false,
  });
  mediaStream = stream;
  webcamVideo.srcObject = stream;
  videoPlaceholder.style.display = 'none';

  const ctx = captureCanvas.getContext('2d', { willReadFrequently: true });
  const cw = captureCanvas.width;
  const ch = captureCanvas.height;

  frameTimer = setInterval(() => {
    if (!ws || ws.readyState !== WebSocket.OPEN || !webcamVideo.videoWidth) return;
    ctx.drawImage(webcamVideo, 0, 0, cw, ch);
    const img = ctx.getImageData(0, 0, cw, ch).data;
    const packet = new Uint8Array(4 + cw * ch * 3);
    const dv = new DataView(packet.buffer);
    dv.setUint16(0, cw, true);
    dv.setUint16(2, ch, true);
    let out = 4;
    for (let i = 0; i < img.length; i += 4) {
      packet[out++] = img[i];
      packet[out++] = img[i + 1];
      packet[out++] = img[i + 2];
    }
    ws.send(packet.buffer);
  }, 66);
}

function applySnapshot(s) {
  pulseVal.textContent = s.pulseBpm != null ? s.pulseBpm.toFixed(1) : '—';
  pulseConf.textContent = s.pulseConfidence ? `${s.pulseConfidence}% conf` : '—';
  pulseBase.textContent = s.baseline.ready && s.baseline.pulseBpm != null
    ? `Baseline: ${s.baseline.pulseBpm} BPM`
    : `Calibrating (${Math.round(s.calibrationProgress * 100)}%)`;

  breathVal.textContent = s.breathingRpm != null ? s.breathingRpm.toFixed(1) : '—';
  breathConf.textContent = s.breathingConfidence ? `${s.breathingConfidence}% conf` : '—';
  breathBase.textContent = s.baseline.ready && s.baseline.breathingRpm != null
    ? `Baseline: ${s.baseline.breathingRpm} br/min`
    : `Calibrating (${Math.round(s.calibrationProgress * 100)}%)`;

  blinkVal.textContent = String(s.blinkRatePerMin);
  blinkState.textContent = s.blinking ? 'Blink!' : 'Tracking';
  const blinkPct = Math.min(100, (s.blinkRatePerMin / 20) * 100);
  blinkMeter.style.width = `${blinkPct}%`;
  blinkMeter.style.background = s.blinkRatePerMin > 0 && s.blinkRatePerMin < 10 ? '#b86f23' : '#2f6f5e';

  loadVal.textContent = String(s.loadScore);
  calBadge.textContent = s.baseline.ready ? 'Baseline ready' : `${Math.round(s.calibrationProgress * 100)}%`;
  loadMeter.style.width = `${s.loadScore}%`;
  loadMeter.style.background = s.loadScore >= 65 ? '#b3483f' : s.loadScore >= 45 ? '#b86f23' : '#2f6f5e';
  hrvFoot.textContent = `HRV RMSSD: ${s.hrvRmssd != null ? s.hrvRmssd : '—'} ms`;

  cueCard.className = `card cue-card cue-${s.cue.type}`;
  cueTitle.textContent = s.cue.title;
  cueMessage.textContent = s.cue.message;

  sessionTimer.textContent = formatTime(s.sessionElapsedSec);
  breaksCount.textContent = String(s.breaksTaken);

  drawWave(pulseCanvas, s.pulseWaveform, '#b3483f');
  drawWave(breathCanvas, s.breathingWaveform, '#2f6f5e');
}

function connectWs() {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  ws = new WebSocket(`${proto}://${location.host}/ws`);
  ws.onmessage = (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === 'init') {
      sdkBadge.textContent = `SmartSpectra v${msg.payload.sdkVersion}`;
      setModeBadge(msg.payload.mode, msg.payload.active);
      if (msg.payload.hasEnvApiKey) {
        apiKeyInput.placeholder = 'Using SMARTSPECTRA_API_KEY from .env';
      }
    } else if (msg.type === 'status') {
      const running = msg.payload.processingStatus === 1 || msg.payload.processingStatus === 2;
      setModeBadge(msg.payload.mode, running);
    } else if (msg.type === 'validation') {
      validationBar.textContent = msg.payload.hint;
    } else if (msg.type === 'sdkError') {
      validationBar.textContent = `SDK notice: ${msg.payload.message}`;
    } else if (msg.type === 'wellness') {
      applySnapshot(msg.payload);
    }
  };
  ws.onclose = () => setTimeout(connectWs, 1500);
}

function runPacer(type) {
  if (pacerTimer) {
    clearInterval(pacerTimer);
    pacerTimer = null;
  }
  const totalSec = type === 'breath' ? 60 : 20;
  let elapsed = 0;

  const tick = async () => {
    elapsed += 1;
    const left = Math.max(0, totalSec - elapsed);
    if (type === 'breath') {
      const phase = (elapsed - 1) % 16;
      if (phase < 4) {
        orbLabel.textContent = 'Inhale';
        breathOrb.style.transform = 'scale(1.16)';
      } else if (phase < 8) {
        orbLabel.textContent = 'Hold';
        breathOrb.style.transform = 'scale(1.16)';
      } else if (phase < 12) {
        orbLabel.textContent = 'Exhale';
        breathOrb.style.transform = 'scale(0.88)';
      } else {
        orbLabel.textContent = 'Hold';
        breathOrb.style.transform = 'scale(0.88)';
      }
      pacerStatus.textContent = `Box breathing · ${left}s remaining`;
    } else {
      orbLabel.textContent = `${left}s`;
      breathOrb.style.transform = elapsed % 2 === 0 ? 'scale(1.06)' : 'scale(0.95)';
      pacerStatus.textContent = `Look 20 ft away & blink slowly · ${left}s`;
    }

    if (left === 0) {
      clearInterval(pacerTimer);
      pacerTimer = null;
      orbLabel.textContent = 'Done';
      breathOrb.style.transform = 'scale(1)';
      pacerStatus.textContent = 'Recovery break logged!';
      const res = await fetch('/api/break/complete', { method: 'POST' });
      const data = await res.json();
      if (data.summary) breaksCount.textContent = String(data.summary.breaksTaken);
    }
  };

  tick();
  pacerTimer = setInterval(tick, 1000);
}

consentCheckbox.addEventListener('change', () => {
  startBtn.disabled = !consentCheckbox.checked;
});

startBtn.addEventListener('click', async () => {
  const inputMode = modeSelect.value;
  const payload = {
    inputMode,
    apiKey: apiKeyInput.value.trim() || undefined,
    consentAccepted: consentCheckbox.checked,
    enableTelemetry: false,
  };
  try {
    const res = await fetch('/api/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) {
      validationBar.textContent = data.error || 'Could not start session.';
      return;
    }
    validationBar.textContent = data.note;
    setModeBadge(data.mode, true);
    startBtn.hidden = true;
    stopBtn.hidden = false;
    if (data.mode === 'browser-stream') {
      await startBrowserWebcamStream();
    }
  } catch (err) {
    validationBar.textContent = `Error: ${err.message}`;
  }
});

stopBtn.addEventListener('click', async () => {
  stopCamera();
  if (pacerTimer) {
    clearInterval(pacerTimer);
    pacerTimer = null;
  }
  const res = await fetch('/api/stop', { method: 'POST' });
  const data = await res.json();
  setModeBadge('sandbox-demo', false);
  startBtn.hidden = false;
  stopBtn.hidden = true;
  validationBar.textContent = 'Session stopped and camera released. Export your summary if you want to keep aggregate stats.';
  if (data.summary) breaksCount.textContent = String(data.summary.breaksTaken);
});

startBreathBtn.addEventListener('click', () => runPacer('breath'));
startEyeBtn.addEventListener('click', () => runPacer('eye'));

exportBtn.addEventListener('click', async () => {
  const res = await fetch('/api/session/summary');
  const summary = await res.json();
  const blob = new Blob([JSON.stringify(summary, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `studyguard-summary-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
});

connectWs();
