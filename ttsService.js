const https = require('node:https');
const crypto = require('node:crypto');

// Таблицы разбора заголовков MPEG Audio для точного расчёта длительности MP3 (CBR и VBR)
const BITRATES_V1_L3 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const BITRATES_V2_L3 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const SAMPLERATES = {
  3: [44100, 48000, 32000], // MPEG-1
  2: [22050, 24000, 16000], // MPEG-2
  0: [11025, 12000, 8000],  // MPEG-2.5
};

function stripMp3Tags(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return buf;
  let start = 0;
  let end = buf.length;
  // Убираем ведущий ID3v2 (включая опциональный 10-байтовый футер)
  if (end - start > 10 && buf[start] === 0x49 && buf[start + 1] === 0x44 && buf[start + 2] === 0x33) {
    const hasFooter = (buf[start + 5] & 0x10) !== 0;
    const id3Size =
      ((buf[start + 6] & 0x7f) << 21) |
      ((buf[start + 7] & 0x7f) << 14) |
      ((buf[start + 8] & 0x7f) << 7) |
      (buf[start + 9] & 0x7f);
    const nextStart = start + 10 + id3Size + (hasFooter ? 10 : 0);
    if (nextStart < end) start = nextStart;
  }
  // Убираем хвостовой ID3v1 (128 байт, начинающихся с "TAG")
  if (end - start > 128 && buf[end - 128] === 0x54 && buf[end - 127] === 0x41 && buf[end - 126] === 0x47) {
    end -= 128;
  }
  return end > start ? buf.subarray(start, end) : buf;
}

function computeMp3DurationMs(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 16) return 0;

  let offset = 0;
  // Пропускаем ID3v2 заголовок, если присутствует
  if (buf.length > 10 && buf[0] === 0x49 && buf[1] === 0x44 && buf[2] === 0x33) {
    const hasFooter = (buf[5] & 0x10) !== 0;
    const id3Size =
      ((buf[6] & 0x7f) << 21) |
      ((buf[7] & 0x7f) << 14) |
      ((buf[8] & 0x7f) << 7) |
      (buf[9] & 0x7f);
    offset = 10 + id3Size + (hasFooter ? 10 : 0);
  }

  let totalMs = 0;
  let frames = 0;

  while (offset + 4 <= buf.length) {
    if (buf[offset] !== 0xff || (buf[offset + 1] & 0xe0) !== 0xe0) {
      offset += 1;
      continue;
    }

    const b1 = buf[offset + 1];
    const b2 = buf[offset + 2];
    const versionBits = (b1 >> 3) & 0x03;
    const layerBits = (b1 >> 1) & 0x03;
    const bitrateIdx = (b2 >> 4) & 0x0f;
    const sampleRateIdx = (b2 >> 2) & 0x03;
    const padding = (b2 >> 1) & 0x01;

    if (versionBits === 1 || layerBits !== 1 || bitrateIdx === 0 || bitrateIdx === 15 || sampleRateIdx === 3) {
      offset += 1;
      continue;
    }

    const sampleRate = SAMPLERATES[versionBits]?.[sampleRateIdx];
    const bitrateKbps = versionBits === 3 ? BITRATES_V1_L3[bitrateIdx] : BITRATES_V2_L3[bitrateIdx];
    if (!sampleRate || !bitrateKbps) {
      offset += 1;
      continue;
    }

    const samplesPerFrame = versionBits === 3 ? 1152 : 576;
    const frameLen = Math.floor(((samplesPerFrame / 8) * (bitrateKbps * 1000)) / sampleRate) + padding;
    if (frameLen < 4 || offset + frameLen > buf.length) {
      break;
    }

    totalMs += (samplesPerFrame / sampleRate) * 1000;
    frames += 1;
    offset += frameLen;
  }

  if (frames > 0 && totalMs > 100) {
    return Math.ceil(totalMs);
  }
  return Math.max(900, Math.ceil((buf.length * 8) / 32));
}

