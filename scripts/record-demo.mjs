import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { chromium } from 'playwright-core';

const url = process.env.DEMO_URL || 'http://127.0.0.1:4020';
const outDir = path.resolve('demo');
const framesDir = path.join(outDir, '_frames');
fs.rmSync(framesDir, { recursive: true, force: true });
fs.mkdirSync(framesDir, { recursive: true });

const chromePath = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';

async function showCaption(page, stepTag, text) {
  await page.evaluate(
    ({ stepTag, text }) => {
      let bar = document.getElementById('__demo_caption_bar');
      if (!bar) {
        bar = document.createElement('div');
        bar.id = '__demo_caption_bar';
        bar.style.cssText = [
          'position:fixed',
          'left:50%',
          'bottom:16px',
          'transform:translateX(-50%)',
          'z-index:99999',
          'max-width:90%',
          'padding:10px 18px',
          'border-radius:12px',
          'background:rgba(20,30,27,0.92)',
          'color:#f6f4ef',
          'font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Inter,sans-serif',
          'font-size:15px',
          'line-height:1.35',
          'display:flex',
          'align-items:center',
          'gap:10px',
          'box-shadow:0 8px 28px rgba(0,0,0,0.28)',
          'border:1px solid rgba(123,192,171,0.45)',
          'pointer-events:none',
        ].join(';');
        document.body.appendChild(bar);
      }
      bar.innerHTML = `<span style="background:#2f6f5e;color:#fff;font-weight:700;font-size:12px;padding:3px 8px;border-radius:999px;white-space:nowrap;">${stepTag}</span><span>${text}</span>`;
    },
    { stepTag, text },
  );
}

let frameIndex = 0;
async function recordFor(page, ms, stepMs = 300) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    const file = path.join(framesDir, `frame_${String(frameIndex++).padStart(4, '0')}.png`);
    await page.screenshot({ path: file });
    const elapsed = Date.now() - start;
    if (elapsed < ms) {
      await page.waitForTimeout(Math.min(stepMs, ms - elapsed));
    }
  }
}

const browser = await chromium.launch({
  executablePath: chromePath,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage'],
});

const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
const page = await context.newPage();
await page.goto(url, { waitUntil: 'networkidle' });

await showCaption(
  page,
  'STUDYGUARD',
  'Consent-first contactless focus, eye-strain & breathing companion · Presage SmartSpectra SDK',
);
await recordFor(page, 2600);

await showCaption(
  page,
  'STEP 1 · PRIVACY',
  'Explicit opt-in consent is required before any session starts. Zero video is saved or uploaded.',
);
await page.check('#consentCheckbox');
await recordFor(page, 900);
await page.selectOption('#modeSelect', 'sandbox-demo');
await recordFor(page, 900);
await page.click('#startBtn');

await showCaption(
  page,
  'STEP 2 · CALIBRATE',
  'Demo Sandbox walkthrough: learning your personal resting baseline (pulse, breathing, HRV & blinks).',
);
await recordFor(page, 4500);

await showCaption(
  page,
  'STEP 3 · SIGNALS',
  'Live waveforms & relative focus load track against your own calm norm — not generic alarms.',
);
await recordFor(page, 4500);

await showCaption(
  page,
  'STEP 4 · PACER',
  'Adaptive guidance surfaces a gentle 60s Box-Breathing (4-4-4-4) orb or 20-20-20 Eye-Rest cue.',
);
await page.click('#startBreathBtn');
await recordFor(page, 4800);

await showCaption(
  page,
  'STEP 5 · SAFE EXIT',
  'One-click Stop & Release Camera ends capture cleanly — export only aggregate JSON stats.',
);
await page.evaluate(() => window.scrollTo({ top: document.body.scrollHeight }));
await recordFor(page, 2000);
await page.evaluate(() => window.scrollTo({ top: 0 }));
await page.click('#stopBtn');
await recordFor(page, 2000);

await browser.close();

const mp4Path = path.join(outDir, 'studyguard-demo.mp4');
const fps = Math.max(2, Math.round((frameIndex / 22.2) * 10) / 10);
execSync(
  `ffmpeg -y -framerate ${fps} -i "${path.join(framesDir, 'frame_%04d.png')}" -c:v libx264 -preset fast -crf 22 -pix_fmt yuv420p -r 30 -movflags +faststart "${mp4Path}"`,
  { stdio: 'pipe' },
);
fs.rmSync(framesDir, { recursive: true, force: true });

const stats = fs.statSync(mp4Path);
console.log(`MP4_CREATED=${mp4Path} FRAMES=${frameIndex} FPS=${fps} BYTES=${stats.size}`);
