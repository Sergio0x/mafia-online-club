const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { MafiaGameEngine } = require('./gameEngine');
const { TtsService } = require('./ttsService');

const ttsService = new TtsService();

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '';
const PUBLIC_DIR = path.join(__dirname, 'public');

let activePublicUrl = (
  process.env.PUBLIC_URL ||
  process.env.RENDER_EXTERNAL_URL ||
  (process.env.KOYEB_PUBLIC_DOMAIN ? `https://${process.env.KOYEB_PUBLIC_DOMAIN}` : '')
)
  .trim()
  .replace(/\/+$/, '');

const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const BOT_NAMES = [
  'Бот Артур',
  'Бот Алина',
  'Бот Макс',
  'Бот София',
  'Бот Денис',
  'Бот Кира',
  'Бот Роман',
  'Бот Ника',
  'Бот Тимур',
  'Бот Вера',
  'Бот Глеб',
  'Бот Ева',
  'Бот Лев',
  'Бот Мира',
  'Бот Олег',
];

function getIceServers() {
  if (process.env.ICE_SERVERS_JSON) {
    try {
      const parsed = JSON.parse(process.env.ICE_SERVERS_JSON);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    } catch {
      // fall back to defaults
    }
  }
  const servers = [...DEFAULT_ICE_SERVERS];
  if (process.env.TURN_URL) {
    servers.push({
      urls: process.env.TURN_URL,
      username: process.env.TURN_USERNAME || '',
      credential: process.env.TURN_CREDENTIAL || '',
    });
  }
  return servers;
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

/** @type {Map<string, object>} */
const rooms = new Map();

function randomCode(length = 6) {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}

function generateUniqueRoomCode() {
  for (let i = 0; i < 20; i++) {
    const code = randomCode(6);
    if (!rooms.has(code)) return code;
  }
  return randomCode(8);
}

function randomToken() {
  return crypto.randomBytes(16).toString('hex');
}

function sanitizeName(raw) {
  const trimmed = String(raw || '').trim().replace(/\s+/g, ' ');
  return trimmed.slice(0, 24);
}

function sanitizeMessage(raw) {
  return String(raw || '').trim().replace(/\s+/g, ' ').slice(0, 400);
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let total = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

// ---------- Lightweight RFC6455 WebSocket Helpers ----------
function encodeWsFrame(opcode, payloadBuf) {
  const payload = Buffer.isBuffer(payloadBuf) ? payloadBuf : Buffer.from(payloadBuf);
  const len = payload.length;
  let header;
  if (len < 126) {
    header = Buffer.allocUnsafe(2);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = len;
  } else if (len < 65536) {
    header = Buffer.allocUnsafe(4);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 126;
    header.writeUInt16BE(len, 2);
  } else {
    header = Buffer.allocUnsafe(10);
    header[0] = 0x80 | (opcode & 0x0f);
    header[1] = 127;
    header.writeUInt32BE(0, 2);
    header.writeUInt32BE(len, 6);
  }
  return Buffer.concat([header, payload]);
}

function sendWsText(ws, obj) {
  if (!ws || ws.destroyed || !ws.writable) return false;
  try {
    ws.write(encodeWsFrame(0x1, Buffer.from(JSON.stringify(obj), 'utf8')));
    return true;
  } catch {
    return false;
  }
}

function sendWsBinary(ws, buf) {
  if (!ws || ws.destroyed || !ws.writable) return false;
  try {
    ws.write(encodeWsFrame(0x2, buf));
    return true;
  } catch {
    return false;
  }
}

function sendWsPreEncodedFrame(ws, frameBuf, maxBacklog = 256 * 1024) {
  if (!ws || ws.destroyed || !ws.writable) return false;
  // Защита от раздувания памяти на медленных сокетах при реле медиа
  if (ws.writableLength > maxBacklog) return true;
  try {
    ws.write(frameBuf);
    return true;
  } catch {
    return false;
  }
}

function parseWsFrames(wsState, onFrame) {
  while (!wsState.socket.destroyed && wsState.buf.length >= 2) {
    const b0 = wsState.buf[0];
    const b1 = wsState.buf[1];
    const fin = (b0 & 0x80) !== 0;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let len = b1 & 0x7f;
    let offset = 2;

    if (len === 126) {
      if (wsState.buf.length < 4) break;
      len = wsState.buf.readUInt16BE(2);
      offset = 4;
    } else if (len === 127) {
      if (wsState.buf.length < 10) break;
      len = Number(wsState.buf.readBigUInt64BE(2));
      offset = 10;
    }

    if (len > 512 * 1024) {
      wsState.socket.destroy();
      return;
    }

    const maskLen = masked ? 4 : 0;
    if (wsState.buf.length < offset + maskLen + len) break;

    const payload = Buffer.from(wsState.buf.subarray(offset + maskLen, offset + maskLen + len));
    if (masked) {
      const mask = wsState.buf.subarray(offset, offset + 4);
      for (let i = 0; i < payload.length; i++) {
        payload[i] ^= mask[i & 3];
      }
    }

    const restOffset = offset + maskLen + len;
    wsState.buf = restOffset >= wsState.buf.length ? Buffer.alloc(0) : Buffer.from(wsState.buf.subarray(restOffset));

    if (opcode >= 0x8) {
      onFrame(opcode, payload);
      continue;
    }

    if (opcode !== 0x0) {
      wsState.fragOpcode = opcode;
      wsState.fragChunks = [payload];
      wsState.fragBytes = payload.length;
    } else {
      wsState.fragChunks.push(payload);
      wsState.fragBytes = (wsState.fragBytes || 0) + payload.length;
      if (wsState.fragBytes > 512 * 1024) {
        wsState.socket.destroy();
        return;
      }
    }

    if (fin) {
      const full = wsState.fragChunks.length === 1 ? wsState.fragChunks[0] : Buffer.concat(wsState.fragChunks);
      const finalOp = wsState.fragOpcode || 0x1;
      wsState.fragChunks = [];
      wsState.fragOpcode = 0;
      wsState.fragBytes = 0;
      onFrame(finalOp, full);
    }
  }
}

// ---------- Room State ----------
function isPlayerConnected(p) {
  if (p.isBot) return true;
  return p.wsClients.size > 0 || p.clients.size > 0 || Date.now() - p.lastSeen < 12_000;
}

function getRoomPublicState(room, viewerId = null) {
  const players = Array.from(room.players.values())
    .sort((a, b) => a.seat - b.seat)
    .map((p) => ({
      id: p.id,
      name: p.name,
      seat: p.seat,
      isHost: p.id === room.hostId,
      isBot: Boolean(p.isBot),
      ready: p.ready,
      micOn: Boolean(p.micOn),
      camOn: Boolean(p.camOn),
      screenOn: Boolean(p.screenOn),
      screenAudioOn: Boolean(p.screenAudioOn),
      connected: isPlayerConnected(p),
      joinedAt: p.joinedAt,
    }));

  return {
    code: room.code,
    version: room.version,
    publicUrl: activePublicUrl || null,
    hostId: room.hostId,
    locked: room.locked,
    maxPlayers: room.maxPlayers,
    phase: room.phase,
    players,
    messages: room.messages.slice(-80),
    game: room.engine ? room.engine.getPublicStateForViewer(viewerId) : null,
    createdAt: room.createdAt,
  };
}

function sendToPlayer(player, eventName, payload) {
  if (player.isBot) return true;
  let delivered = false;
  if (player.wsClients.size > 0) {
    const msg =
      eventName === 'state'
        ? { type: 'state', version: payload.version, room: payload }
        : { type: eventName, ...payload };
    for (const ws of player.wsClients) {
      if (sendWsText(ws, msg)) {
        delivered = true;
      } else {
        player.wsClients.delete(ws);
      }
    }
  }

  if (player.clients.size > 0) {
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const res of player.clients) {
      if (res.destroyed || res.writableEnded) {
        player.clients.delete(res);
        continue;
      }
      try {
        res.write(frame);
        delivered = true;
      } catch {
        player.clients.delete(res);
      }
    }
  }
  return delivered;
}

function broadcastRoom(room, eventName = 'state', extraPayload = null) {
  if (eventName === 'state') {
    room.version += 1;
    for (const p of room.players.values()) {
      if (!p.isBot) p.lastBroadcastConnected = isPlayerConnected(p);
    }
    for (const player of room.players.values()) {
      if (player.isBot) continue;
      sendToPlayer(player, 'state', getRoomPublicState(room, player.id));
    }
    return;
  }
  for (const player of room.players.values()) {
    if (player.isBot) continue;
    sendToPlayer(player, eventName, extraPayload);
  }
}

function addSystemMessage(room, text) {
  room.messages.push({
    id: randomToken().slice(0, 12),
    type: 'system',
    author: 'Система',
    text,
    ts: Date.now(),
  });
  if (room.messages.length > 140) {
    room.messages.splice(0, room.messages.length - 140);
  }
}

function addBotChatMessage(room, botPlayer, text) {
  if (!botPlayer || !text) return;
  room.messages.push({
    id: randomToken().slice(0, 12),
    type: 'chat',
    authorId: botPlayer.id,
    author: `№${botPlayer.seat} ${botPlayer.name}`,
    isHost: false,
    text,
    ts: Date.now(),
  });
  if (room.messages.length > 140) {
    room.messages.splice(0, room.messages.length - 140);
  }
  broadcastRoom(room);
}

function emitBotSpeech(room, payload) {
  broadcastRoom(room, 'bot-speech', payload);
}

function nextFreeSeat(room) {
  const used = new Set(Array.from(room.players.values()).map((p) => p.seat));
  let seat = 1;
  while (used.has(seat)) seat++;
  return seat;
}

function pickBotName(room) {
  const used = new Set(Array.from(room.players.values()).map((p) => p.name.toLowerCase()));
  for (const candidate of BOT_NAMES) {
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  let idx = 1;
  while (used.has(`бот ${idx}`)) idx++;
  return `Бот ${idx}`;
}

function destroyRoom(room) {
  if (room.engine) {
    room.engine.clearTimer();
    room.engine.clearBotTimers();
  }
  for (const player of room.players.values()) {
    for (const ws of player.wsClients) {
      try { ws.end(); } catch {}
      try { ws.destroy(); } catch {}
    }
    player.wsClients.clear();
    for (const res of player.clients) {
      try { res.end(); } catch {}
    }
    player.clients.clear();
    if (player.relayListeners) player.relayListeners.clear();
    if (Array.isArray(player.pendingSignals)) player.pendingSignals.length = 0;
  }
  rooms.delete(room.code);
}

function clearRelaySubscriptionsFrom(room, subscriberId) {
  for (const other of room.players.values()) {
    if (other.relayListeners.has(subscriberId)) {
      other.relayListeners.delete(subscriberId);
      notifyRelayDemand(other);
    }
  }
}

function notifyRelayDemand(targetPlayer) {
  if (targetPlayer.isBot) return;
  sendToPlayer(targetPlayer, 'relay-demand', { count: targetPlayer.relayListeners.size });
}

function removePlayerFromRoom(room, playerId, reason = 'вышел из комнаты') {
  const player = room.players.get(playerId);
  if (!player) return;

  clearRelaySubscriptionsFrom(room, playerId);

  for (const ws of player.wsClients) {
    sendWsText(ws, { type: 'kicked', reason });
    try { ws.end(); } catch {}
  }
  player.wsClients.clear();

  for (const res of player.clients) {
    try {
      res.write(`event: kicked\ndata: ${JSON.stringify({ reason })}\n\n`);
      res.end();
    } catch {
      // ignore closed stream
    }
  }
  player.clients.clear();
  room.players.delete(playerId);
  addSystemMessage(room, `${player.name} ${reason}.`);

  const humanPlayers = Array.from(room.players.values()).filter((p) => !p.isBot);
  if (humanPlayers.length === 0) {
    destroyRoom(room);
    return;
  }

  if (room.hostId === playerId) {
    const nextHost = humanPlayers.sort((a, b) => a.seat - b.seat)[0];
    if (nextHost) {
      room.hostId = nextHost.id;
      addSystemMessage(room, `Новым хостом назначен ${nextHost.name}.`);
    }
  }

  if (room.engine) {
    room.engine.onPlayerRemoved(playerId);
  }

  broadcastRoom(room);
}

function findPlayerAuthorized(room, playerId, token) {
  if (!playerId || !token) return null;
  const player = room.players.get(playerId);
  if (!player || player.isBot || player.token !== token) return null;
  return player;
}

function deliverSignal(target, fromId, kind, data) {
  if (target.isBot) return;
  const signalPayload = { fromId, kind, data: data ?? null };
  const delivered = sendToPlayer(target, 'signal', signalPayload);
  if (!delivered) {
    if (!Array.isArray(target.pendingSignals)) target.pendingSignals = [];
    target.pendingSignals.push({ payload: signalPayload, ts: Date.now() });
    if (target.pendingSignals.length > 120) {
      target.pendingSignals.shift();
    }
  }
}

function flushPendingSignals(room, player) {
  if (!Array.isArray(player.pendingSignals) || player.pendingSignals.length === 0) return;
  const now = Date.now();
  const queued = player.pendingSignals.splice(0, player.pendingSignals.length);
  for (const entry of queued) {
    if (!entry || !entry.payload) continue;
    // Не проигрываем устаревшие (>20с) WebRTC-сигналы или сигналы от уже вышедших игроков
    if (now - entry.ts > 20_000) continue;
    if (room && !room.players.has(entry.payload.fromId)) continue;
    sendToPlayer(player, 'signal', entry.payload);
  }
}

// Cleanup stale disconnected players, stale queued signals & empty rooms periodically
setInterval(() => {
  const now = Date.now();
  for (const room of Array.from(rooms.values())) {
    let connStatusChanged = false;
    for (const player of Array.from(room.players.values())) {
      if (player.isBot) continue;
      if (Array.isArray(player.pendingSignals) && player.pendingSignals.length > 0) {
        player.pendingSignals = player.pendingSignals.filter(
          (entry) => entry && entry.payload && now - entry.ts <= 20_000 && room.players.has(entry.payload.fromId)
        );
      }
      if (player.wsClients.size === 0 && player.clients.size === 0 && now - player.lastSeen > 5 * 60 * 1000) {
        removePlayerFromRoom(room, player.id, 'отключился по таймауту');
        continue;
      }
      const connNow = isPlayerConnected(player);
      if (connNow !== Boolean(player.lastBroadcastConnected)) {
        connStatusChanged = true;
      }
    }
    if (!rooms.has(room.code)) continue;
    if (room.players.size === 0 || now - room.lastActivity > 6 * 60 * 60 * 1000) {
      destroyRoom(room);
      continue;
    }
    if (connStatusChanged) {
      broadcastRoom(room);
    }
  }
}, 5_000).unref();

// Heartbeat for SSE & WebSocket connections so proxies/tunnels keep streams alive
setInterval(() => {
  const now = Date.now();
  for (const room of rooms.values()) {
    for (const player of room.players.values()) {
      if (player.isBot) continue;
      for (const res of player.clients) {
        if (res.destroyed || res.writableEnded) {
          player.clients.delete(res);
          continue;
        }
        try {
          res.write(': ping\n\n');
        } catch {
          player.clients.delete(res);
        }
      }
      for (const ws of player.wsClients) {
        if (ws.destroyed || !ws.writable || (ws._lastAlive && now - ws._lastAlive > 45_000)) {
          player.wsClients.delete(ws);
          try { ws.destroy(); } catch {}
          if (player.wsClients.size === 0) {
            clearRelaySubscriptionsFrom(room, player.id);
          }
          continue;
        }
        try {
          ws.write(encodeWsFrame(0x9, Buffer.alloc(0)));
        } catch {
          player.wsClients.delete(ws);
          if (player.wsClients.size === 0) {
            clearRelaySubscriptionsFrom(room, player.id);
          }
        }
      }
    }
  }
}, 15_000).unref();

function isLocalRequest(req) {
  const rawHost = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  const hostname = rawHost.replace(/^\[|\]$/g, '').split(':')[0].toLowerCase();
  const hasProxy = Boolean(req.headers['x-forwarded-for'] || req.headers['x-forwarded-host'] || req.headers['via']);
  if (hasProxy && hostname !== 'localhost' && hostname !== '127.0.0.1' && hostname !== '::1') {
    return false;
  }
  return hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '::1';
}

function getLatestOpenRoomCode() {
  let latest = null;
  for (const room of rooms.values()) {
    if (room.locked || room.players.size >= room.maxPlayers) continue;
    if (!latest || room.createdAt >= latest.createdAt) {
      latest = room;
    }
  }
  return latest ? latest.code : null;
}

function serveStatic(req, res, url) {
  const pathname = url.pathname;
  let relPath = pathname === '/' ? '/index.html' : pathname;
  try {
    relPath = decodeURIComponent(relPath);
  } catch {
    res.writeHead(400);
    res.end('Bad request');
    return;
  }

  const resolved = path.resolve(PUBLIC_DIR, `.${relPath}`);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== path.join(PUBLIC_DIR, 'index.html')) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  fs.readFile(resolved, (err, data) => {
    if (err) {
      if (err.code === 'ENOENT') {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
      } else {
        res.writeHead(500);
        res.end('Internal error');
      }
      return;
    }
    const ext = path.extname(resolved).toLowerCase();
    if (ext === '.html') {
      let html = data.toString('utf8');
      const targetRoom = (url.searchParams.get('room') || '').trim().toUpperCase();
      if (/^[A-Z0-9]{4,10}$/.test(targetRoom)) {
        const inject = `<script>window.__AUTO_INVITE_ROOM__=${JSON.stringify(targetRoom)};</script>`;
        html = html.replace('</head>', `  ${inject}\n</head>`);
      }
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext],
        'Cache-Control': 'no-store',
      });
      res.end(html);
      return;
    }

    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.jpg' || ext === '.png' ? 'public, max-age=3600' : 'no-store',
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = url.pathname;

  if (req.method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, {
      ok: true,
      rooms: rooms.size,
      publicUrl: activePublicUrl || null,
      features: ['ws', 'webrtc', 'relay', 'mafia-bot', 'bots', 'swap-seats', 'tts', 'manual-bots'],
      uptimeSec: Math.floor(process.uptime()),
    });
  }

  // GET /api/tts/:id.mp3 — cached Russian host voice clip (с поддержкой Range для iOS Safari)
  const ttsMatch = pathname.match(/^\/api\/tts\/([a-f0-9]{8,32})\.mp3$/);
  if (req.method === 'GET' && ttsMatch) {
    const entry = ttsService.getById(ttsMatch[1]);
    if (!entry) {
      res.writeHead(404);
      res.end('Not found');
      return;
    }
    const buf = entry.buffer;
    const total = buf.length;
    const rangeHeader = req.headers.range;
    if (rangeHeader) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(String(rangeHeader).trim());
      if (m) {
        let start = m[1] ? Number(m[1]) : 0;
        let end = m[2] ? Number(m[2]) : total - 1;
        if (!m[1] && m[2]) {
          start = Math.max(0, total - Number(m[2]));
          end = total - 1;
        }
        if (Number.isFinite(start) && Number.isFinite(end) && start <= end && start < total) {
          end = Math.min(end, total - 1);
          const chunk = buf.subarray(start, end + 1);
          res.writeHead(206, {
            'Content-Type': 'audio/mpeg',
            'Content-Range': `bytes ${start}-${end}/${total}`,
            'Accept-Ranges': 'bytes',
            'Content-Length': chunk.length,
            'Cache-Control': 'public, max-age=86400',
          });
          res.end(chunk);
          return;
        }
        res.writeHead(416, { 'Content-Range': `bytes */${total}` });
        res.end();
        return;
      }
    }
    res.writeHead(200, {
      'Content-Type': 'audio/mpeg',
      'Accept-Ranges': 'bytes',
      'Content-Length': total,
      'Cache-Control': 'public, max-age=86400',
    });
    res.end(buf);
    return;
  }

  if (req.method === 'POST' && pathname === '/api/public-url') {
    if (!isLocalRequest(req)) {
      return sendJson(res, 403, { error: 'Forbidden' });
    }
    try {
      const body = await readJsonBody(req);
      const nextUrl = String(body.publicUrl || '').trim().replace(/\/+$/, '');
      if (/^https:\/\/[a-z0-9.-]+$/i.test(nextUrl)) {
        activePublicUrl = nextUrl;
        for (const room of rooms.values()) {
          broadcastRoom(room);
        }
      }
      return sendJson(res, 200, { ok: true, publicUrl: activePublicUrl || null });
    } catch {
      return sendJson(res, 400, { error: 'Bad request' });
    }
  }

  if (req.method === 'GET' && pathname === '/api/ice-config') {
    return sendJson(res, 200, { iceServers: getIceServers() });
  }

  if (req.method === 'GET' && pathname === '/api/active-invite') {
    const roomCode = !isLocalRequest(req) ? getLatestOpenRoomCode() : null;
    return sendJson(res, 200, { roomCode });
  }

  if (req.method === 'POST' && pathname === '/api/rooms') {
    try {
      const body = await readJsonBody(req);
      const name = sanitizeName(body.name);
      if (!name) {
        return sendJson(res, 400, { error: 'Введите ваше имя перед созданием комнаты.' });
      }
      const maxPlayers = Math.min(20, Math.max(4, Number(body.maxPlayers) || 12));
      const code = generateUniqueRoomCode();
      const playerId = randomToken().slice(0, 12);
      const token = randomToken();

      const room = {
        code,
        version: 1,
        hostId: playerId,
        locked: false,
        maxPlayers,
        phase: 'lobby',
        players: new Map(),
        messages: [],
        engine: null,
        createdAt: Date.now(),
        lastActivity: Date.now(),
      };

      room.engine = new MafiaGameEngine(room, {
        broadcast: broadcastRoom,
        addSystemMessage,
        addBotChatMessage,
        emitBotSpeech,
        synthesizeSpeech: (text) => ttsService.synthesize(text),
      });

      room.players.set(playerId, {
        id: playerId,
        name,
        token,
        seat: 1,
        isBot: false,
        ready: true,
        micOn: false,
        camOn: false,
        screenOn: false,
        screenAudioOn: false,
        lastBroadcastConnected: true,
        pendingSignals: [],
        relayListeners: new Set(),
        joinedAt: Date.now(),
        lastSeen: Date.now(),
        clients: new Set(),
        wsClients: new Set(),
      });

      addSystemMessage(room, `${name} создал комнату и стал хостом.`);
      rooms.set(code, room);

      return sendJson(res, 201, {
        code,
        playerId,
        token,
        room: getRoomPublicState(room, playerId),
      });
    } catch (err) {
      return sendJson(res, 400, { error: err.message === 'INVALID_JSON' ? 'Некорректный JSON.' : 'Ошибка запроса.' });
    }
  }

  const roomMatch = pathname.match(/^\/api\/rooms\/([A-Za-z0-9]{4,10})(?:\/([a-z-]+))?$/);
  if (roomMatch) {
    const code = roomMatch[1].toUpperCase();
    const action = roomMatch[2] || '';
    const room = rooms.get(code);

    if (!room) {
      return sendJson(res, 404, { error: `Комната ${code} не найдена или уже закрыта.` });
    }

    room.lastActivity = Date.now();

    // GET /api/rooms/:code?sinceVersion=N
    if (req.method === 'GET' && !action) {
      const pid = url.searchParams.get('playerId') || '';
      const tok = url.searchParams.get('token') || '';
      const authPlayer = findPlayerAuthorized(room, pid, tok);
      if (authPlayer) {
        authPlayer.lastSeen = Date.now();
      }
      const since = Number(url.searchParams.get('sinceVersion'));
      if (Number.isFinite(since) && since === room.version) {
        return sendJson(res, 200, { unchanged: true, version: room.version });
      }
      return sendJson(res, 200, {
        unchanged: false,
        version: room.version,
        room: getRoomPublicState(room, authPlayer ? authPlayer.id : null),
      });
    }

    // POST /api/rooms/:code/join
    if (req.method === 'POST' && action === 'join') {
      try {
        const body = await readJsonBody(req);

        if (body.playerId && body.token) {
          const existing = findPlayerAuthorized(room, body.playerId, body.token);
          if (existing) {
            const wasBroadcastConnected = Boolean(existing.lastBroadcastConnected);
            const hadStaleMedia = Boolean(
              existing.micOn || existing.camOn || existing.screenOn || existing.screenAudioOn
            );
            // После перезагрузки вкладки (F5) старые медиапотоки закрыты — сбрасываем зависшие флаги
            existing.micOn = false;
            existing.camOn = false;
            existing.screenOn = false;
            existing.screenAudioOn = false;
            existing.lastSeen = Date.now();
            if (!wasBroadcastConnected || hadStaleMedia) {
              broadcastRoom(room);
            }
            return sendJson(res, 200, {
              code,
              playerId: existing.id,
              token: existing.token,
              room: getRoomPublicState(room, existing.id),
            });
          }
        }

        const name = sanitizeName(body.name);
        if (!name) {
          return sendJson(res, 400, { error: 'Введите ваше имя.' });
        }
        if (room.locked) {
          return sendJson(res, 403, { error: 'Хост закрыл вход в эту комнату.' });
        }
        if (room.players.size >= room.maxPlayers) {
          return sendJson(res, 403, { error: 'Комната уже заполнена.' });
        }

        const duplicate = Array.from(room.players.values()).find(
          (p) => p.name.toLowerCase() === name.toLowerCase()
        );
        if (duplicate) {
          return sendJson(res, 409, { error: `Имя «${name}» уже занято в этой комнате.` });
        }

        const playerId = randomToken().slice(0, 12);
        const token = randomToken();
        const seat = nextFreeSeat(room);

        room.players.set(playerId, {
          id: playerId,
          name,
          token,
          seat,
          isBot: false,
          ready: false,
          micOn: false,
          camOn: false,
          screenOn: false,
          screenAudioOn: false,
          lastBroadcastConnected: true,
          pendingSignals: [],
          relayListeners: new Set(),
          joinedAt: Date.now(),
          lastSeen: Date.now(),
          clients: new Set(),
          wsClients: new Set(),
        });

        addSystemMessage(room, `${name} вошёл в комнату (место №${seat}).`);
        broadcastRoom(room);

        return sendJson(res, 200, {
          code,
          playerId,
          token,
          room: getRoomPublicState(room, playerId),
        });
      } catch {
        return sendJson(res, 400, { error: 'Не удалось обработать вход в комнату.' });
      }
    }

    // GET /api/rooms/:code/events
    if (req.method === 'GET' && action === 'events') {
      const playerId = url.searchParams.get('playerId') || '';
      const token = url.searchParams.get('token') || '';
      const player = findPlayerAuthorized(room, playerId, token);
      if (!player) {
        return sendJson(res, 401, { error: 'Нет доступа к событиям комнаты.' });
      }

      if (req.socket && typeof req.socket.setNoDelay === 'function') {
        req.socket.setNoDelay(true);
      }

      res.writeHead(200, {
        'Content-Type': 'text/event-stream; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
        Connection: 'keep-alive',
        'X-Accel-Buffering': 'no',
      });
      if (typeof res.flushHeaders === 'function') {
        res.flushHeaders();
      }

      player.clients.add(res);
      player.lastSeen = Date.now();
      res.write(`event: state\ndata: ${JSON.stringify(getRoomPublicState(room, player.id))}\n\n`);
      flushPendingSignals(room, player);
      if (!player.lastBroadcastConnected) {
        broadcastRoom(room);
      }

      req.on('close', () => {
        player.clients.delete(res);
        player.lastSeen = Date.now();
      });
      return;
    }

    // POST /api/rooms/:code/chat
    if (req.method === 'POST' && action === 'chat') {
      try {
        const body = await readJsonBody(req);
        const player = findPlayerAuthorized(room, body.playerId, body.token);
        if (!player) return sendJson(res, 401, { error: 'Сессия недействительна.' });
        player.lastSeen = Date.now();

        const text = sanitizeMessage(body.text);
        if (!text) return sendJson(res, 400, { error: 'Пустое сообщение.' });

        room.messages.push({
          id: randomToken().slice(0, 12),
          type: 'chat',
          authorId: player.id,
          author: player.name,
          isHost: player.id === room.hostId,
          text,
          ts: Date.now(),
        });
        if (room.messages.length > 140) {
          room.messages.splice(0, room.messages.length - 140);
        }

        broadcastRoom(room);
        return sendJson(res, 200, { ok: true });
      } catch {
        return sendJson(res, 400, { error: 'Ошибка отправки сообщения.' });
      }
    }

    // POST /api/rooms/:code/mafia-chat
    if (req.method === 'POST' && action === 'mafia-chat') {
      try {
        const body = await readJsonBody(req);
        const player = findPlayerAuthorized(room, body.playerId, body.token);
        if (!player) return sendJson(res, 401, { error: 'Сессия недействительна.' });
        player.lastSeen = Date.now();

        const text = sanitizeMessage(body.text);
        if (!text) return sendJson(res, 400, { error: 'Пустое сообщение.' });

        const result = room.engine.handleMafiaChat(player.id, text);
        if (!result.ok) return sendJson(res, 403, { error: result.error });
        return sendJson(res, 200, { ok: true });
      } catch {
        return sendJson(res, 400, { error: 'Ошибка отправки в чат мафии.' });
      }
    }

    // POST /api/rooms/:code/ready
    if (req.method === 'POST' && action === 'ready') {
      try {
        const body = await readJsonBody(req);
        const player = findPlayerAuthorized(room, body.playerId, body.token);
        if (!player) return sendJson(res, 401, { error: 'Сессия недействительна.' });
        player.lastSeen = Date.now();
        player.ready = typeof body.ready === 'boolean' ? body.ready : !player.ready;
        broadcastRoom(room);
        return sendJson(res, 200, { ok: true, ready: player.ready });
      } catch {
        return sendJson(res, 400, { error: 'Ошибка обновления статуса.' });
      }
    }

    // POST /api/rooms/:code/media
    if (req.method === 'POST' && action === 'media') {
      try {
        const body = await readJsonBody(req);
        const player = findPlayerAuthorized(room, body.playerId, body.token);
        if (!player) return sendJson(res, 401, { error: 'Сессия недействительна.' });
        player.lastSeen = Date.now();
        const prevCam = Boolean(player.camOn);
        const prevScreen = Boolean(player.screenOn);
        const prevScreenAudio = Boolean(player.screenAudioOn);
        const prevMic = Boolean(player.micOn);

        if (typeof body.micOn === 'boolean') player.micOn = body.micOn;
        if (typeof body.camOn === 'boolean') player.camOn = body.camOn;
        if (typeof body.screenOn === 'boolean') player.screenOn = body.screenOn;
        if (typeof body.screenAudioOn === 'boolean') player.screenAudioOn = body.screenAudioOn;

        const videoOrScreenChanged =
          prevCam !== Boolean(player.camOn) ||
          prevScreen !== Boolean(player.screenOn) ||
          prevScreenAudio !== Boolean(player.screenAudioOn);
        const micChanged = prevMic !== Boolean(player.micOn);

        if (videoOrScreenChanged) {
          broadcastRoom(room);
        } else if (micChanged) {
          // Лёгкий патч только иконки микрофона — без полной перерисовки сетки у всех игроков!
          room.version += 1;
          const patch = {
            version: room.version,
            playerId: player.id,
            micOn: Boolean(player.micOn),
            camOn: Boolean(player.camOn),
            screenOn: Boolean(player.screenOn),
            screenAudioOn: Boolean(player.screenAudioOn),
          };
          for (const target of room.players.values()) {
            if (target.isBot) continue;
            sendToPlayer(target, 'media-patch', patch);
          }
        }
        return sendJson(res, 200, {
          ok: true,
          micOn: Boolean(player.micOn),
          camOn: Boolean(player.camOn),
          screenOn: Boolean(player.screenOn),
          screenAudioOn: Boolean(player.screenAudioOn),
        });
      } catch {
        return sendJson(res, 400, { error: 'Ошибка обновления медиа-статуса.' });
      }
    }

    // POST /api/rooms/:code/signal
    if (req.method === 'POST' && action === 'signal') {
      try {
        const body = await readJsonBody(req, 64 * 1024);
        const player = findPlayerAuthorized(room, body.playerId, body.token);
        if (!player) return sendJson(res, 401, { error: 'Сессия недействительна.' });
        player.lastSeen = Date.now();

        const toId = String(body.toId || '');
        const kind = String(body.kind || '');
        if (!['offer', 'answer', 'ice', 'request-offer'].includes(kind)) {
          return sendJson(res, 400, { error: 'Неподдерживаемый тип сигнала.' });
        }
        const target = room.players.get(toId);
        if (!target || target.id === player.id) {
          return sendJson(res, 404, { error: 'Получатель сигнала не найден.' });
        }

        deliverSignal(target, player.id, kind, body.data);
        return sendJson(res, 200, { ok: true });
      } catch {
        return sendJson(res, 400, { error: 'Ошибка пересылки WebRTC-сигнала.' });
      }
    }

    // POST /api/rooms/:code/game-action
    if (req.method === 'POST' && action === 'game-action') {
      try {
        const body = await readJsonBody(req);
        const player = findPlayerAuthorized(room, body.playerId, body.token);
        if (!player) return sendJson(res, 401, { error: 'Сессия недействительна.' });
        player.lastSeen = Date.now();

        let actorId = player.id;
        if (body.asBotId) {
          if (player.id !== room.hostId) {
            return sendJson(res, 403, { error: 'Управлять ботами может только хост.' });
          }
          const bot = room.players.get(String(body.asBotId));
          if (!bot || !bot.isBot) {
            return sendJson(res, 404, { error: 'Указанный бот не найден.' });
          }
          actorId = bot.id;
        }

        const type = String(body.type || '');
        let result = { ok: false, error: 'Неизвестное игровое действие.' };

        if (type === 'start') {
          result = room.engine.startGame(player.id);
        } else if (type === 'stop') {
          result = room.engine.stopGame(player.id);
        } else if (type === 'pause') {
          result = room.engine.togglePause(player.id);
        } else if (type === 'skip') {
          result = room.engine.handleHostSkip(player.id);
        } else if (type === 'settings') {
          result = room.engine.updateSettings(player.id, body.settings || {});
        } else if (type === 'toggle-bot-control') {
          result = room.engine.toggleManualBotControl(player.id);
        } else if (type === 'accept-role') {
          result = room.engine.handleAcceptRole(actorId);
        } else if (type === 'accept-all-bots') {
          result = room.engine.handleAcceptAllBots(player.id);
        } else if (type === 'bot-bulk-vote') {
          result = room.engine.handleBotBulkVote(player.id, {
            vote: Boolean(body.vote),
            pass: Boolean(body.pass),
          });
        } else if (type === 'end-speech') {
          result = room.engine.handleEndSpeech(actorId);
        } else if (type === 'nominate') {
          result = room.engine.handleNominate(actorId, {
            targetId: body.targetId,
            abstain: Boolean(body.abstain),
          });
        } else if (type === 'night-action') {
          result = room.engine.handleNightAction(actorId, {
            targetId: body.targetId,
            confirm: Boolean(body.confirm),
          });
        } else if (type === 'vote') {
          result = room.engine.handleVote(actorId, {
            vote: Boolean(body.vote),
            pass: Boolean(body.pass),
          });
        }

        if (!result.ok) {
          return sendJson(res, 400, { error: result.error });
        }
        return sendJson(res, 200, result);
      } catch {
        return sendJson(res, 400, { error: 'Ошибка игрового действия.' });
      }
    }

    // POST /api/rooms/:code/host-action
    if (req.method === 'POST' && action === 'host-action') {
      try {
        const body = await readJsonBody(req);
        const player = findPlayerAuthorized(room, body.playerId, body.token);
        if (!player) return sendJson(res, 401, { error: 'Сессия недействительна.' });
        if (room.hostId !== player.id) {
          return sendJson(res, 403, { error: 'Это действие доступно только хосту комнаты.' });
        }
        player.lastSeen = Date.now();

        if (body.type === 'toggle-lock') {
          room.locked = !room.locked;
          addSystemMessage(
            room,
            room.locked ? 'Хост закрыл вход в комнату.' : 'Хост открыл вход в комнату.'
          );
          broadcastRoom(room);
          return sendJson(res, 200, { ok: true, locked: room.locked });
        }

        if (body.type === 'set-max-players') {
          const nextMax = Math.min(20, Math.max(room.players.size, Number(body.maxPlayers) || 12));
          room.maxPlayers = nextMax;
          addSystemMessage(room, `Хост изменил лимит мест до ${nextMax}.`);
          broadcastRoom(room);
          return sendJson(res, 200, { ok: true, maxPlayers: room.maxPlayers });
        }

        if (body.type === 'add-bot') {
          if (room.engine.state.active && room.engine.state.phase !== 'GAME_OVER') {
            return sendJson(res, 400, { error: 'Добавлять тестовых ботов можно до старта игры.' });
          }
          if (room.players.size >= room.maxPlayers) {
            return sendJson(res, 400, { error: 'Комната заполнена — увеличьте лимит мест.' });
          }
          const botId = `bot_${randomToken().slice(0, 8)}`;
          const botName = pickBotName(room);
          const seat = nextFreeSeat(room);
          room.players.set(botId, {
            id: botId,
            name: botName,
            token: '',
            seat,
            isBot: true,
            ready: true,
            micOn: false,
            camOn: false,
            pendingSignals: [],
            relayListeners: new Set(),
            joinedAt: Date.now(),
            lastSeen: Date.now(),
            clients: new Set(),
            wsClients: new Set(),
          });
          addSystemMessage(room, `Добавлен тестовый игрок ${botName} (место №${seat}).`);
          broadcastRoom(room);
          return sendJson(res, 200, { ok: true, botId, seat });
        }

        if (body.type === 'remove-bot') {
          if (room.engine.state.active && room.engine.state.phase !== 'GAME_OVER') {
            return sendJson(res, 400, { error: 'Убирать ботов можно до старта игры или после завершения.' });
          }
          const bots = Array.from(room.players.values())
            .filter((p) => p.isBot)
            .sort((a, b) => b.seat - a.seat);
          if (bots.length === 0) {
            return sendJson(res, 400, { error: 'В комнате нет тестовых ботов.' });
          }
          removePlayerFromRoom(room, bots[0].id, 'убран хостом');
          return sendJson(res, 200, { ok: true });
        }

        if (body.type === 'swap-seats') {
          if (room.engine.state.active && room.engine.state.phase !== 'GAME_OVER') {
            return sendJson(res, 400, { error: 'Менять игроков местами можно только в лобби.' });
          }
          const sourceId = String(body.sourceId || '');
          const targetId = String(body.targetId || '');
          if (!sourceId || !targetId || sourceId === targetId) {
            return sendJson(res, 400, { error: 'Выберите двух разных игроков.' });
          }
          const src = room.players.get(sourceId);
          const dst = room.players.get(targetId);
          if (!src || !dst) {
            return sendJson(res, 404, { error: 'Один из игроков не найден.' });
          }
          const tmp = src.seat;
          src.seat = dst.seat;
          dst.seat = tmp;
          addSystemMessage(room, `Хост поменял местами ${src.name} (№${src.seat}) и ${dst.name} (№${dst.seat}).`);
          broadcastRoom(room);
          return sendJson(res, 200, { ok: true });
        }

        if (body.type === 'kick') {
          const targetId = String(body.targetId || '');
          if (!targetId || targetId === player.id) {
            return sendJson(res, 400, { error: 'Нельзя исключить самого себя.' });
          }
          if (!room.players.has(targetId)) {
            return sendJson(res, 404, { error: 'Игрок не найден.' });
          }
          removePlayerFromRoom(room, targetId, 'исключён хостом');
          return sendJson(res, 200, { ok: true });
        }

        if (body.type === 'transfer-host') {
          const targetId = String(body.targetId || '');
          const target = room.players.get(targetId);
          if (!target || target.id === player.id || target.isBot) {
            return sendJson(res, 400, { error: 'Выберите живого игрока для передачи прав хоста.' });
          }
          room.hostId = target.id;
          addSystemMessage(room, `${player.name} передал права хоста игроку ${target.name}.`);
          broadcastRoom(room);
          return sendJson(res, 200, { ok: true });
        }

        return sendJson(res, 400, { error: 'Неизвестное действие хоста.' });
      } catch {
        return sendJson(res, 400, { error: 'Ошибка выполнения команды хоста.' });
      }
    }

    // POST /api/rooms/:code/leave
    if (req.method === 'POST' && action === 'leave') {
      try {
        const body = await readJsonBody(req);
        const player = findPlayerAuthorized(room, body.playerId, body.token);
        if (!player) return sendJson(res, 200, { ok: true });
        removePlayerFromRoom(room, player.id, 'покинул комнату');
        return sendJson(res, 200, { ok: true });
      } catch {
        return sendJson(res, 400, { error: 'Ошибка выхода из комнаты.' });
      }
    }

    return sendJson(res, 404, { error: 'Маршрут не найден.' });
  }

  if (req.method === 'GET') {
    return serveStatic(req, res, url);
  }

  res.writeHead(405);
  res.end('Method not allowed');
});