function estimateRussianSpeechDurationMs(text) {
  const clean = String(text || '').trim();
  if (!clean) return 900;
  const words = clean.split(/\s+/).filter(Boolean).length;
  const punctuationPauses = (clean.match(/[.,!?:;—–]/g) || []).length;
  const byChars = clean.length * 82;
  const byWords = words * 450;
  return Math.max(1300, Math.round(Math.max(byChars, byWords) + punctuationPauses * 280 + 350));
}

function splitLongUnit(unit, maxLen) {
  const clean = String(unit || '').trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];

  const pieces = [];
  const clauses = clean.split(/(?<=[,;:\u2014\u2013])\s+/);
  let cur = '';
  const pushWordSplit = (str) => {
    const words = str.split(/\s+/).filter(Boolean);
    let wCur = '';
    for (const w of words) {
      if (w.length > maxLen) {
        if (wCur) {
          pieces.push(wCur);
          wCur = '';
        }
        for (let i = 0; i < w.length; i += maxLen) {
          pieces.push(w.slice(i, i + maxLen));
        }
      } else if (!wCur) {
        wCur = w;
      } else if ((wCur + ' ' + w).length <= maxLen) {
        wCur += ' ' + w;
      } else {
        pieces.push(wCur);
        wCur = w;
      }
    }
    if (wCur) pieces.push(wCur);
  };

  for (const cl of clauses) {
    if (cl.length > maxLen) {
      if (cur) {
        pieces.push(cur);
        cur = '';
      }
      pushWordSplit(cl);
    } else if (!cur) {
      cur = cl;
    } else if ((cur + ' ' + cl).length <= maxLen) {
      cur += ' ' + cl;
    } else {
      pieces.push(cur);
      cur = cl;
    }
  }
  if (cur) pieces.push(cur);
  return pieces;
}

function splitForTts(text, maxLen = 175) {
  const clean = String(text || '').trim();
  if (!clean) return [];
  if (clean.length <= maxLen) return [clean];
  const sentences = clean.split(/(?<=[.!?])\s+/);
  const chunks = [];
  let cur = '';
  for (const s of sentences) {
    if (s.length > maxLen) {
      if (cur) {
        chunks.push(cur);
        cur = '';
      }
      chunks.push(...splitLongUnit(s, maxLen));
    } else if (!cur) {
      cur = s;
    } else if ((cur + ' ' + s).length <= maxLen) {
      cur += ' ' + s;
    } else {
      chunks.push(cur);
      cur = s;
    }
  }
  if (cur) chunks.push(cur);
  return chunks;
}

function fetchGoogleTtsChunk(chunkText, timeoutMs = 3800) {
  return new Promise((resolve, reject) => {
    const encoded = encodeURIComponent(chunkText);
    const reqUrl = `https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=ru&q=${encoded}`;
    const req = https.get(
      reqUrl,
      {
        headers: {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
          Referer: 'https://translate.google.com/',
        },
        timeout: timeoutMs,
      },
      (res) => {
        if (res.statusCode !== 200) {
          res.resume();
          reject(new Error(`GOOGLE_TTS_HTTP_${res.statusCode}`));
          return;
        }
        const parts = [];
        res.on('data', (d) => parts.push(d));
        res.on('end', () => {
          const buf = Buffer.concat(parts);
          if (buf.length < 200) reject(new Error('GOOGLE_TTS_EMPTY'));
          else resolve(buf);
        });
      }
    );
    req.on('timeout', () => {
      req.destroy();
      reject(new Error('GOOGLE_TTS_TIMEOUT'));
    });
    req.on('error', reject);
  });
}

async function synthesizeGoogleTts(text, timeoutMs = 3800) {
  const parts = splitForTts(text);
  const bufs = [];
  for (const part of parts) {
    const raw = await fetchGoogleTtsChunk(part, timeoutMs);
    bufs.push(parts.length > 1 ? stripMp3Tags(raw) : raw);
  }
  return Buffer.concat(bufs);
}

