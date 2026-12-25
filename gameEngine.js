/**
 * Автономный движок и бот-ведущий для игры в «Мафию».
 * Реализован строго по регламенту:
 * - Настройки ролей хостом: количество мафий (Авто / 1–4), Шериф (вкл/выкл), Доктор (вкл/выкл)
 * - Переключатель управления тестовыми ботами: Авто ↔ Ручное управление хостом (прямо во время партии)
 * - Тихая пауза/продолжение игры без озвучки ведущим
 * - Строгая синхронизация таймеров: «ведущий договорил -> время пошло» (речь ведущего не забирает секунды игрока)
 * - Раздача ролей: анонимный показ по центру экрана с кнопкой «Принять роль»; старт круга только когда ВСЕ приняли
 * - Принудительное управление микрофонами и камерами по фазам
 * - Знакомство (День 1, 60с, без выставлений)
 * - Ночь: Мафия (без жёсткого таймера) -> Шериф (имитация 5-7с если мёртв/выключен) -> Доктор (имитация 5-7с если мёртв/выключен)
 * - Утро, 30с прощальная речь убитого, сдвиг круга на 1 живого игрока вперёд
 * - День 2+: 60с речь, выставление кандидатур (и вопрос «Кого вы хотите выставить?» после минуты)
 * - Оглашение списка и порядка голосования ТОЛЬКО цифрами
 * - Оправдательные речи (30с), голосование (14с на кандидата, досрочный скип, 1 голос, нельзя голосовать за себя)
 * - Автокатастрофа (повторные 30с речи + повторное голосование; при повторной ничьей — ночь)
 */

const { estimateRussianSpeechDurationMs } = require('./ttsService');

const ROLE_LABELS = {
  mafia: 'Мафия',
  don: 'Дон мафии',
  sheriff: 'Шериф',
  doctor: 'Доктор',
  civilian: 'Мирный житель',
};

const BOT_SPEECH_LINES = [
  'Всем привет, я мирный житель, готов внимательно слушать стол.',
  'Пока присматриваюсь к речам, подозрительных ещё мало.',
  'Мне кажется, нужно спокойно всех выслушать и не спешить.',
  'По интонации всё ровно, давайте разберёмся после ночи.',
  'Поддерживаю конструктивный диалог, я точно на стороне города.',
];

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function randBetween(minMs, maxMs, scale = 1) {
  const val = minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
  return Math.max(40, Math.round(val * scale));
}

function assignRolesForPlayers(players, settings) {
  const n = players.length;
  const roles = [];

  const maxAllowedMafia = Math.max(1, Math.floor((n - 1) / 2));
  let mafiaCount;
  if (settings.mafiaCount === 'auto' || !Number.isFinite(Number(settings.mafiaCount))) {
    mafiaCount = n >= 6 ? Math.max(2, Math.floor(n / 3)) : 1;
  } else {
    mafiaCount = Math.max(1, Math.min(maxAllowedMafia, Number(settings.mafiaCount)));
  }

  if (mafiaCount >= 2) {
    roles.push('don');
    for (let i = 1; i < mafiaCount; i++) roles.push('mafia');
  } else {
    roles.push('mafia');
  }

  if (settings.enableSheriff && roles.length < n) {
    roles.push('sheriff');
  }
  if (settings.enableDoctor && roles.length < n) {
    roles.push('doctor');
  }

  while (roles.length < n) {
    roles.push('civilian');
  }

  const shuffled = shuffle(roles);
  const map = new Map();
  players.forEach((p, idx) => {
    map.set(p.id, shuffled[idx]);
  });
  return map;
}

function isMafiaRole(role) {
  return role === 'mafia' || role === 'don';
}

class MafiaGameEngine {
  constructor(room, hooks) {
    this.room = room;
    this.broadcast = hooks.broadcast;
    this.addSystemMessage = hooks.addSystemMessage;
    this.addBotChatMessage = hooks.addBotChatMessage || (() => {});
    this.emitBotSpeech = hooks.emitBotSpeech;
    this.synthesizeSpeech =
      hooks.synthesizeSpeech ||
      (async (text) => ({
        id: null,
        audioUrl: null,
        durationMs: estimateRussianSpeechDurationMs(text),
        provider: 'estimate',
      }));
    this.timeScale = Number(hooks.timeScale || process.env.MAFIA_TIME_SCALE || 1);

    this.settings = {
      mafiaCount: 'auto', // 'auto' | 1 | 2 | 3 | 4
      enableSheriff: true,
      enableDoctor: true,
      manualBotControl: false,
    };

    this.timer = null;
    this.timerMode = null; // 'leadin' | 'countdown' | 'hidden'
    this.timerCallback = null;
    this.pendingCountdownMs = 0;
    this.pendingExpireCb = null;
    this.pendingOnLeadInDone = null;
    this.pausedRemainingMs = null;
    this.pausedDeferredSpeech = null;
    this.nextNightStep = null;

    this.botTimers = new Set();
    this.speechSeq = 0;
    this.softMuteSeq = 0;
    this.opSeq = 0;
    this.resetToLobby(false);
  }

  ms(baseMs) {
    return Math.max(30, Math.round(baseMs * this.timeScale));
  }

  invalidateOps() {
    this.opSeq += 1;
    this.pausedDeferredSpeech = null;
    this.clearTimer();
    this.clearBotTimers();
  }