// WebSocket Upgrade for fast signaling + automatic NAT fallback media relay
server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  if (url.pathname !== '/ws') {
    socket.destroy();
    return;
  }

  const code = (url.searchParams.get('code') || '').trim().toUpperCase();
  const playerId = url.searchParams.get('playerId') || '';
  const token = url.searchParams.get('token') || '';
  const room = rooms.get(code);
  const player = room ? findPlayerAuthorized(room, playerId, token) : null;

  const wsKey = req.headers['sec-websocket-key'];
  if (!room || !player || !wsKey) {
    socket.write('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n');
    socket.destroy();
    return;
  }

  const accept = crypto
    .createHash('sha1')
    .update(String(wsKey) + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
    .digest('base64');

  const wsState = {
    socket,
    buf: Buffer.alloc(0),
    fragChunks: [],
    fragOpcode: 0,
    fragBytes: 0,
  };

  const cleanup = () => {
    wsState.buf = Buffer.alloc(0);
    wsState.fragChunks = [];
    wsState.fragBytes = 0;
    if (!player.wsClients.has(socket)) return;
    player.wsClients.delete(socket);
    player.lastSeen = Date.now();
    if (player.wsClients.size === 0) {
      clearRelaySubscriptionsFrom(room, player.id);
    }
  };

  socket.on('close', cleanup);
  socket.on('error', cleanup);

  socket._lastAlive = Date.now();
  try {
    socket.setNoDelay(true);
    socket.write(
      [
        'HTTP/1.1 101 Switching Protocols',
        'Upgrade: websocket',
        'Connection: Upgrade',
        `Sec-WebSocket-Accept: ${accept}`,
        '\r\n',
      ].join('\r\n')
    );
  } catch {
    try { socket.destroy(); } catch {}
    return;
  }

  player.wsClients.add(socket);
  player.lastSeen = Date.now();
  room.lastActivity = Date.now();

  sendWsText(socket, { type: 'state', version: room.version, room: getRoomPublicState(room, player.id) });
  flushPendingSignals(room, player);
  notifyRelayDemand(player);
  if (!player.lastBroadcastConnected) {
    broadcastRoom(room);
  }

  socket.on('data', (chunk) => {
    socket._lastAlive = Date.now();
    wsState.buf = wsState.buf.length === 0 ? chunk : Buffer.concat([wsState.buf, chunk]);
    parseWsFrames(wsState, (opcode, payload) => {
      if (opcode === 0x8) {
        try { socket.end(encodeWsFrame(0x8, Buffer.alloc(0))); } catch {}
        socket.destroy();
        return;
      }
      if (opcode === 0x9) {
        try { socket.write(encodeWsFrame(0xa, payload)); } catch {}
        return;
      }
      if (opcode === 0xa) {
        player.lastSeen = Date.now();
        return;
      }

      player.lastSeen = Date.now();
      room.lastActivity = Date.now();

      if (opcode === 0x1) {
        let msg;
        try {
          msg = JSON.parse(payload.toString('utf8'));
        } catch {
          return;
        }
        if (!msg || typeof msg !== 'object') return;

        if (msg.type === 'ping') {
          sendWsText(socket, { type: 'pong', ts: Date.now() });
          return;
        }

        if (msg.type === 'signal') {
          const toId = String(msg.toId || '');
          const kind = String(msg.kind || '');
          if (!['offer', 'answer', 'ice', 'request-offer'].includes(kind)) return;
          const target = room.players.get(toId);
          if (!target || target.id === player.id) return;
          deliverSignal(target, player.id, kind, msg.data);
          return;
        }

        if (msg.type === 'relay-subscribe') {
          const wanted = new Set(
            Array.isArray(msg.targetIds) ? msg.targetIds.map((id) => String(id)) : []
          );
          for (const other of room.players.values()) {
            if (other.id === player.id || other.isBot) continue;
            const had = other.relayListeners.has(player.id);
            const wants = wanted.has(other.id);
            if (wants && !had) {
              other.relayListeners.add(player.id);
              notifyRelayDemand(other);
            } else if (!wants && had) {
              other.relayListeners.delete(player.id);
              notifyRelayDemand(other);
            }
          }
        }
        return;
      }

      // Binary relay media frame: [1 byte kind (1=voice audio, 2=video, 3=screen audio)][payload]
      if (opcode === 0x2 && payload.length > 1) {
        if (player.relayListeners.size === 0) return;
        const kind = payload[0];
        if (kind !== 1 && kind !== 2 && kind !== 3) return;

        // Строгая серверная проверка медиа-политики игры (ночь / выбывший)
        const policy = room.engine ? room.engine.getMediaPolicy() : null;
        if (policy) {
          if (kind === 1 && policy.forcedMutedIds.includes(player.id)) return;
          if ((kind === 2 || kind === 3) && policy.forcedCamHiddenIds.includes(player.id)) return;
        }

        const idBuf = Buffer.from(player.id, 'utf8');
        const outBuf = Buffer.allocUnsafe(2 + idBuf.length + (payload.length - 1));
        outBuf[0] = kind;
        outBuf[1] = idBuf.length;
        idBuf.copy(outBuf, 2);
        payload.copy(outBuf, 2 + idBuf.length, 1);

        // Кодируем WS-фрейм ОДИН раз для всех слушателей + backpressure drop для медленных сокетов
        const wsFrame = encodeWsFrame(0x2, outBuf);
        const maxBacklog = kind === 2 ? 128 * 1024 : 256 * 1024;

        for (const listenerId of player.relayListeners) {
          const listener = room.players.get(listenerId);
          if (!listener || listener.isBot || listener.wsClients.size === 0) continue;
          for (const targetWs of listener.wsClients) {
            if (!sendWsPreEncodedFrame(targetWs, wsFrame, maxBacklog)) {
              listener.wsClients.delete(targetWs);
            }
          }
        }
      }
    });
  });
});

const onListening = () => {
  console.log(`[mafia-online] Server listening on http://localhost:${PORT}`);
  ttsService.prewarmCommonPhrases();
};

if (HOST) {
  server.listen(PORT, HOST, onListening);
} else {
  server.listen(PORT, onListening);
}