class TtsService {
  constructor() {
    /** @type {Map<string, { id: string, text: string, buffer: Buffer, durationMs: number, provider: string }>} */
    this.cacheByText = new Map();
    /** @type {Map<string, { id: string, text: string, buffer: Buffer, durationMs: number, provider: string }>} */
    this.cacheById = new Map();
    /** @type {Map<string, Promise<object>>} */
    this.inFlight = new Map();
    this.disabled = process.env.MAFIA_DISABLE_REMOTE_TTS === '1';
  }

  getById(id) {
    return this.cacheById.get(String(id || '')) || null;
  }

  async synthesize(rawText) {
    const text = String(rawText || '').trim();
    if (!text) {
      return { id: null, audioUrl: null, durationMs: 800, provider: 'none' };
    }

    const cached = this.cacheByText.get(text);
    if (cached) {
      return {
        id: cached.id,
        audioUrl: `/api/tts/${cached.id}.mp3`,
        durationMs: cached.durationMs,
        provider: cached.provider,
      };
    }

    if (this.disabled) {
      return {
        id: null,
        audioUrl: null,
        durationMs: estimateRussianSpeechDurationMs(text),
        provider: 'estimate',
      };
    }

    if (this.inFlight.has(text)) {
      return this.inFlight.get(text);
    }

    const job = (async () => {
      try {
        const buffer = await synthesizeGoogleTts(text, 3800);
        if (buffer && buffer.length > 200) {
          const id = crypto.createHash('sha1').update(`ru-host:${text}`).digest('hex').slice(0, 16);
          const durationMs = computeMp3DurationMs(buffer);
          const entry = { id, text, buffer, durationMs, provider: 'google-tts' };
          this.cacheByText.set(text, entry);
          this.cacheById.set(id, entry);
          if (this.cacheByText.size > 300) {
            const firstKey = this.cacheByText.keys().next().value;
            const evicted = this.cacheByText.get(firstKey);
            this.cacheByText.delete(firstKey);
            if (evicted) this.cacheById.delete(evicted.id);
          }
          return {
            id,
            audioUrl: `/api/tts/${id}.mp3`,
            durationMs,
            provider: 'google-tts',
          };
        }
      } catch {
        // Нет интернета или сервис недоступен — плавно переходим на браузерную озвучку
      }

      return {
        id: null,
        audioUrl: null,
        durationMs: estimateRussianSpeechDurationMs(text),
        provider: 'browser',
      };
    })().finally(() => {
      this.inFlight.delete(text);
    });

    this.inFlight.set(text, job);
    return job;
  }

  prewarmCommonPhrases() {
    if (this.disabled) return;
    const phrases = [
      'Всем привет, игроки! Раздаю роли',
      'Роли были розданы',
      'Минута окончена. Сейчас город засыпает',
      'Город засыпает',
      'Город засыпает. Просыпается мафия',
      'Мафия сделала свой выбор. Мафия засыпает',
      'Просыпается шериф. Шериф делает свой выбор',
      'Шериф сделал свой выбор. Шериф засыпает',
      'Просыпается доктор',
      'Доктор сделал свой выбор. Доктор засыпает',
      'Город спит... И город просыпается',
      'Этой ночью никто не погиб',
      'Кого вы хотите выставить?',
      'Время окончено',
      'Время закончено',
      'Игра окончена! Победили мирные жители!',
      'Игра окончена! Победила мафия!',
    ];
    (async () => {
      for (const phrase of phrases) {
        try {
          await this.synthesize(phrase);
        } catch {
          break;
        }
      }
    })();
  }
}

module.exports = {
  TtsService,
  computeMp3DurationMs,
  estimateRussianSpeechDurationMs,
};
