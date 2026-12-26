import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer, WebSocket } from 'ws';
import { StudyGuardSessionManager, type InputMode } from './sdk-session.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.resolve(__dirname, '../public');

const app = express();
app.use(express.json({ limit: '256kb' }));
app.use(express.static(publicDir));

const session = new StudyGuardSessionManager();
const server = http.createServer(app);
const wss = new WebSocketServer({ server, path: '/ws' });

function broadcast(type: string, payload: unknown) {
  const msg = JSON.stringify({ type, payload });
  for (const client of wss.clients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  }
}

session.on('wellness', (snap) => broadcast('wellness', snap));
session.on('status', (st) => broadcast('status', st));
session.on('validation', (v) => broadcast('validation', v));
session.on('sdkError', (err) => broadcast('sdkError', err));

wss.on('connection', (ws) => {
  ws.send(JSON.stringify({ type: 'init', payload: session.getStatus() }));

  ws.on('message', (data, isBinary) => {
    if (!isBinary) return;
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer);
    if (buf.length < 5) return;
    // Binary frame protocol: [uint16LE width][uint16LE height][RGB bytes...]
    const width = buf.readUInt16LE(0);
    const height = buf.readUInt16LE(2);
    const rgb = buf.subarray(4);
    if (width > 0 && height > 0) {
      session.pushBrowserRgbFrame(rgb, width, height);
    }
  });
});

app.get('/api/status', (_req, res) => {
  res.json(session.getStatus());
});

app.post('/api/start', async (req, res) => {
  try {
    const body = req.body ?? {};
    const mode = (body.inputMode || 'browser-stream') as InputMode;
    const allowed: InputMode[] = ['browser-stream', 'native-camera', 'video-file', 'sandbox-demo'];
    if (!allowed.includes(mode)) {
      res.status(400).json({ ok: false, error: 'Unsupported input mode.' });
      return;
    }
    const result = await session.start({
      apiKey: typeof body.apiKey === 'string' ? body.apiKey : undefined,
      inputMode: mode,
      cameraId: typeof body.cameraId === 'string' ? body.cameraId : undefined,
      videoPath: typeof body.videoPath === 'string' ? body.videoPath : undefined,
      enableTelemetry: Boolean(body.enableTelemetry),
      consentAccepted: Boolean(body.consentAccepted),
    });
    res.json(result);
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'Unable to start session.',
    });
  }
});

app.post('/api/stop', async (_req, res) => {
  await session.stop();
  res.json({ ok: true, summary: session.getSummary() });
});

app.post('/api/break/complete', (_req, res) => {
  res.json({ ok: true, summary: session.completeBreak() });
});

app.get('/api/session/summary', (_req, res) => {
  res.json(session.getSummary());
});

const port = Number(process.env.PORT || 3040);
server.listen(port, '127.0.0.1', () => {
  console.log(`StudyGuard listening on http://127.0.0.1:${port}`);
});

async function shutdown() {
  await session.stop();
  server.close(() => process.exit(0));
}

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