  clearTimer() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    this.timerMode = null;
    this.timerCallback = null;
    this.pendingCountdownMs = 0;
    this.pendingExpireCb = null;
    this.pendingOnLeadInDone = null;
    this.pausedRemainingMs = null;
  }

  clearBotTimers() {
    for (const t of this.botTimers) clearTimeout(t);
    this.botTimers.clear();
  }

  scheduleBot(delayMs, fn) {
    if (this.settings.manualBotControl) return;
    const t = setTimeout(() => {
      this.botTimers.delete(t);
      if (!this.state.active || this.state.paused || this.settings.manualBotControl) return;
      fn();
    }, Math.max(30, delayMs));
    this.botTimers.add(t);
  }

  /**
   * Запускает видимый таймер (после того как ведущий уже договорил).
   */
  scheduleCountdown(durationMs, onExpire) {
    this.clearTimer();
    const wait = Math.max(30, durationMs);
    this.timerMode = 'countdown';
    this.timerCallback = onExpire;
    this.state.speakingLeadIn = false;
    this.state.hasTimer = true;
    this.state.phaseDurationMs = wait;
    this.state.timerStartsAt = null;
    this.state.phaseEndsAt = Date.now() + wait;
    this.timer = setTimeout(() => {
      const cb = this.timerCallback;
      this.clearTimer();
      this.state.phaseEndsAt = null;
      this.state.hasTimer = false;
      if (cb) cb();
    }, wait);
  }

  /**
   * Ждёт окончания реплики ведущего (leadInMs), затем открывает микрофон / запускает ПОЛНЫЙ таймер phaseDurationMs.
   */
  scheduleAfterLeadIn(leadInMs, phaseDurationMs, onExpire, { onLeadInDone = null } = {}) {
    this.clearTimer();
    const waitLead = Math.max(30, leadInMs);
    const fullDur = Math.max(30, phaseDurationMs);
    this.timerMode = 'leadin';
    this.pendingCountdownMs = fullDur;
    this.pendingExpireCb = onExpire;
    this.pendingOnLeadInDone = onLeadInDone || null;
    this.timerCallback = () => {
      this.scheduleCountdown(fullDur, onExpire);
      this.broadcast(this.room);
      if (onLeadInDone) onLeadInDone();
      this.triggerBotsForCurrentPhase();
    };

    const now = Date.now();
    this.state.speakingLeadIn = true;
    this.state.hasTimer = true;
    this.state.phaseDurationMs = fullDur;
    this.state.timerStartsAt = now + waitLead;
    this.state.phaseEndsAt = now + waitLead + fullDur;

    this.timer = setTimeout(() => {
      const cb = this.timerCallback;
      this.timer = null;
      if (cb) cb();
    }, waitLead);
  }

  /**
   * Скрытая пауза (без видимого таймера), всегда стартующая после окончания фразы ведущего.
   */
  scheduleNoVisibleTimer(delayMs, fn, { clearSpeakingLeadIn = false } = {}) {
    this.clearTimer();
    const wait = Math.max(30, delayMs);
    this.timerMode = 'hidden';
    this.timerCallback = () => {
      if (clearSpeakingLeadIn) {
        this.state.speakingLeadIn = false;
      }
      if (fn) fn();
    };
    this.state.phaseEndsAt = null;
    this.state.timerStartsAt = null;
    this.state.phaseDurationMs = 0;
    this.state.hasTimer = false;
    this.timer = setTimeout(() => {
      const cb = this.timerCallback;
      this.clearTimer();
      if (cb) cb();
    }, wait);
  }

  /**
   * Синтезирует реплику ведущего, получает точную длительность аудио, отправляет всем игрокам
   * и только затем запускает колбэк `afterSpeech(leadInMs)`.
   */
  sayAsync(text, sound = 'voice', afterSpeech = null) {
    const opId = this.opSeq;
    this.state.lastBotText = text;
    this.state.speakingLeadIn = true;

    Promise.resolve()
      .then(() => this.synthesizeSpeech(text))
      .catch(() => ({
        id: null,
        audioUrl: null,
        durationMs: estimateRussianSpeechDurationMs(text),
        provider: 'estimate',
      }))
      .then((ttsInfo) => {
        if (opId !== this.opSeq || !this.state.active) return;

        // Если хост нажал паузу, пока шла сетевая загрузка TTS — откладываем запуск до снятия паузы
        if (this.state.paused) {
          this.pausedDeferredSpeech = { text, sound, afterSpeech };
          return;
        }

        const rawDur = Number(ttsInfo?.durationMs) || estimateRussianSpeechDurationMs(text);
        const audioUrl = ttsInfo?.audioUrl || null;
        // 350ms запас на старт аудио-буфера браузера, чтобы таймер точно не стартовал раньше последнего слова
        const leadInMs = this.ms(rawDur + 350);

        this.speechSeq += 1;
        this.state.lastBotText = text;
        this.state.lastBotSpeechId = this.speechSeq;
        this.state.lastBotAudioUrl = audioUrl;
        this.state.lastBotDurationMs = rawDur;

        this.addSystemMessage(this.room, `🎙️ Ведущий: ${text}`);
        this.emitBotSpeech(this.room, {
          speechId: this.speechSeq,
          text,
          sound,
          audioUrl,
          durationMs: rawDur,
          ts: Date.now(),
        });

        if (afterSpeech) {
          afterSpeech(leadInMs);
        } else {
          this.broadcast(this.room);
        }
      });
  }

  /**
   * Короткая информационная реплика внутри уже идущей фазы (например, объявление выставления),
   * не сбрасывающая основной таймер.
   */
  sayInline(text, sound = 'nomination') {
    const opId = this.opSeq;
    Promise.resolve()
      .then(() => this.synthesizeSpeech(text))
      .catch(() => ({
        id: null,
        audioUrl: null,
        durationMs: estimateRussianSpeechDurationMs(text),
        provider: 'estimate',
      }))
      .then((ttsInfo) => {
        if (opId !== this.opSeq || !this.state.active) return;
        const rawDur = Number(ttsInfo?.durationMs) || estimateRussianSpeechDurationMs(text);
        const audioUrl = ttsInfo?.audioUrl || null;
        this.speechSeq += 1;
        this.state.lastBotText = text;
        this.state.lastBotSpeechId = this.speechSeq;
        this.state.lastBotAudioUrl = audioUrl;
        this.state.lastBotDurationMs = rawDur;
        this.addSystemMessage(this.room, `🎙️ Ведущий: ${text}`);
        this.emitBotSpeech(this.room, {
          speechId: this.speechSeq,
          text,
          sound,
          audioUrl,
          durationMs: rawDur,
          ts: Date.now(),
        });
        this.broadcast(this.room);
      });
  }

  updateSettings(requesterId, patch = {}) {
    if (requesterId !== this.room.hostId) {
      return { ok: false, error: 'Менять настройки партии может только хост.' };
    }

    const onlyBotToggle =
      typeof patch.manualBotControl === 'boolean' &&
      patch.mafiaCount === undefined &&
      patch.enableSheriff === undefined &&
      patch.enableDoctor === undefined;

    if (!onlyBotToggle && this.state.active && this.state.phase !== 'GAME_OVER') {
      return { ok: false, error: 'Настройки ролей меняются до старта партии.' };
    }

    if (patch.mafiaCount !== undefined) {
      if (patch.mafiaCount === 'auto') {
        this.settings.mafiaCount = 'auto';
      } else {
        const num = Number(patch.mafiaCount);
        if (Number.isFinite(num) && num >= 1 && num <= 4) {
          this.settings.mafiaCount = Math.floor(num);
        }
      }
    }
    if (typeof patch.enableSheriff === 'boolean') {
      this.settings.enableSheriff = patch.enableSheriff;
    }
    if (typeof patch.enableDoctor === 'boolean') {
      this.settings.enableDoctor = patch.enableDoctor;
    }
    if (typeof patch.manualBotControl === 'boolean') {
      this.settings.manualBotControl = patch.manualBotControl;
      if (this.settings.manualBotControl) {
        this.clearBotTimers();
      } else if (this.state.active && !this.state.paused && !this.state.speakingLeadIn) {
        this.triggerBotsForCurrentPhase();
      }
    }

    this.broadcast(this.room);
    return { ok: true, settings: { ...this.settings } };
  }

  toggleManualBotControl(requesterId) {
    return this.updateSettings(requesterId, {
      manualBotControl: !this.settings.manualBotControl,
    });
  }

  /**
   * Тихая пауза / продолжение игры — БЕЗ озвучки ведущим!
   */
  togglePause(requesterId) {
    if (requesterId !== this.room.hostId) {
      return { ok: false, error: 'Ставить игру на паузу может только хост.' };
    }
    if (!this.state.active || this.state.phase === 'GAME_OVER') {
      return { ok: false, error: 'Игра сейчас не идёт.' };
    }

    if (!this.state.paused) {
      this.state.paused = true;
      this.clearBotTimers();
      if (this.timer) {
        clearTimeout(this.timer);
        this.timer = null;
        if (this.timerMode === 'leadin' && this.state.timerStartsAt) {
          this.pausedRemainingMs = Math.max(200, this.state.timerStartsAt - Date.now());
        } else if (this.timerMode === 'countdown' && this.state.phaseEndsAt) {
          this.pausedRemainingMs = Math.max(500, this.state.phaseEndsAt - Date.now());
        } else {
          this.pausedRemainingMs = this.ms(1200);
        }
        this.state.phaseEndsAt = null;
        this.state.timerStartsAt = null;
      }
      this.broadcast(this.room);
      return { ok: true, paused: true };
    }

    this.state.paused = false;
    if (this.pausedDeferredSpeech) {
      const deferred = this.pausedDeferredSpeech;
      this.pausedDeferredSpeech = null;
      this.broadcast(this.room);
      this.sayAsync(deferred.text, deferred.sound, deferred.afterSpeech);
      return { ok: true, paused: false };
    }
    if (this.timerCallback && this.pausedRemainingMs !== null) {
      const cb = this.timerCallback;
      const rem = this.pausedRemainingMs;
      const mode = this.timerMode;
      const pendDur = this.pendingCountdownMs;
      const pendExp = this.pendingExpireCb;
      const pendLeadDone = this.pendingOnLeadInDone;
      this.pausedRemainingMs = null;

      if (mode === 'leadin') {
        this.scheduleAfterLeadIn(rem, pendDur, pendExp, { onLeadInDone: pendLeadDone });
      } else if (mode === 'countdown') {
        this.scheduleCountdown(rem, cb);
      } else {
        this.scheduleNoVisibleTimer(rem, cb);
      }
    }
    this.broadcast(this.room);
    if (!this.state.speakingLeadIn) {
      this.triggerBotsForCurrentPhase();
    }
    return { ok: true, paused: false };
  }

  resetToLobby(shouldBroadcast = true) {
    this.invalidateOps();
    this.state = {
      active: false,
      paused: false,
      phase: 'LOBBY',
      dayNumber: 0,
      speakingLeadIn: false,
      timerStartsAt: null,
      phaseEndsAt: null,
      phaseDurationMs: 0,
      hasTimer: false,
      lastBotText: 'Ожидание запуска игры хостом',
      lastBotSpeechId: this.speechSeq,
      lastBotAudioUrl: null,
      lastBotDurationMs: 0,
      roleAcceptedIds: new Set(),
      currentSpeakerId: null,
      speechQueue: [],
      speechIndex: 0,
      dayStartSeat: null,
      speakerNominated: false,
      nominatedIds: [],
      nominationsBySpeaker: {},
      defenseQueue: [],
      defenseIndex: 0,
      isAutocatastrophe: false,
      votingCandidates: [],
      votingIndex: 0,
      votesByVoter: {},
      passedVotersForCurrent: new Set(),
      lastVoteBreakdown: null,
      lastWordPlayerId: null,
      lastWordReason: null,
      lastWordAfter: null,
      softMuteEvent: null,
      roles: new Map(),
      aliveIds: new Set(),
      eliminatedInfo: {},
      night: {
        mafiaVotes: {},
        mafiaTargetId: null,
        sheriffTargetId: null,
        doctorTargetId: null,
        lastDoctorTargetId: null,
      },
      sheriffChecks: [],
      mafiaMessages: [],
      winner: null,
      winnerText: '',
    };
    this.room.phase = 'lobby';
    if (shouldBroadcast) this.broadcast(this.room);
  }

  getOrderedPlayers() {
    return Array.from(this.room.players.values()).sort((a, b) => a.seat - b.seat);
  }

  getAlivePlayers() {
    return this.getOrderedPlayers().filter((p) => this.state.aliveIds.has(p.id));
  }

  getPlayerSeat(playerId) {
    const p = this.room.players.get(playerId);
    return p ? p.seat : '?';
  }

  getLivingRolePlayers(predicate) {
    return this.getAlivePlayers().filter((p) => predicate(this.state.roles.get(p.id)));
  }

  isBotPlayer(playerId) {
    const p = this.room.players.get(playerId);
    return Boolean(p && p.isBot);
  }

  isNightPhase() {
    return (
      this.state.phase === 'NIGHT_TRANSITION' ||
      this.state.phase === 'NIGHT_MAFIA' ||
      this.state.phase === 'NIGHT_SHERIFF' ||
      this.state.phase === 'NIGHT_DOCTOR' ||
      this.state.phase === 'NIGHT_END_PAUSE'
    );
  }

  isStrictSpeechPhase() {
    return (
      this.state.phase === 'DAY_SPEECH' ||
      this.state.phase === 'DEFENSE_SPEECH' ||
      this.state.phase === 'LAST_WORD'
    );
  }

  /**
   * Мягкий мьют (Soft Mute): автоматически выключает микрофон игрокам на клиенте,
   * но НЕ блокирует кнопку микрофона днём — игрок может вручную включить его обратно в любой момент.
   */
  emitSoftMute({ exceptId = null, targetIds = null } = {}) {
    this.softMuteSeq += 1;
    const ids = Array.isArray(targetIds)
      ? targetIds.filter(Boolean)
      : this.getOrderedPlayers()
          .filter((p) => p.id !== exceptId)
          .map((p) => p.id);
    this.state.softMuteEvent = {
      seq: this.softMuteSeq,
      targetIds: ids,
      exceptId: exceptId || null,
    };
    for (const pid of ids) {
      const p = this.room.players.get(pid);
      if (p && !p.isBot) p.micOn = false;
    }
  }

  getMediaPolicy() {
    const st = this.state;
    const allIds = Array.from(this.room.players.keys());
    const forcedMutedIds = [];
    const forcedCamHiddenIds = [];

    if (!st.active || st.phase === 'LOBBY' || st.phase === 'GAME_OVER') {
      return {
        nightMode: false,
        strictSpeakerMode: false,
        currentSpeakerId: null,
        forcedMutedIds: [],
        forcedCamHiddenIds: [],
        softMuteEvent: st.softMuteEvent || null,
      };
    }

    const night = this.isNightPhase();
    const strictSpeech = this.isStrictSpeechPhase();

    for (const id of allIds) {
      const elim = st.eliminatedInfo[id];
      const isElimLocked = Boolean(elim && elim.fullyMuted);

      // Выбывший игрок: микрофон и камера жёстко отключены до конца игры
      if (isElimLocked) {
        forcedMutedIds.push(id);
        forcedCamHiddenIds.push(id);
        continue;
      }

      // Ночь: жёсткий мьют и скрытие камер у всех игроков
      if (night) {
        forcedMutedIds.push(id);
        forcedCamHiddenIds.push(id);
        continue;
      }

      // День: мягкий мьют — живых игроков НЕ добавляем в forcedMutedIds,
      // чтобы они всегда могли вручную включить микрофон при необходимости.
    }

    return {
      nightMode: night,
      strictSpeakerMode: false,
      currentSpeakerId: strictSpeech && !st.speakingLeadIn ? st.currentSpeakerId : null,
      forcedMutedIds,
      forcedCamHiddenIds,
      softMuteEvent: st.softMuteEvent || null,
    };
  }

  // =========================================================================
  // АВТО-ПОВЕДЕНИЕ ТЕСТОВЫХ БОТОВ (активно, когда manualBotControl === false)
  // =========================================================================
  triggerBotsForCurrentPhase() {
    if (!this.state.active || this.state.paused || this.settings.manualBotControl) return;
    const ph = this.state.phase;

    if (ph === 'ROLE_REVEAL') {
      const pendingBots = this.getAlivePlayers().filter(
        (p) => p.isBot && !this.state.roleAcceptedIds.has(p.id)
      );
      pendingBots.forEach((bot, idx) => {
        this.scheduleBot(this.ms(900 + idx * 320), () => {
          if (this.state.phase !== 'ROLE_REVEAL') return;
          this.handleAcceptRole(bot.id);
        });
      });
      return;
    }

    if (
      (ph === 'DAY_SPEECH' || ph === 'DEFENSE_SPEECH' || ph === 'LAST_WORD') &&
      this.isBotPlayer(this.state.currentSpeakerId)
    ) {
      const botId = this.state.currentSpeakerId;
      const botPlayer = this.room.players.get(botId);
      const speechDelay = this.ms(ph === 'DAY_SPEECH' ? 3200 : 2400);
      this.scheduleBot(this.ms(850), () => {
        if (this.state.currentSpeakerId !== botId) return;
        const line = BOT_SPEECH_LINES[Math.floor(Math.random() * BOT_SPEECH_LINES.length)];
        this.addBotChatMessage(this.room, botPlayer, line);
      });
      this.scheduleBot(speechDelay, () => {
        if (this.state.currentSpeakerId !== botId) return;
        if (
          ph === 'DAY_SPEECH' &&
          this.state.dayNumber >= 2 &&
          !this.state.speakerNominated &&
          Math.random() < 0.45
        ) {
          const candidates = this.getAvailableNominationTargets().filter((p) => p.id !== botId);
          if (candidates.length > 0) {
            const pick = candidates[Math.floor(Math.random() * candidates.length)];
            this.handleNominate(botId, { targetId: pick.id });
          }
        }
        this.handleEndSpeech(botId);
      });
      return;
    }

    if (ph === 'DAY_NOMINATE_PROMPT' && this.isBotPlayer(this.state.currentSpeakerId)) {
      const botId = this.state.currentSpeakerId;
      this.scheduleBot(this.ms(1400), () => {
        if (this.state.phase !== 'DAY_NOMINATE_PROMPT' || this.state.currentSpeakerId !== botId) return;
        const candidates = this.getAvailableNominationTargets().filter((p) => p.id !== botId);
        if (candidates.length > 0 && Math.random() < 0.5) {
          const pick = candidates[Math.floor(Math.random() * candidates.length)];
          this.handleNominate(botId, { targetId: pick.id });
        } else {
          this.handleNominate(botId, { abstain: true });
        }
      });
      return;
    }

    if (ph === 'NIGHT_MAFIA') {
      const livingMafia = this.getLivingRolePlayers((r) => isMafiaRole(r));
      const humanMafia = livingMafia.filter((m) => !m.isBot);
      const botMafia = livingMafia.filter((m) => m.isBot);
      if (botMafia.length > 0 && humanMafia.length === 0) {
        const targets = this.getAlivePlayers().filter((p) => !isMafiaRole(this.state.roles.get(p.id)));
        const fallbackTargets = targets.length > 0 ? targets : this.getAlivePlayers();
        if (fallbackTargets.length > 0) {
          const pick = fallbackTargets[Math.floor(Math.random() * fallbackTargets.length)];
          this.scheduleBot(this.ms(2200), () => {
            if (this.state.phase !== 'NIGHT_MAFIA') return;
            for (const bm of botMafia) {
              if (this.state.phase !== 'NIGHT_MAFIA') break;
              this.handleNightAction(bm.id, { targetId: pick.id, confirm: true });
            }
          });
        }
      }
      return;
    }

    if (ph === 'NIGHT_SHERIFF') {
      const livingSheriffs = this.getLivingRolePlayers((r) => r === 'sheriff');
      const botSheriff = livingSheriffs.find((p) => p.isBot);
      if (botSheriff) {
        const targets = this.getAlivePlayers().filter((p) => p.id !== botSheriff.id);
        if (targets.length > 0) {
          const pick = targets[Math.floor(Math.random() * targets.length)];
          this.scheduleBot(this.ms(2000), () => {
            if (this.state.phase !== 'NIGHT_SHERIFF') return;
            this.handleNightAction(botSheriff.id, { targetId: pick.id });
          });
        }
      }
      return;
    }

    if (ph === 'NIGHT_DOCTOR') {
      const livingDocs = this.getLivingRolePlayers((r) => r === 'doctor');
      const botDoc = livingDocs.find((p) => p.isBot);
      if (botDoc) {
        const alive = this.getAlivePlayers();
        const targets = alive.filter(
          (p) => alive.length <= 1 || p.id !== this.state.night.lastDoctorTargetId
        );
        if (targets.length > 0) {
          const pick = targets[Math.floor(Math.random() * targets.length)];
          this.scheduleBot(this.ms(1900), () => {
            if (this.state.phase !== 'NIGHT_DOCTOR') return;
            this.handleNightAction(botDoc.id, { targetId: pick.id });
          });
        }
      }
      return;
    }

    if (ph === 'VOTING_CANDIDATE') {
      const candidateId = this.state.votingCandidates[this.state.votingIndex];
      if (!candidateId) return;
      const isLast = this.state.votingIndex === this.state.votingCandidates.length - 1;
      const botVoters = this.getEligibleVotersForCandidate(candidateId).filter((p) => p.isBot);
      botVoters.forEach((bot, idx) => {
        const delay = this.ms(1000 + idx * 420);
        this.scheduleBot(delay, () => {
          if (this.state.phase !== 'VOTING_CANDIDATE') return;
          if (this.state.votingCandidates[this.state.votingIndex] !== candidateId) return;
          const voteChance = isLast ? 0.75 : 0.4;
          const doVote = Math.random() < voteChance;
          this.handleVote(bot.id, doVote ? { vote: true } : { pass: true });
        });
      });
    }
  }

  // =========================================================================
  // 1. СТАРТ ИГРЫ, АНОНИМНАЯ РАЗДАЧА И ПОДТВЕРЖДЕНИЕ РОЛЕЙ
  // =========================================================================
  startGame(requesterId) {
    if (requesterId !== this.room.hostId) {
      return { ok: false, error: 'Запустить игру может только хост.' };
    }
    const players = this.getOrderedPlayers();
    if (players.length < 2) {
      return { ok: false, error: 'Для запуска нужно минимум 2 игрока (можно добавить тестовых ботов).' };
    }

    this.resetToLobby(false);
    this.state.active = true;
    this.state.dayNumber = 1;
    this.state.roles = assignRolesForPlayers(players, this.settings);
    this.state.aliveIds = new Set(players.map((p) => p.id));
    this.state.roleAcceptedIds = new Set();
    this.room.phase = 'playing';

    this.state.phase = 'ROLE_REVEAL';
    this.state.hasTimer = false;
    this.state.phaseEndsAt = null;
    this.state.timerStartsAt = null;
    this.emitSoftMute();
    this.broadcast(this.room);

    this.sayAsync('Всем привет, игроки! Раздаю роли', 'phase', (leadInMs) => {
      this.broadcast(this.room);
      this.scheduleNoVisibleTimer(
        leadInMs,
        () => {
          this.state.speakingLeadIn = false;
          this.broadcast(this.room);
          this.triggerBotsForCurrentPhase();
        },
        { clearSpeakingLeadIn: true }
      );
    });

    return { ok: true };
  }

  checkAllRolesAccepted() {
    if (this.state.phase !== 'ROLE_REVEAL') return false;
    const alive = this.getAlivePlayers();
    if (alive.length === 0) return false;
    const allAccepted = alive.every((p) => this.state.roleAcceptedIds.has(p.id));
    if (!allAccepted) return false;

    this.invalidateOps();
    this.state.phase = 'ROLE_REVEAL_DONE';
    this.sayAsync('Роли были розданы', 'phase', (leadInMs) => {
      this.broadcast(this.room);
      this.scheduleNoVisibleTimer(leadInMs + this.ms(1_500), () => {
        this.startDayCircle();
      });
    });
    return true;
  }

  handleAcceptRole(playerId) {
    if (this.state.paused) {
      return { ok: false, error: 'Игра на паузе.' };
    }
    if (this.state.phase !== 'ROLE_REVEAL') {
      return { ok: false, error: 'Сейчас не этап принятия ролей.' };
    }
    if (!this.state.aliveIds.has(playerId)) {
      return { ok: false, error: 'Вы не участвуете в текущей партии.' };
    }
    if (this.state.roleAcceptedIds.has(playerId)) {
      return { ok: true };
    }

    this.state.roleAcceptedIds.add(playerId);
    if (!this.checkAllRolesAccepted()) {
      this.broadcast(this.room);
    }
    return { ok: true };
  }

  handleAcceptAllBots(requesterId) {
    if (requesterId !== this.room.hostId) {
      return { ok: false, error: 'Управлять ботами может только хост.' };
    }
    if (this.state.paused) {
      return { ok: false, error: 'Игра на паузе.' };
    }
    if (this.state.phase !== 'ROLE_REVEAL') {
      return { ok: false, error: 'Сейчас не этап принятия ролей.' };
    }
    for (const p of this.getAlivePlayers()) {
      if (p.isBot) this.state.roleAcceptedIds.add(p.id);
    }
    if (!this.checkAllRolesAccepted()) {
      this.broadcast(this.room);
    }
    return { ok: true };
  }

  stopGame(requesterId) {
    if (requesterId !== this.room.hostId) {
      return { ok: false, error: 'Остановить игру может только хост.' };
    }
    this.addSystemMessage(this.room, 'Хост завершил текущую партию и вернул стол в лобби.');
    this.resetToLobby(true);
    return { ok: true };
  }

  // =========================================================================
  // 2. ДНЕВНОЙ КРУГ
  // =========================================================================
  computeDayCircleOrder() {
    const alive = this.getAlivePlayers();
    if (alive.length === 0) return [];

    let startIndex = 0;
    if (this.state.dayNumber === 1 || this.state.dayStartSeat === null) {
      startIndex = 0;
    } else {
      const idxAfter = alive.findIndex((p) => p.seat > this.state.dayStartSeat);
      startIndex = idxAfter === -1 ? 0 : idxAfter;
    }

    this.state.dayStartSeat = alive[startIndex].seat;
    return [...alive.slice(startIndex), ...alive.slice(0, startIndex)].map((p) => p.id);
  }

  startDayCircle() {
    const queue = this.computeDayCircleOrder();
    if (queue.length === 0) return;

    this.state.lastVoteBreakdown = null;
    this.state.speechQueue = queue;
    this.state.speechIndex = 0;
    this.state.nominatedIds = [];
    this.state.nominationsBySpeaker = {};
    this.state.isAutocatastrophe = false;

    this.beginDaySpeaker(true);
  }

  beginDaySpeaker(isFirstOfDay) {
    this.invalidateOps();
    const speakerId = this.state.speechQueue[this.state.speechIndex];
    if (!speakerId) {
      this.finishDayCircle();
      return;
    }
    if (!this.state.aliveIds.has(speakerId)) {
      this.state.speechIndex += 1;
      this.beginDaySpeaker(isFirstOfDay);
      return;
    }

    const seat = this.getPlayerSeat(speakerId);
    this.state.phase = 'DAY_SPEECH';
    this.state.currentSpeakerId = speakerId;
    this.state.speakerNominated = false;

    let phrase;
    if (this.state.dayNumber === 1) {
      phrase = isFirstOfDay
        ? `Сегодня начнёт Игрок ${seat}. Расскажет нам хорошую историю. Ваша минута`
        : `Минута окончена. Речь игрока номер ${seat}`;
    } else {
      phrase = isFirstOfDay
        ? `Игрок ${seat}, ваша минута`
        : `Минута окончена. Речь игрока ${seat}`;
    }

    const dur = this.ms(60_000);
    this.state.phaseDurationMs = dur;
    this.state.hasTimer = true;
    this.state.timerStartsAt = null;
    this.state.phaseEndsAt = null;

    this.sayAsync(phrase, 'turn', (leadInMs) => {
      this.scheduleAfterLeadIn(
        leadInMs,
        dur,
        () => {
          this.onDaySpeechFinished();
        },
        {
          onLeadInDone: () => {
            this.emitSoftMute({ exceptId: speakerId });
            this.broadcast(this.room);
          },
        }
      );
      this.broadcast(this.room);
    });
  }

  onDaySpeechFinished() {
    this.invalidateOps();
    const speakerId = this.state.currentSpeakerId;
    if (!speakerId) return;

    // Автоматический мягкий мьют игрока по окончании его речи (кнопка не блокируется)
    this.emitSoftMute({ targetIds: [speakerId] });

    if (this.state.dayNumber === 1) {
      this.state.currentSpeakerId = null;
      this.state.speechIndex += 1;
      if (this.state.speechIndex >= this.state.speechQueue.length) {
        if (this.checkWinCondition('Минута окончена', { enteringNight: true })) return;
        this.state.phase = 'NIGHT_TRANSITION';
        this.nextNightStep = 'mafia';
        this.sayAsync('Минута окончена. Сейчас город засыпает', 'night', (leadInMs) => {
          this.broadcast(this.room);
          this.scheduleNoVisibleTimer(leadInMs + this.ms(1_800), () => this.startNightPhase());
        });
      } else {
        this.beginDaySpeaker(false);
      }
      return;
    }

    const availableTargets = this.getAvailableNominationTargets();
    if (!this.state.speakerNominated && availableTargets.length > 0) {
      this.state.phase = 'DAY_NOMINATE_PROMPT';
      const dur = this.ms(15_000);
      this.sayAsync('Кого вы хотите выставить?', 'prompt', (leadInMs) => {
        this.scheduleAfterLeadIn(leadInMs, dur, () => {
          this.advanceAfterDaySpeaker();
        });
        this.broadcast(this.room);
      });
      return;
    }

    this.advanceAfterDaySpeaker();
  }

  getAvailableNominationTargets() {
    return this.getAlivePlayers().filter((p) => !this.state.nominatedIds.includes(p.id));
  }

  handleNominate(playerId, { targetId, abstain } = {}) {
    if (this.state.paused) {
      return { ok: false, error: 'Игра на паузе.' };
    }
    if (this.state.dayNumber <= 1) {
      return { ok: false, error: 'В первый день выставлений нет.' };
    }
    if (
      (this.state.phase !== 'DAY_SPEECH' && this.state.phase !== 'DAY_NOMINATE_PROMPT') ||
      this.state.currentSpeakerId !== playerId
    ) {
      return { ok: false, error: 'Выставлять кандидата может только текущий выступающий.' };
    }

    if (abstain) {
      if (this.state.phase === 'DAY_NOMINATE_PROMPT') {
        this.invalidateOps();
        this.advanceAfterDaySpeaker();
      }
      return { ok: true };
    }

    if (this.state.speakerNominated) {
      return { ok: false, error: 'Вы уже выставили кандидата в этот ход.' };
    }
    if (!targetId || !this.state.aliveIds.has(targetId)) {
      return { ok: false, error: 'Выберите живого игрока.' };
    }
    if (this.state.nominatedIds.includes(targetId)) {
      return { ok: false, error: 'Этот игрок уже выставлен на голосование.' };
    }

    this.state.speakerNominated = true;
    this.state.nominatedIds.push(targetId);
    this.state.nominationsBySpeaker[playerId] = targetId;

    const actorSeat = this.getPlayerSeat(playerId);
    const targetSeat = this.getPlayerSeat(targetId);
    const phrase = `Игрок ${actorSeat} выставил игрока ${targetSeat}`;

    if (this.state.phase === 'DAY_NOMINATE_PROMPT') {
      this.invalidateOps();
      this.sayAsync(phrase, 'nomination', (leadInMs) => {
        this.broadcast(this.room);
        this.scheduleNoVisibleTimer(leadInMs + this.ms(1_000), () => this.advanceAfterDaySpeaker());
      });
    } else {
      this.sayInline(phrase, 'nomination');
      this.broadcast(this.room);
    }

    return { ok: true };
  }

  advanceAfterDaySpeaker() {
    const prevSpeakerId = this.state.currentSpeakerId;
    if (prevSpeakerId) {
      this.emitSoftMute({ targetIds: [prevSpeakerId] });
    }
    this.state.currentSpeakerId = null;
    this.state.speechIndex += 1;
    if (this.state.speechIndex >= this.state.speechQueue.length) {
      this.finishDayCircle();
    } else {
      this.beginDaySpeaker(false);
    }
  }

  finishDayCircle() {
    this.invalidateOps();
    this.state.currentSpeakerId = null;
    this.emitSoftMute();
    const validNominees = this.state.nominatedIds.filter((id) => this.state.aliveIds.has(id));
    this.state.nominatedIds = validNominees;

    if (validNominees.length === 0) {
      if (this.checkWinCondition('Никто не выставлен', { enteringNight: true })) return;
      this.state.phase = 'NIGHT_TRANSITION';
      this.nextNightStep = 'mafia';
      this.sayAsync('Минута окончена. Никто не выставлен. Город засыпает', 'night', (leadInMs) => {
        this.broadcast(this.room);
        this.scheduleNoVisibleTimer(leadInMs + this.ms(1_800), () => this.startNightPhase());
      });
      return;
    }

    this.state.phase = 'NOMINATIONS_ANNOUNCE';
    const seatList = validNominees.map((id) => this.getPlayerSeat(id)).join(', ');
    this.sayAsync(`Выставленные игроки: ${seatList}`, 'phase', (leadInMs) => {
      this.broadcast(this.room);
      this.scheduleNoVisibleTimer(leadInMs + this.ms(1_500), () => {
        this.startDefenseSpeeches(validNominees, false);
      });
    });
  }

  // =========================================================================
  // 3. ОПРАВДАТЕЛЬНЫЕ РЕЧИ, ГОЛОСОВАНИЕ И АВТОКАТАСТРОФА
  // =========================================================================
  startDefenseSpeeches(candidateIds, isAutocatastrophe) {
    this.state.defenseQueue = [...candidateIds];
    this.state.defenseIndex = 0;
    this.state.isAutocatastrophe = Boolean(isAutocatastrophe);
    this.beginDefenseSpeaker(true);
  }

  beginDefenseSpeaker(isFirst) {
    this.invalidateOps();
    const speakerId = this.state.defenseQueue[this.state.defenseIndex];
    if (!speakerId) {
      const aliveCandidates = this.state.defenseQueue.filter((id) => this.state.aliveIds.has(id));
      if (aliveCandidates.length === 0) {
        if (this.checkWinCondition('Кандидаты покинули игру', { enteringNight: true })) return;
        this.startNightPhase();
        return;
      }
      this.startVotingPhase(aliveCandidates);
      return;
    }
    if (!this.state.aliveIds.has(speakerId)) {
      this.state.defenseIndex += 1;
      this.beginDefenseSpeaker(isFirst);
      return;
    }
    const seat = this.getPlayerSeat(speakerId);
    this.state.phase = 'DEFENSE_SPEECH';
    this.state.currentSpeakerId = speakerId;

    const phrase = isFirst
      ? `Оправдательная речь игрока ${seat}`
      : `Время вышло. Оправдательная речь игрока ${seat}`;
    const dur = this.ms(30_000);

    this.sayAsync(phrase, 'turn', (leadInMs) => {
      this.scheduleAfterLeadIn(
        leadInMs,
        dur,
        () => {
          this.onDefenseSpeechFinished();
        },
        {
          onLeadInDone: () => {
            this.emitSoftMute({ exceptId: speakerId });
            this.broadcast(this.room);
          },
        }
      );
      this.broadcast(this.room);
    });
  }

  onDefenseSpeechFinished() {
    this.invalidateOps();
    const prevSpeakerId = this.state.currentSpeakerId;
    if (prevSpeakerId) {
      this.emitSoftMute({ targetIds: [prevSpeakerId] });
    }
    this.state.currentSpeakerId = null;
    this.state.defenseIndex += 1;
    if (this.state.defenseIndex >= this.state.defenseQueue.length) {
      const aliveCandidates = this.state.defenseQueue.filter((id) => this.state.aliveIds.has(id));
      this.state.defenseQueue = aliveCandidates;
      if (aliveCandidates.length === 0) {
        if (this.checkWinCondition('Кандидаты покинули игру', { enteringNight: true })) return;
        this.startNightPhase();
        return;
      }
      this.state.phase = 'VOTING_ANNOUNCE';
      const orderStr = aliveCandidates.map((id) => this.getPlayerSeat(id)).join(', ');
      this.sayAsync(`Время вышло. Будем голосовать в таком порядке: ${orderStr}`, 'phase', (leadInMs) => {
        this.broadcast(this.room);
        this.scheduleNoVisibleTimer(leadInMs + this.ms(1_400), () => {
          this.startVotingPhase(aliveCandidates);
        });
      });
    } else {
      this.beginDefenseSpeaker(false);
    }
  }

  startVotingPhase(candidateIds) {
    this.state.votingCandidates = [...candidateIds];
    this.state.votingIndex = 0;
    this.state.votesByVoter = {};
    this.state.passedVotersForCurrent = new Set();
    this.emitSoftMute();
    this.beginVotingForCandidate();
  }

  getEligibleVotersForCandidate(candidateId) {
    return this.getAlivePlayers().filter((p) => {
      if (p.id === candidateId) return false;
      if (this.state.votesByVoter[p.id]) return false;
      return true;
    });
  }

  beginVotingForCandidate() {
    this.invalidateOps();
    const candidateId = this.state.votingCandidates[this.state.votingIndex];
    if (!candidateId) {
      this.finalizeVoting();
      return;
    }
    if (!this.state.aliveIds.has(candidateId)) {
      this.state.votingIndex += 1;
      this.beginVotingForCandidate();
      return;
    }

    this.state.phase = 'VOTING_CANDIDATE';
    this.state.currentSpeakerId = null;
    this.state.passedVotersForCurrent = new Set();

    const eligible = this.getEligibleVotersForCandidate(candidateId);
    const seat = this.getPlayerSeat(candidateId);

    if (eligible.length === 0) {
      this.sayAsync(`Кто голосует за игрока ${seat}? Свободных голосов не осталось`, 'vote', (leadInMs) => {
        this.broadcast(this.room);
        this.scheduleNoVisibleTimer(leadInMs + this.ms(1_000), () => {
          this.state.votingIndex += 1;
          this.beginVotingForCandidate();
        });
      });
      return;
    }

    const dur = this.ms(14_000);
    this.sayAsync(`Кто голосует за игрока ${seat}?`, 'vote', (leadInMs) => {
      this.scheduleAfterLeadIn(leadInMs, dur, () => {
        this.state.votingIndex += 1;
        this.beginVotingForCandidate();
      });
      this.broadcast(this.room);
    });
  }

  handleVote(playerId, { vote, pass } = {}) {
    if (this.state.paused) {
      return { ok: false, error: 'Игра на паузе.' };
    }
    if (this.state.phase !== 'VOTING_CANDIDATE') {
      return { ok: false, error: 'Сейчас не идёт голосование.' };
    }
    const candidateId = this.state.votingCandidates[this.state.votingIndex];
    if (!candidateId) return { ok: false, error: 'Кандидат не выбран.' };
    if (!this.state.aliveIds.has(playerId)) {
      return { ok: false, error: 'Выбывшие игроки не голосуют.' };
    }
    if (playerId === candidateId) {
      return { ok: false, error: 'Нельзя голосовать за самого себя.' };
    }
    if (this.state.votesByVoter[playerId]) {
      return { ok: false, error: 'Вы уже отдали свой голос в этом голосовании.' };
    }

    if (vote) {
      this.state.votesByVoter[playerId] = candidateId;
    } else if (pass) {
      this.state.passedVotersForCurrent.add(playerId);
    } else {
      return { ok: false, error: 'Некорректное действие голосования.' };
    }

    const remainingUndecided = this.getAlivePlayers().filter(
      (p) =>
        p.id !== candidateId &&
        !this.state.votesByVoter[p.id] &&
        !this.state.passedVotersForCurrent.has(p.id)
    );

    if (remainingUndecided.length === 0) {
      this.invalidateOps();
      this.state.speakingLeadIn = false;
      this.broadcast(this.room);
      this.scheduleNoVisibleTimer(this.ms(700), () => {
        this.state.votingIndex += 1;
        this.beginVotingForCandidate();
      });
    } else {
      this.broadcast(this.room);
    }

    return { ok: true };
  }

  handleBotBulkVote(requesterId, { vote, pass } = {}) {
    if (requesterId !== this.room.hostId) {
      return { ok: false, error: 'Управлять ботами может только хост.' };
    }
    if (this.state.paused) return { ok: false, error: 'Игра на паузе.' };
    if (this.state.phase !== 'VOTING_CANDIDATE') {
      return { ok: false, error: 'Сейчас не идёт голосование.' };
    }
    const candidateId = this.state.votingCandidates[this.state.votingIndex];
    if (!candidateId) return { ok: false, error: 'Кандидат не выбран.' };
    const botVoters = this.getEligibleVotersForCandidate(candidateId).filter(
      (p) => p.isBot && !this.state.passedVotersForCurrent.has(p.id)
    );
    for (const bot of botVoters) {
      if (this.state.phase !== 'VOTING_CANDIDATE') break;
      if (this.state.votingCandidates[this.state.votingIndex] !== candidateId) break;
      this.handleVote(bot.id, { vote: Boolean(vote), pass: Boolean(pass) });
    }
    return { ok: true };
  }

  finalizeVoting() {
    this.invalidateOps();
    const candidates = this.state.votingCandidates.filter((id) => this.state.aliveIds.has(id));
    this.state.votingCandidates = candidates;
    const alive = this.getAlivePlayers();
    const autoVotedIds = new Set();

    // Убираем голоса выбывших/покинувших игру и голоса в покинувших кандидатов
    const aliveIdSet = this.state.aliveIds;
    const candSet = new Set(candidates);
    for (const [voterId, targetCid] of Object.entries(this.state.votesByVoter)) {
      if (!aliveIdSet.has(voterId) || !candSet.has(targetCid)) {
        delete this.state.votesByVoter[voterId];
      }
    }

    if (candidates.length === 0) {
      if (this.checkWinCondition('Никто не набрал голосов', { enteringNight: true })) return;
      this.startNightPhase();
      return;
    }

    // Классическое каскадное правило:
    // - Не проголосовавший ни в кого игрок отдаёт свой единственный голос в ПОСЛЕДНЕГО кандидата.
    // - Если сам ПОСЛЕДНИЙ кандидат ни в кого не голосовал — его голос уходит в ПРЕДПОСЛЕДНЕГО.
    if (candidates.length >= 2) {
      const lastCandidateId = candidates[candidates.length - 1];
      const secondToLastCandidateId = candidates[candidates.length - 2];
      for (const p of alive) {
        if (!this.state.votesByVoter[p.id]) {
          if (p.id !== lastCandidateId) {
            this.state.votesByVoter[p.id] = lastCandidateId;
            autoVotedIds.add(p.id);
          } else {
            this.state.votesByVoter[p.id] = secondToLastCandidateId;
            autoVotedIds.add(p.id);
          }
        }
      }
    }

    const tally = new Map();
    for (const cid of candidates) tally.set(cid, []);
    for (const [voterId, cid] of Object.entries(this.state.votesByVoter)) {
      if (tally.has(cid)) {
        const vp = this.room.players.get(voterId);
        tally.get(cid).push({
          id: voterId,
          seat: vp ? vp.seat : 999,
          name: vp ? vp.name : 'Игрок',
          isAuto: autoVotedIds.has(voterId),
        });
      }
    }

    const summaryParts = [];
    let maxVotes = 0;
    let totalVotes = 0;
    for (const cid of candidates) {
      const voters = tally.get(cid).sort((a, b) => a.seat - b.seat);
      if (voters.length > maxVotes) maxVotes = voters.length;
      totalVotes += voters.length;
      const cSeat = this.getPlayerSeat(cid);
      const seatNums = voters.map((v) => (v.isAuto ? `${v.seat}*` : String(v.seat)));
      summaryParts.push(
        voters.length > 0
          ? `За №${cSeat}: игроки ${seatNums.join(', ')} (${voters.length})`
          : `За №${cSeat}: 0`
      );
    }

    const leaders = maxVotes > 0 ? candidates.filter((cid) => tally.get(cid).length === maxVotes) : [];
    let outcome = 'no_votes';
    if (maxVotes > 0) {
      if (leaders.length >= 2) {
        outcome = this.state.isAutocatastrophe ? 'tie_sleep' : 'autocatastrophe';
      } else {
        outcome = 'eliminated';
      }
    }

    this.state.lastVoteBreakdown = {
      id: `vb_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      isAutocatastrophe: this.state.isAutocatastrophe,
      outcome,
      maxVotes,
      totalVotes,
      leaderSeats: leaders.map((id) => this.getPlayerSeat(id)),
      candidates: candidates.map((cid) => {
        const cp = this.room.players.get(cid);
        const voters = tally.get(cid);
        return {
          id: cid,
          seat: cp ? cp.seat : '?',
          name: cp ? cp.name : 'Игрок',
          votes: voters,
          count: voters.length,
          isLeader: leaders.includes(cid),
        };
      }),
      createdAt: Date.now(),
    };

    this.addSystemMessage(this.room, `📊 Итоги голосования — ${summaryParts.join(' | ')}`);
    this.state.phase = 'VOTING_RESULTS';

    if (maxVotes === 0) {
      if (this.checkWinCondition('Никто не набрал голосов', { enteringNight: true })) return;
      this.sayAsync('Никто не набрал голосов. Город засыпает', 'night', (leadInMs) => {
        this.broadcast(this.room);
        this.scheduleNoVisibleTimer(leadInMs + this.ms(2_200), () => this.startNightPhase());
      });
      return;
    }

    if (leaders.length >= 2) {
      if (!this.state.isAutocatastrophe) {
        const leaderSeats = leaders.map((id) => this.getPlayerSeat(id)).join(', ');
        this.sayAsync(`Автокатастрофа! Равное количество голосов у игроков: ${leaderSeats}`, 'phase', (leadInMs) => {
          this.broadcast(this.room);
          this.scheduleNoVisibleTimer(leadInMs + this.ms(2_200), () => {
            this.startDefenseSpeeches(leaders, true);
          });
        });
      } else {
        if (this.checkWinCondition('Снова ничья', { enteringNight: true })) return;
        this.sayAsync('Снова ничья. Никто не покидает игру. Город засыпает', 'night', (leadInMs) => {
          this.broadcast(this.room);
          this.scheduleNoVisibleTimer(leadInMs + this.ms(2_200), () => this.startNightPhase());
        });
      }
      return;
    }

    const eliminatedId = leaders[0];
    this.broadcast(this.room);
    this.scheduleNoVisibleTimer(this.ms(2_600), () => {
      this.beginLastWord(eliminatedId, 'vote', 'night');
    });
  }

  // =========================================================================
  // 4. ПРОЩАЛЬНАЯ РЕЧЬ (30 СЕК) И ВЫБЫВАНИЕ
  // =========================================================================
  beginLastWord(playerId, reason, afterAction) {
    this.invalidateOps();
    const seat = this.getPlayerSeat(playerId);
    this.state.phase = 'LAST_WORD';
    this.state.currentSpeakerId = playerId;
    this.state.lastWordPlayerId = playerId;
    this.state.lastWordReason = reason;
    this.state.lastWordAfter = afterAction;

    this.state.aliveIds.delete(playerId);
    this.state.eliminatedInfo[playerId] = {
      reason,
      day: this.state.dayNumber,
      fullyMuted: false,
    };

    // Если выгнанный игрок уже вышел из комнаты до начала своей прощальной речи — сразу завершаем без зависания
    if (!this.room.players.has(playerId)) {
      this.finishLastWord();
      return;
    }

    const phrase =
      reason === 'night'
        ? `Этой ночью был убит игрок номер ${seat}. Ваши 30 секунд на прощальную речь`
        : `Игру покидает игрок номер ${seat}. Ваши 30 секунд на прощальную речь`;
    const dur = this.ms(30_000);

    this.sayAsync(phrase, 'eliminated', (leadInMs) => {
      this.scheduleAfterLeadIn(
        leadInMs,
        dur,
        () => {
          this.finishLastWord();
        },
        {
          onLeadInDone: () => {
            this.emitSoftMute({ exceptId: playerId });
            this.broadcast(this.room);
          },
        }
      );
      this.broadcast(this.room);
    });
  }

  finishLastWord() {
    this.invalidateOps();
    const deadId = this.state.lastWordPlayerId;
    if (deadId && this.state.eliminatedInfo[deadId]) {
      this.state.eliminatedInfo[deadId].fullyMuted = true;
    }
    if (deadId) {
      const deadPlayer = this.room.players.get(deadId);
      if (deadPlayer) {
        deadPlayer.micOn = false;
        deadPlayer.camOn = false;
        deadPlayer.screenOn = false;
        deadPlayer.screenAudioOn = false;
      }
    }
    this.state.currentSpeakerId = null;
    this.state.lastWordPlayerId = null;

    const endPhrase = this.state.lastWordReason === 'night' ? 'Время окончено' : 'Время закончено';
    const next = this.state.lastWordAfter;
    this.state.lastWordAfter = null;

    if (this.checkWinCondition(endPhrase, { enteringNight: next === 'night' })) {
      return;
    }

    this.sayAsync(endPhrase, 'turn', (leadInMs) => {
      this.broadcast(this.room);
      if (next === 'day_circle') {
        this.scheduleNoVisibleTimer(leadInMs + this.ms(1_400), () => this.startDayCircle());
      } else {
        this.state.phase = 'NIGHT_TRANSITION';
        this.nextNightStep = 'mafia';
        this.scheduleNoVisibleTimer(leadInMs + this.ms(1_200), () => {
          this.sayAsync('Город засыпает', 'night', (sleepLeadMs) => {
            this.broadcast(this.room);
            this.scheduleNoVisibleTimer(sleepLeadMs + this.ms(1_400), () => this.startNightPhase());
          });
        });
      }
    });
  }

  // =========================================================================
  // 5. НОЧНАЯ ФАЗА (МАФИЯ БЕЗ ТАЙМЕРА -> ШЕРИФ -> ДОКТОР)
  // =========================================================================
  startNightPhase() {
    this.invalidateOps();
    if (this.checkWinCondition('', { enteringNight: true })) {
      return;
    }
    this.state.lastVoteBreakdown = null;
    this.state.currentSpeakerId = null;
    this.emitSoftMute();
    this.state.night.mafiaVotes = {};
    this.state.night.mafiaTargetId = null;
    this.state.night.sheriffTargetId = null;
    this.state.night.doctorTargetId = null;

    this.startNightMafia();
  }

  startNightMafia() {
    this.invalidateOps();
    this.state.phase = 'NIGHT_MAFIA';
    this.state.phaseEndsAt = null;
    this.state.timerStartsAt = null;
    this.state.hasTimer = false;

    const livingMafia = this.getLivingRolePlayers((r) => isMafiaRole(r));
    this.sayAsync('Город засыпает. Просыпается мафия', 'night', (leadInMs) => {
      this.broadcast(this.room);
      if (livingMafia.length === 0) {
        this.scheduleNoVisibleTimer(leadInMs + randBetween(5_000, 7_000, this.timeScale), () => {
          this.finishNightMafia();
        });
        return;
      }
      this.scheduleNoVisibleTimer(
        leadInMs,
        () => {
          this.state.speakingLeadIn = false;
          this.broadcast(this.room);
          this.triggerBotsForCurrentPhase();
        },
        { clearSpeakingLeadIn: true }
      );
    });
  }

  hasRoleInCurrentGame(roleName) {
    for (const r of this.state.roles.values()) {
      if (r === roleName) return true;
    }
    return false;
  }

  finishNightMafia() {
    this.invalidateOps();
    const hasSheriff = this.hasRoleInCurrentGame('sheriff');
    const hasDoctor = this.hasRoleInCurrentGame('doctor');
    this.state.phase = hasSheriff || hasDoctor ? 'NIGHT_TRANSITION' : 'NIGHT_END_PAUSE';
    this.nextNightStep = hasSheriff ? 'sheriff' : hasDoctor ? 'doctor' : 'morning';
    this.sayAsync('Мафия сделала свой выбор. Мафия засыпает', 'phase', (leadInMs) => {
      this.broadcast(this.room);
      if (hasSheriff) {
        this.scheduleNoVisibleTimer(leadInMs + randBetween(3_000, 5_000, this.timeScale), () => {
          this.startNightSheriff();
        });
      } else if (hasDoctor) {
        this.scheduleNoVisibleTimer(leadInMs + randBetween(3_000, 5_000, this.timeScale), () => {
          this.startNightDoctor();
        });
      } else {
        this.scheduleNoVisibleTimer(leadInMs + randBetween(2_000, 3_000, this.timeScale), () => {
          this.resolveMorning();
        });
      }
    });
  }

  startNightSheriff() {
    if (!this.hasRoleInCurrentGame('sheriff')) {
      if (this.hasRoleInCurrentGame('doctor')) {
        this.startNightDoctor();
      } else {
        this.resolveMorning();
      }
      return;
    }
    this.invalidateOps();
    this.state.phase = 'NIGHT_SHERIFF';
    this.state.phaseEndsAt = null;
    this.state.timerStartsAt = null;
    this.state.hasTimer = false;

    const livingSheriffs = this.getLivingRolePlayers((r) => r === 'sheriff');
    this.sayAsync('Просыпается шериф. Шериф делает свой выбор', 'phase', (leadInMs) => {
      this.broadcast(this.room);
      if (livingSheriffs.length === 0) {
        // Шериф был в партии, но уже выбыл — имитируем ход паузой 5–7 сек
        this.scheduleNoVisibleTimer(leadInMs + randBetween(5_000, 7_000, this.timeScale), () => {
          this.finishNightSheriff();
        });
        return;
      }
      this.scheduleNoVisibleTimer(
        leadInMs,
        () => {
          this.state.speakingLeadIn = false;
          this.broadcast(this.room);
          this.triggerBotsForCurrentPhase();
        },
        { clearSpeakingLeadIn: true }
      );
    });
  }

  finishNightSheriff() {
    this.invalidateOps();
    const hasDoctor = this.hasRoleInCurrentGame('doctor');
    this.state.phase = hasDoctor ? 'NIGHT_TRANSITION' : 'NIGHT_END_PAUSE';
    this.nextNightStep = hasDoctor ? 'doctor' : 'morning';
    this.sayAsync('Шериф сделал свой выбор. Шериф засыпает', 'phase', (leadInMs) => {
      this.broadcast(this.room);
      if (hasDoctor) {
        this.scheduleNoVisibleTimer(leadInMs + randBetween(3_000, 5_000, this.timeScale), () => {
          this.startNightDoctor();
        });
      } else {
        this.scheduleNoVisibleTimer(leadInMs + randBetween(2_000, 3_000, this.timeScale), () => {
          this.resolveMorning();
        });
      }
    });
  }

  startNightDoctor() {
    if (!this.hasRoleInCurrentGame('doctor')) {
      this.resolveMorning();
      return;
    }
    this.invalidateOps();
    this.state.phase = 'NIGHT_DOCTOR';
    this.state.phaseEndsAt = null;
    this.state.timerStartsAt = null;
    this.state.hasTimer = false;

    const livingDoctors = this.getLivingRolePlayers((r) => r === 'doctor');
    this.sayAsync('Просыпается доктор', 'phase', (leadInMs) => {
      this.broadcast(this.room);
      if (livingDoctors.length === 0) {
        // Доктор был в партии, но уже выбыл — имитируем ход паузой 5–7 сек
        this.scheduleNoVisibleTimer(leadInMs + randBetween(5_000, 7_000, this.timeScale), () => {
          this.finishNightDoctor();
        });
        return;
      }
      this.scheduleNoVisibleTimer(
        leadInMs,
        () => {
          this.state.speakingLeadIn = false;
          this.broadcast(this.room);
          this.triggerBotsForCurrentPhase();
        },
        { clearSpeakingLeadIn: true }
      );
    });
  }

  finishNightDoctor() {
    this.invalidateOps();
    this.state.phase = 'NIGHT_END_PAUSE';
    this.sayAsync('Доктор сделал свой выбор. Доктор засыпает', 'phase', (leadInMs) => {
      this.broadcast(this.room);
      this.scheduleNoVisibleTimer(leadInMs + randBetween(2_000, 3_000, this.timeScale), () => {
        this.resolveMorning();
      });
    });
  }

  handleNightAction(playerId, { targetId, confirm } = {}) {
    if (this.state.paused) {
      return { ok: false, error: 'Игра на паузе.' };
    }
    if (!this.state.aliveIds.has(playerId)) {
      return { ok: false, error: 'Выбывший игрок не может действовать ночью.' };
    }
    const role = this.state.roles.get(playerId);

    if (this.state.phase === 'NIGHT_MAFIA') {
      if (!isMafiaRole(role)) {
        return { ok: false, error: 'Сейчас ходит только Мафия.' };
      }
      if (!targetId || !this.state.aliveIds.has(targetId)) {
        return { ok: false, error: 'Выберите живого игрока.' };
      }

      this.state.night.mafiaVotes[playerId] = targetId;
      const livingMafia = this.getLivingRolePlayers((r) => isMafiaRole(r));
      if (!this.isBotPlayer(playerId) && !this.settings.manualBotControl) {
        for (const m of livingMafia) {
          if (m.isBot) this.state.night.mafiaVotes[m.id] = targetId;
        }
      }

      const allVoted = livingMafia.every((m) => Boolean(this.state.night.mafiaVotes[m.id]));
      const uniqueTargets = new Set(livingMafia.map((m) => this.state.night.mafiaVotes[m.id]).filter(Boolean));

      const shouldCommit =
        livingMafia.length === 1 ||
        (allVoted && uniqueTargets.size === 1) ||
        (Boolean(confirm) && (role === 'don' || this.isBotPlayer(playerId)));

      if (shouldCommit) {
        this.state.night.mafiaTargetId = targetId;
        this.finishNightMafia();
      } else {
        this.broadcast(this.room);
      }
      return { ok: true };
    }

    if (this.state.phase === 'NIGHT_SHERIFF') {
      if (role !== 'sheriff') {
        return { ok: false, error: 'Сейчас ходит только Шериф.' };
      }
      if (!targetId || !this.state.aliveIds.has(targetId) || targetId === playerId) {
        return { ok: false, error: 'Выберите другого живого игрока для проверки.' };
      }

      this.state.night.sheriffTargetId = targetId;
      const targetRole = this.state.roles.get(targetId);
      const targetPlayer = this.room.players.get(targetId);
      this.state.sheriffChecks.push({
        targetId,
        seat: targetPlayer ? targetPlayer.seat : '?',
        name: targetPlayer ? targetPlayer.name : 'Игрок',
        isMafia: isMafiaRole(targetRole),
        night: this.state.dayNumber,
      });

      this.finishNightSheriff();
      return { ok: true };
    }

    if (this.state.phase === 'NIGHT_DOCTOR') {
      if (role !== 'doctor') {
        return { ok: false, error: 'Сейчас ходит только Доктор.' };
      }
      if (!targetId || !this.state.aliveIds.has(targetId)) {
        return { ok: false, error: 'Выберите живого игрока для лечения.' };
      }
      const alive = this.getAlivePlayers();
      if (this.state.night.lastDoctorTargetId === targetId && alive.length > 1) {
        return { ok: false, error: 'Нельзя лечить одного и того же игрока две ночи подряд.' };
      }

      this.state.night.doctorTargetId = targetId;
      this.state.night.lastDoctorTargetId = targetId;
      this.finishNightDoctor();
      return { ok: true };
    }

    return { ok: false, error: 'Сейчас не время ночного действия.' };
  }

  // =========================================================================
  // 6. УТРО И УСЛОВИЯ ПОБЕДЫ
  // =========================================================================
  resolveMorning() {
    this.invalidateOps();
    this.state.dayNumber += 1;
    this.state.phase = 'MORNING_RESULT';
    this.state.currentSpeakerId = null;

    const shotId = this.state.night.mafiaTargetId;
    const healedId = this.state.night.doctorTargetId;
    const killedId = shotId && shotId !== healedId && this.state.aliveIds.has(shotId) ? shotId : null;

    // Ночное убийство БЕЗ прощальных 30 секунд:
    // сразу переводим игрока в статус выбывшего, выключаем микрофон и камеру и накладываем заглушку «УБИТ».
    if (killedId) {
      this.state.aliveIds.delete(killedId);
      this.state.eliminatedInfo[killedId] = {
        reason: 'night',
        day: this.state.dayNumber,
        fullyMuted: true,
      };
      const deadPlayer = this.room.players.get(killedId);
      if (deadPlayer) {
        deadPlayer.micOn = false;
        deadPlayer.camOn = false;
        deadPlayer.screenOn = false;
        deadPlayer.screenAudioOn = false;
      }
    }

    this.sayAsync('Город спит... И город просыпается', 'morning', (leadInMs) => {
      this.broadcast(this.room);
      this.scheduleNoVisibleTimer(leadInMs + this.ms(1_400), () => {
        if (killedId) {
          const seat = this.getPlayerSeat(killedId);
          const killPhrase = `Этой ночью был убит игрок номер ${seat}`;
          if (this.checkWinCondition(killPhrase, { enteringNight: false })) {
            return;
          }
          this.sayAsync(killPhrase, 'eliminated', (killLeadMs) => {
            this.broadcast(this.room);
            this.scheduleNoVisibleTimer(killLeadMs + this.ms(1_400), () => {
              this.startDayCircle();
            });
          });
        } else {
          this.sayAsync('Этой ночью никто не погиб', 'morning', (peaceLeadMs) => {
            this.broadcast(this.room);
            this.scheduleNoVisibleTimer(peaceLeadMs + this.ms(1_400), () => {
              this.startDayCircle();
            });
          });
        }
      });
    });
  }

  checkWinCondition(prefixPhrase = '', { enteringNight = false } = {}) {
    const livingMafia = this.getLivingRolePlayers((r) => isMafiaRole(r)).length;
    const livingGood = this.getLivingRolePlayers((r) => !isMafiaRole(r)).length;
    const livingDoctor = this.getLivingRolePlayers((r) => r === 'doctor').length;

    if (livingMafia === 0) {
      this.invalidateOps();
      this.state.phase = 'GAME_OVER';
      this.state.paused = false;
      this.state.speakingLeadIn = false;
      this.state.winner = 'civilians';
      this.state.winnerText = 'Победа мирных жителей! Вся мафия устранена.';
      const winText = prefixPhrase
        ? `${prefixPhrase}. Игра окончена! Победили мирные жители!`
        : 'Игра окончена! Победили мирные жители!';
      this.sayAsync(winText, 'win', () => {
        this.state.speakingLeadIn = false;
        this.broadcast(this.room);
      });
      return true;
    }

    // Автоматическая победа Мафии:
    // 1. Мафии >= мирных (например, 1 на 1 или 2 на 2) — сразу победа мафии.
    // 2. Перед уходом в ночь осталось, например, 1 мафия и 2 мирных БЕЗ живого доктора —
    //    в ночь идти нельзя, мафия гарантированно побеждает. Если же есть живой Доктор
    //    (1 мафия + 1 доктор + 1 мирный), у города есть шанс на спасение — уходим в ночь!
    const doomedBeforeNight = enteringNight && livingDoctor === 0 && livingMafia >= livingGood - 1;
    if (livingMafia >= livingGood || doomedBeforeNight) {
      this.invalidateOps();
      this.state.phase = 'GAME_OVER';
      this.state.paused = false;
      this.state.speakingLeadIn = false;
      this.state.winner = 'mafia';
      this.state.winnerText = doomedBeforeNight
        ? 'Победа Мафии! Без живого доктора город не сможет пережить ночь.'
        : 'Победа Мафии! Мафия захватила город.';
      const winText = prefixPhrase
        ? `${prefixPhrase}. Игра окончена! Победила мафия!`
        : 'Игра окончена! Победила мафия!';
      this.sayAsync(winText, 'win', () => {
        this.state.speakingLeadIn = false;
        this.broadcast(this.room);
      });
      return true;
    }

    return false;
  }

  // =========================================================================
  // 7. ДОСРОЧНОЕ ЗАВЕРШЕНИЕ РЕЧИ / ПРОПУСК ХОСТОМ / УХОД ИГРОКА
  // =========================================================================
  handleEndSpeech(playerId) {
    if (this.state.paused) {
      return { ok: false, error: 'Игра на паузе.' };
    }
    if (this.state.currentSpeakerId !== playerId) {
      return { ok: false, error: 'Сейчас не ваша речь.' };
    }
    this.invalidateOps();
    if (this.state.phase === 'DAY_SPEECH') {
      this.onDaySpeechFinished();
      return { ok: true };
    }
    if (this.state.phase === 'DEFENSE_SPEECH') {
      this.onDefenseSpeechFinished();
      return { ok: true };
    }
    if (this.state.phase === 'LAST_WORD') {
      this.finishLastWord();
      return { ok: true };
    }
    return { ok: false, error: 'Нельзя завершить эту фазу.' };
  }

  handleHostSkip(requesterId) {
    if (requesterId !== this.room.hostId) {
      return { ok: false, error: 'Пропустить этап может только хост.' };
    }
    if (!this.state.active || this.state.phase === 'GAME_OVER') {
      return { ok: false, error: 'Игра не запущена.' };
    }
    const pendingCb = this.timerCallback;
    const mode = this.timerMode;
    this.state.paused = false;
    this.state.speakingLeadIn = false;
    this.invalidateOps();
    const ph = this.state.phase;
    if (ph === 'ROLE_REVEAL') {
      for (const p of this.getAlivePlayers()) this.state.roleAcceptedIds.add(p.id);
      this.checkAllRolesAccepted();
    } else if (ph === 'ROLE_REVEAL_DONE') {
      this.startDayCircle();
    } else if (ph === 'DAY_SPEECH') {
      this.onDaySpeechFinished();
    } else if (ph === 'DAY_NOMINATE_PROMPT') {
      this.advanceAfterDaySpeaker();
    } else if (ph === 'NOMINATIONS_ANNOUNCE') {
      this.startDefenseSpeeches(this.state.nominatedIds, false);
    } else if (ph === 'DEFENSE_SPEECH') {
      this.onDefenseSpeechFinished();
    } else if (ph === 'VOTING_ANNOUNCE') {
      this.startVotingPhase(this.state.defenseQueue);
    } else if (ph === 'VOTING_CANDIDATE') {
      this.state.votingIndex += 1;
      this.beginVotingForCandidate();
    } else if (ph === 'LAST_WORD') {
      this.finishLastWord();
    } else if (ph === 'NIGHT_MAFIA') {
      this.finishNightMafia();
    } else if (ph === 'NIGHT_SHERIFF') {
      this.finishNightSheriff();
    } else if (ph === 'NIGHT_DOCTOR') {
      this.finishNightDoctor();
    } else if (mode === 'hidden' && pendingCb) {
      pendingCb();
    } else if (ph === 'NIGHT_TRANSITION') {
      if (this.nextNightStep === 'sheriff') this.startNightSheriff();
      else if (this.nextNightStep === 'doctor') this.startNightDoctor();
      else if (this.nextNightStep === 'morning') this.resolveMorning();
      else this.startNightPhase();
    } else if (ph === 'VOTING_RESULTS') {
      const vb = this.state.lastVoteBreakdown;
      if (vb && vb.outcome === 'eliminated') {
        const leader = vb.candidates?.find((c) => c.isLeader);
        if (leader) {
          this.beginLastWord(leader.id, 'vote', 'night');
          return { ok: true };
        }
      } else if (vb && vb.outcome === 'autocatastrophe') {
        const leaders = (vb.candidates || []).filter((c) => c.isLeader).map((c) => c.id);
        if (leaders.length >= 2) {
          this.startDefenseSpeeches(leaders, true);
          return { ok: true };
        }
      }
      this.startNightPhase();
    } else if (ph === 'NIGHT_END_PAUSE') {
      this.resolveMorning();
    } else if (ph === 'MORNING_RESULT') {
      this.startDayCircle();
    }
    return { ok: true };
  }

  handleMafiaChat(playerId, text) {
    if (!this.state.active) return { ok: false, error: 'Игра не запущена.' };
    const role = this.state.roles.get(playerId);
    if (!isMafiaRole(role) || !this.state.aliveIds.has(playerId)) {
      return { ok: false, error: 'Чат мафии доступен только живой мафии.' };
    }
    const player = this.room.players.get(playerId);
    this.state.mafiaMessages.push({
      id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      authorId: playerId,
      author: player ? player.name : 'Мафия',
      seat: player ? player.seat : '?',
      text,
      ts: Date.now(),
    });
    if (this.state.mafiaMessages.length > 60) {
      this.state.mafiaMessages.splice(0, this.state.mafiaMessages.length - 60);
    }
    this.broadcast(this.room);
    return { ok: true };
  }

  onPlayerRemoved(playerId) {
    if (!this.state.active || this.state.phase === 'GAME_OVER') return;
    const wasAlive = this.state.aliveIds.has(playerId);
    this.state.aliveIds.delete(playerId);
    this.state.roleAcceptedIds.delete(playerId);
    this.state.nominatedIds = this.state.nominatedIds.filter((id) => id !== playerId);
    this.state.passedVotersForCurrent.delete(playerId);
    delete this.state.votesByVoter[playerId];
    delete this.state.night.mafiaVotes[playerId];
    for (const [mId, tId] of Object.entries(this.state.night.mafiaVotes)) {
      if (tId === playerId) delete this.state.night.mafiaVotes[mId];
    }

    if (wasAlive) {
      this.state.eliminatedInfo[playerId] = {
        reason: 'left',
        day: this.state.dayNumber,
        fullyMuted: true,
      };
    }

    if (this.checkWinCondition()) return;

    const ph = this.state.phase;

    if (ph === 'ROLE_REVEAL') {
      this.checkAllRolesAccepted();
      return;
    }

    // Если вышел текущий выступающий (включая DAY_NOMINATE_PROMPT и во время паузы) — не зависаем
    if (this.state.currentSpeakerId === playerId) {
      this.state.paused = false;
      this.invalidateOps();
      if (ph === 'DAY_SPEECH') {
        if (this.state.dayNumber === 1) this.onDaySpeechFinished();
        else this.advanceAfterDaySpeaker();
      } else if (ph === 'DAY_NOMINATE_PROMPT') {
        this.advanceAfterDaySpeaker();
      } else if (ph === 'DEFENSE_SPEECH') {
        this.onDefenseSpeechFinished();
      } else if (ph === 'LAST_WORD') {
        this.finishLastWord();
      }
      return;
    }

    // Если игрок вышел во время ночной фазы (без жёсткого таймера) — не допускаем вечного зависания
    if (ph === 'NIGHT_MAFIA') {
      const livingMafia = this.getLivingRolePlayers((r) => isMafiaRole(r));
      if (livingMafia.length === 0) {
        this.finishNightMafia();
        return;
      }
      const allVoted = livingMafia.every((m) => Boolean(this.state.night.mafiaVotes[m.id]));
      const uniqueTargets = new Set(livingMafia.map((m) => this.state.night.mafiaVotes[m.id]).filter(Boolean));
      if (allVoted && uniqueTargets.size === 1) {
        this.state.night.mafiaTargetId = Array.from(uniqueTargets)[0];
        this.finishNightMafia();
        return;
      }
      if (!this.state.paused && !this.state.speakingLeadIn) {
        this.triggerBotsForCurrentPhase();
      }
      return;
    }

    if (ph === 'NIGHT_SHERIFF') {
      if (this.getLivingRolePlayers((r) => r === 'sheriff').length === 0) {
        this.finishNightSheriff();
      }
      return;
    }

    if (ph === 'NIGHT_DOCTOR') {
      if (this.getLivingRolePlayers((r) => r === 'doctor').length === 0) {
        this.finishNightDoctor();
      }
      return;
    }

    // Если игрок вышел во время голосования (кандидат или последний неопределившийся избиратель)
    if (ph === 'VOTING_CANDIDATE') {
      const currentCandId = this.state.votingCandidates[this.state.votingIndex];
      if (currentCandId === playerId) {
        this.state.votingCandidates = this.state.votingCandidates.filter((id) => id !== playerId);
        this.beginVotingForCandidate();
        return;
      }
      const removedIdx = this.state.votingCandidates.indexOf(playerId);
      if (removedIdx !== -1) {
        this.state.votingCandidates.splice(removedIdx, 1);
        if (removedIdx < this.state.votingIndex) {
          this.state.votingIndex = Math.max(0, this.state.votingIndex - 1);
        }
      }
      const activeCand = this.state.votingCandidates[this.state.votingIndex];
      if (activeCand) {
        const remainingUndecided = this.getAlivePlayers().filter(
          (p) =>
            p.id !== activeCand &&
            !this.state.votesByVoter[p.id] &&
            !this.state.passedVotersForCurrent.has(p.id)
        );
        if (remainingUndecided.length === 0 && !this.state.paused) {
          this.invalidateOps();
          this.state.speakingLeadIn = false;
          this.broadcast(this.room);
          this.scheduleNoVisibleTimer(this.ms(500), () => {
            this.state.votingIndex += 1;
            this.beginVotingForCandidate();
          });
        }
      }
    }
  }

  // =========================================================================
  // 8. ПЕРСОНАЛИЗИРОВАННЫЙ СНИМОК СОСТОЯНИЯ (+ ПАНЕЛЬ РУЧНОГО УПРАВЛЕНИЯ БОТАМИ)
  // =========================================================================
  buildBotControlPromptForHost() {
    const st = this.state;
    if (!this.settings.manualBotControl || !st.active || st.phase === 'GAME_OVER') return null;

    if (st.phase === 'ROLE_REVEAL') {
      const pendingBots = this.getAlivePlayers()
        .filter((p) => p.isBot && !st.roleAcceptedIds.has(p.id))
        .map((p) => ({
          id: p.id,
          seat: p.seat,
          name: p.name,
          roleLabel: ROLE_LABELS[st.roles.get(p.id)] || '',
        }));
      if (pendingBots.length === 0) return null;
      return {
        action: 'bot_accept_roles',
        bots: pendingBots,
      };
    }

    if (
      (st.phase === 'DAY_SPEECH' || st.phase === 'DEFENSE_SPEECH' || st.phase === 'LAST_WORD') &&
      this.isBotPlayer(st.currentSpeakerId)
    ) {
      const bot = this.room.players.get(st.currentSpeakerId);
      if (!bot) return null;
      const canNominate = st.phase === 'DAY_SPEECH' && st.dayNumber >= 2 && !st.speakerNominated;
      return {
        action: 'bot_speech',
        phase: st.phase,
        botId: bot.id,
        seat: bot.seat,
        name: bot.name,
        canNominate,
        targets: canNominate
          ? this.getAvailableNominationTargets().map((p) => ({ id: p.id, seat: p.seat, name: p.name }))
          : [],
      };
    }

    if (st.phase === 'DAY_NOMINATE_PROMPT' && this.isBotPlayer(st.currentSpeakerId)) {
      const bot = this.room.players.get(st.currentSpeakerId);
      if (!bot) return null;
      return {
        action: 'bot_nominate_prompt',
        botId: bot.id,
        seat: bot.seat,
        name: bot.name,
        targets: this.getAvailableNominationTargets().map((p) => ({ id: p.id, seat: p.seat, name: p.name })),
      };
    }

    if (st.phase === 'NIGHT_MAFIA') {
      const botMafia = this.getLivingRolePlayers((r) => isMafiaRole(r)).filter((p) => p.isBot);
      if (botMafia.length === 0) return null;
      return {
        action: 'bot_night',
        nightRole: 'mafia',
        bots: botMafia.map((b) => ({ id: b.id, seat: b.seat, name: b.name })),
        botId: botMafia[0].id,
        targets: this.getAlivePlayers().map((p) => ({
          id: p.id,
          seat: p.seat,
          name: p.name,
          isMafia: isMafiaRole(st.roles.get(p.id)),
        })),
        mafiaVotes: { ...st.night.mafiaVotes },
      };
    }

    if (st.phase === 'NIGHT_SHERIFF') {
      const botSheriff = this.getLivingRolePlayers((r) => r === 'sheriff').find((p) => p.isBot);
      if (!botSheriff) return null;
      return {
        action: 'bot_night',
        nightRole: 'sheriff',
        botId: botSheriff.id,
        seat: botSheriff.seat,
        name: botSheriff.name,
        targets: this.getAlivePlayers()
          .filter((p) => p.id !== botSheriff.id)
          .map((p) => ({ id: p.id, seat: p.seat, name: p.name })),
      };
    }

    if (st.phase === 'NIGHT_DOCTOR') {
      const botDoc = this.getLivingRolePlayers((r) => r === 'doctor').find((p) => p.isBot);
      if (!botDoc) return null;
      const alive = this.getAlivePlayers();
      return {
        action: 'bot_night',
        nightRole: 'doctor',
        botId: botDoc.id,
        seat: botDoc.seat,
        name: botDoc.name,
        targets: alive.map((p) => ({
          id: p.id,
          seat: p.seat,
          name: p.name,
          blocked: alive.length > 1 && st.night.lastDoctorTargetId === p.id,
        })),
      };
    }

    if (st.phase === 'VOTING_CANDIDATE') {
      const candidateId = st.votingCandidates[st.votingIndex];
      if (!candidateId) return null;
      const botVoters = this.getEligibleVotersForCandidate(candidateId)
        .filter((p) => p.isBot && !st.passedVotersForCurrent.has(p.id))
        .map((p) => ({ id: p.id, seat: p.seat, name: p.name }));
      if (botVoters.length === 0) return null;
      return {
        action: 'bot_vote',
        candidateId,
        candidateSeat: this.getPlayerSeat(candidateId),
        bots: botVoters,
      };
    }

    return null;
  }

  getPublicStateForViewer(viewerId) {
    const st = this.state;
    const myRole = viewerId ? st.roles.get(viewerId) || null : null;
    const viewerIsAlive = Boolean(viewerId && st.aliveIds.has(viewerId));
    const viewerIsMafia = isMafiaRole(myRole);

    const mediaPolicy = this.getMediaPolicy();

    let votingPrompt = null;
    if (st.phase === 'VOTING_CANDIDATE') {
      const candidateId = st.votingCandidates[st.votingIndex] || null;
      const alreadyVoted = Boolean(viewerId && st.votesByVoter[viewerId]);
      const alreadyPassed = Boolean(viewerId && st.passedVotersForCurrent.has(viewerId));
      const canVoteHere = Boolean(
        candidateId &&
          viewerIsAlive &&
          viewerId !== candidateId &&
          !alreadyVoted &&
          !alreadyPassed
      );
      votingPrompt = {
        candidateId,
        candidateSeat: candidateId ? this.getPlayerSeat(candidateId) : null,
        canVote: canVoteHere,
        alreadyVoted,
        alreadyPassed,
        orderSeats: st.votingCandidates.map((id) => this.getPlayerSeat(id)),
      };
    }

    let nightPrompt = null;
    if (st.phase === 'NIGHT_MAFIA' && viewerIsAlive && viewerIsMafia) {
      const livingMafiaCount = this.getLivingRolePlayers((r) => isMafiaRole(r)).length;
      nightPrompt = {
        role: myRole,
        action: 'mafia_kill',
        title: livingMafiaCount > 1 ? 'Выберите жертву (согласуйте с мафией)' : 'Выберите жертву этой ночи',
        targets: this.getAlivePlayers().map((p) => ({
          id: p.id,
          seat: p.seat,
          name: p.name,
          isMafia: isMafiaRole(st.roles.get(p.id)),
        })),
        mafiaVotes: { ...st.night.mafiaVotes },
        canConfirmAsDon: myRole === 'don' && livingMafiaCount > 1,
      };
    } else if (st.phase === 'NIGHT_SHERIFF' && viewerIsAlive && myRole === 'sheriff') {
      nightPrompt = {
        role: 'sheriff',
        action: 'sheriff_check',
        title: 'Выберите игрока для проверки',
        targets: this.getAlivePlayers()
          .filter((p) => p.id !== viewerId)
          .map((p) => ({ id: p.id, seat: p.seat, name: p.name })),
      };
    } else if (st.phase === 'NIGHT_DOCTOR' && viewerIsAlive && myRole === 'doctor') {
      const alive = this.getAlivePlayers();
      nightPrompt = {
        role: 'doctor',
        action: 'doctor_heal',
        title: 'Выберите игрока для лечения',
        lastDoctorTargetId: alive.length > 1 ? st.night.lastDoctorTargetId : null,
        targets: alive.map((p) => ({
          id: p.id,
          seat: p.seat,
          name: p.name,
          blocked: alive.length > 1 && st.night.lastDoctorTargetId === p.id,
        })),
      };
    }

    let nominationPrompt = null;
    if (
      st.dayNumber >= 2 &&
      (st.phase === 'DAY_SPEECH' || st.phase === 'DAY_NOMINATE_PROMPT') &&
      st.currentSpeakerId === viewerId &&
      !st.speakerNominated
    ) {
      nominationPrompt = {
        isAfterMinute: st.phase === 'DAY_NOMINATE_PROMPT',
        targets: this.getAvailableNominationTargets().map((p) => ({
          id: p.id,
          seat: p.seat,
          name: p.name,
        })),
      };
    }

    const revealedRoles = {};
    if (st.phase === 'GAME_OVER') {
      for (const [pid, r] of st.roles.entries()) {
        revealedRoles[pid] = { role: r, label: ROLE_LABELS[r] || r };
      }
    }

    const mafiaTeam =
      viewerIsMafia && st.active
        ? Array.from(st.roles.entries())
            .filter(([, r]) => isMafiaRole(r))
            .map(([pid, r]) => ({
              id: pid,
              seat: this.getPlayerSeat(pid),
              name: this.room.players.get(pid)?.name || 'Игрок',
              role: r,
              label: ROLE_LABELS[r],
            }))
        : [];

    const botControlPrompt = viewerId === this.room.hostId ? this.buildBotControlPromptForHost() : null;

    return {
      active: st.active,
      paused: st.paused,
      phase: st.phase,
      dayNumber: st.dayNumber,
      speakingLeadIn: st.speakingLeadIn,
      timerStartsAt: st.timerStartsAt,
      phaseEndsAt: st.phaseEndsAt,
      phaseDurationMs: st.phaseDurationMs,
      pausedRemainingMs: this.pausedRemainingMs,
      hasTimer: st.hasTimer,
      serverNow: Date.now(),
      settings: { ...this.settings },
      lastBotText: st.lastBotText,
      lastBotSpeechId: st.lastBotSpeechId,
      lastBotAudioUrl: st.lastBotAudioUrl,
      roleAcceptProgress: {
        accepted: st.roleAcceptedIds.size,
        total: st.aliveIds.size,
        viewerAccepted: Boolean(viewerId && st.roleAcceptedIds.has(viewerId)),
      },
      currentSpeakerId: st.currentSpeakerId,
      currentSpeakerSeat: st.currentSpeakerId ? this.getPlayerSeat(st.currentSpeakerId) : null,
      nominatedSeats: st.nominatedIds.map((id) => this.getPlayerSeat(id)),
      isAutocatastrophe: st.isAutocatastrophe,
      aliveIds: Array.from(st.aliveIds),
      eliminatedInfo: st.eliminatedInfo,
      mediaPolicy,
      myRole: myRole ? { role: myRole, label: ROLE_LABELS[myRole] || myRole } : null,
      mafiaTeam,
      mafiaMessages: viewerIsMafia && st.active ? st.mafiaMessages.slice(-40) : [],
      sheriffChecks: myRole === 'sheriff' && st.active ? st.sheriffChecks : [],
      nominationPrompt,
      nightPrompt,
      votingPrompt,
      lastVoteBreakdown: st.lastVoteBreakdown,
      botControlPrompt,
      winner: st.winner,
      winnerText: st.winnerText,
      revealedRoles,
    };
  }
}

module.exports = { MafiaGameEngine, ROLE_LABELS };
