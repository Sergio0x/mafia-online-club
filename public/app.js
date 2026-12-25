const SESSION_KEY = 'mafia_online_session_v1';
const PREFS_KEY = 'mafia_online_media_prefs_v1';
const CUSTOM_BG_KEY = 'mafia_online_custom_bg_v1';
const PEER_VOLUMES_KEY = 'mafia_online_peer_volumes_v1';

const BG_PRESET_URLS = {
  'mafia-club': '/img/bg-mafia-club.jpg',
  'noir-city': '/img/bg-noir-city.jpg',
  'neon-studio': '/img/bg-neon-studio.jpg',
};

const DEFAULT_ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:stun.cloudflare.com:3478' },
];

const QUALITY_MAP = {
  360: { width: 640, height: 360 },
  480: { width: 854, height: 480 },
  720: { width: 1280, height: 720 },
  1080: { width: 1920, height: 1080 },
};

const SCREEN_QUALITY_MAP = {
  1080: { width: 1920, height: 1080, label: '1080p Full HD' },
  1440: { width: 2560, height: 1440, label: '2K QHD' },
  2160: { width: 3840, height: 2160, label: '4K UHD' },
};

const PHASE_LABELS = {
  LOBBY: 'Лобби',
  ROLE_REVEAL: 'Раздача ролей',
  ROLE_REVEAL_DONE: 'Роли розданы',
  DAY_SPEECH: 'Дневной круг',
  DAY_NOMINATE_PROMPT: 'Выставление',
  NOMINATIONS_ANNOUNCE: 'Выставленные игроки',
  DEFENSE_SPEECH: 'Оправдательная речь',
  VOTING_ANNOUNCE: 'Порядок голосования',
  VOTING_CANDIDATE: 'Голосование',
  VOTING_RESULTS: 'Итоги голосования',
  LAST_WORD: 'Прощальная речь',
  NIGHT_TRANSITION: 'Ночь',
  NIGHT_MAFIA: 'Ночь · Мафия',
  NIGHT_SHERIFF: 'Ночь · Шериф',
  NIGHT_DOCTOR: 'Ночь · Доктор',
  NIGHT_END_PAUSE: 'Рассвет',
  MORNING_RESULT: 'Утро',
  GAME_OVER: 'Игра окончена',
};

const ROLE_DESCRIPTIONS = {
  mafia: 'Ночью договаривайтесь с командой и выбирайте жертву. Днём притворяйтесь мирным.',
  don: 'Вы глава мафии. Ночью выбирайте цель вместе с командой и можете окончательно утвердить выстрел.',
  sheriff: 'Каждую ночь проверяйте одного игрока, чтобы узнать, является ли он мафией.',
  doctor: 'Каждую ночь лечите одного игрока (нельзя лечить одного и того же две ночи подряд).',
  civilian: 'Слушайте речи, выявляйте мафию и голосуйте днём за подозрительных игроков.',
};

const ROLE_ICONS = {
  mafia: '🔫',
  don: '🎩',
  sheriff: '🕵️',
  doctor: '💉',
  civilian: '🕊️',
};

function loadMediaPrefs() {
  const defaults = {
    selectedMicId: '',
    selectedSpeakerId: '',
    selectedCamId: '',
    echoCancellation: true,
    noiseSuppression: true,
    autoGainControl: true,
    voiceCompressor: true,
    masterVolume: 100,
    videoQuality: '720',
    videoFps: '24',
    screenQuality: '1440',
    screenFps: '30',
    mirrorSelf: true,
    videoCover: false,
    botVoiceEnabled: true,
    modernTheme: true,
    bgMode: 'none',
  };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    return raw ? { ...defaults, ...JSON.parse(raw) } : defaults;
  } catch {
    return defaults;
  }
}

function loadCustomBgDataUrl() {
  try {
    return localStorage.getItem(CUSTOM_BG_KEY) || '';
  } catch {
    return '';
  }
}

function normalizeVolName(name) {
  return String(name || '').trim().toLowerCase();
}

function loadSavedPeerVolumes() {
  try {
    const raw = localStorage.getItem(PEER_VOLUMES_KEY);
    if (!raw) return { byId: {}, byName: {} };
    const parsed = JSON.parse(raw);
    return {
      byId: parsed && typeof parsed.byId === 'object' && parsed.byId ? parsed.byId : {},
      byName: parsed && typeof parsed.byName === 'object' && parsed.byName ? parsed.byName : {},
    };
  } catch {
    return { byId: {}, byName: {} };
  }
}

function clampMasterVolume(val, fallback = 100) {
  if (val === null || val === undefined || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(0, Math.min(200, Math.round(n))) : fallback;
}

function clampPeerVolume(val, fallback = 1) {
  if (val === null || val === undefined || val === '') return fallback;
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(0, Math.min(3, Math.round(n * 100) / 100)) : fallback;
}

const savedPeerVolumes = loadSavedPeerVolumes();
let persistPeerVolumesTimer = null;

function flushSavedPeerVolumes() {
  if (persistPeerVolumesTimer) {
    clearTimeout(persistPeerVolumesTimer);
    persistPeerVolumesTimer = null;
  }
  try {
    const trimObj = (obj) => {
      const keys = Object.keys(obj);
      if (keys.length <= 160) return obj;
      const out = {};
      for (const k of keys.slice(-160)) out[k] = obj[k];
      return out;
    };
    savedPeerVolumes.byId = trimObj(savedPeerVolumes.byId);
    savedPeerVolumes.byName = trimObj(savedPeerVolumes.byName);
    localStorage.setItem(PEER_VOLUMES_KEY, JSON.stringify(savedPeerVolumes));
  } catch {
    // ignore storage quota errors
  }
}

function persistSavedPeerVolumes({ immediate = true } = {}) {
  if (immediate) {
    flushSavedPeerVolumes();
    return;
  }
  if (!persistPeerVolumesTimer) {
    persistPeerVolumesTimer = setTimeout(flushSavedPeerVolumes, 140);
  }
}

function getSavedPeerVolume(playerId, playerName = '') {
  if (playerId && Number.isFinite(savedPeerVolumes.byId[playerId])) {
    return clampPeerVolume(savedPeerVolumes.byId[playerId], 1);
  }
  const nk = normalizeVolName(playerName);
  if (nk && Number.isFinite(savedPeerVolumes.byName[nk])) {
    return clampPeerVolume(savedPeerVolumes.byName[nk], 1);
  }
  return 1;
}

function savePeerVolumePref(playerId, playerName, volFloat, { immediate = true } = {}) {
  const clamped = clampPeerVolume(volFloat, 1);
  if (playerId) savedPeerVolumes.byId[playerId] = clamped;
  const nk = normalizeVolName(playerName);
  if (nk) savedPeerVolumes.byName[nk] = clamped;
  persistSavedPeerVolumes({ immediate });
  return clamped;
}

const initialPrefs = loadMediaPrefs();

const state = {
  code: null,
  playerId: null,
  token: null,
  room: null,
  roomVersion: 0,
  ws: null,
  wsPingTimer: null,
  wsReconnectTimer: null,
  wsFallbackTimer: null,
  lastWsActivity: 0,
  eventSource: null,
  syncPollTimer: null,
  syncPollSkipCount: 0,
  iceServers: DEFAULT_ICE_SERVERS,
  isInviteMode: false,
  activeSettingsTab: 'mic',
  mobileTab: 'stage',
  lastSeenMsgCount: 0,
  unreadChatCount: 0,
  pinnedPlayerId: null,
  meshWatchdogTimer: null,
  meshWatchdogRunning: false,
  relayDemandCount: 0,
  lastRelaySubKey: '',
  botVoiceEnabled: initialPrefs.botVoiceEnabled !== false,
  modernTheme: initialPrefs.modernTheme !== false,
  pseudoFullscreen: false,
  roleBlurred: false,
  lastSpokenSpeechId: 0,
  phaseClockOffsetMs: 0,
  phaseTimerInterval: null,
  swapSourceId: null,
  dragSourceId: null,
  lastActionBarSig: '',
  lastMafiaMsgCount: -1,
  lastChatKey: '',
  lastSplashKey: '',
  dismissedVoteBreakdownId: null,
  lastRenderedVoteBreakdownId: null,
  lastSheriffCheckCount: 0,
  sheriffModalTimer: null,
  splashTimer: null,
  knownPlayerIds: null,
};

const media = {
  micOn: false,
  camOn: false,
  screenOn: false,
  screenAudioOn: false,
  deafened: false,
  userWantedCam: false,
  eliminatedCamShutdownDone: false,
  forcedMuted: false,
  forcedCamHidden: false,
  prevSpeakerId: null,
  prevNightMode: false,
  lastHandledSoftMuteSeq: 0,
  micOpSeq: 0,
  camOpSeq: 0,
  screenOpSeq: 0,
  previewOpSeq: 0,
  selectedMicId: initialPrefs.selectedMicId,
  selectedSpeakerId: initialPrefs.selectedSpeakerId,
  selectedCamId: initialPrefs.selectedCamId,
  echoCancellation: initialPrefs.echoCancellation,
  noiseSuppression: initialPrefs.noiseSuppression,
  autoGainControl: initialPrefs.autoGainControl,
  voiceCompressor: initialPrefs.voiceCompressor !== false,
  masterVolume: clampMasterVolume(initialPrefs.masterVolume, 100),
  videoQuality: String(initialPrefs.videoQuality || '720'),
  videoFps: String(initialPrefs.videoFps || '24'),
  screenQuality: String(initialPrefs.screenQuality || '1440'),
  screenFps: String(initialPrefs.screenFps || '30'),
  mirrorSelf: initialPrefs.mirrorSelf !== false,
  videoCover: Boolean(initialPrefs.videoCover),
  bgMode: String(initialPrefs.bgMode || 'none'),
  bgSelectionSeq: 0,
  customBgDataUrl: loadCustomBgDataUrl(),
  audioTrack: null,
  rawVideoTrack: null,
  videoTrack: null,
  localVideoStream: null,
  screenTrack: null,
  screenAudioTrack: null,
  localScreenStream: null,
  previewRawTrack: null,
  previewTrack: null,
  previewStream: null,
  loopbackActive: false,
  loopbackAudioEl: null,
  loopbackTrack: null,
  loopbackOpSeq: 0,
  audioCtx: null,
  masterGainNode: null,
  masterCompressorNode: null,
  masterOutputDest: null,
  masterOutputEl: null,
  masterRoutingMode: 'none',
  lastMasterRouteSig: '',
  masterRouteSeq: 0,
  audioCtxSinkId: '',
  localAnalyser: null,
  vadTimer: null,
};

/** @type {Map<string, object>} */
const peers = new Map();
/** @type {Map<string, object>} */
const cardsById = new Map();
/** @type {Map<string, number>} */
const peerDisconnectTimers = new Map();

const els = {
  landingShell: document.getElementById('landingShell'),
  landingView: document.getElementById('landingView'),
  roomView: document.getElementById('roomView'),
  inviteBanner: document.getElementById('inviteBanner'),
  inviteCodeBadge: document.getElementById('inviteCodeBadge'),
  playerNameInput: document.getElementById('playerNameInput'),
  maxPlayersSelect: document.getElementById('maxPlayersSelect'),
  createRoomBtn: document.getElementById('createRoomBtn'),
  roomCodeInput: document.getElementById('roomCodeInput'),
  joinRoomBtn: document.getElementById('joinRoomBtn'),
  landingError: document.getElementById('landingError'),

  roomCodeLabel: document.getElementById('roomCodeLabel'),
  roomStatusBadge: document.getElementById('roomStatusBadge'),
  playersCountLabel: document.getElementById('playersCountLabel'),
  connectionBadge: document.getElementById('connectionBadge'),
  myRolePillBtn: document.getElementById('myRolePillBtn'),
  modernThemeLink: document.getElementById('modernThemeLink'),
  themeToggleBtn: document.getElementById('themeToggleBtn'),
  botVoiceToggleBtn: document.getElementById('botVoiceToggleBtn'),
  copyLinkBtn: document.getElementById('copyLinkBtn'),
  sidebarCopyBtn: document.getElementById('sidebarCopyBtn'),
  inviteUrlText: document.getElementById('inviteUrlText'),
  audioUnlockBanner: document.getElementById('audioUnlockBanner'),
  audioUnlockBtn: document.getElementById('audioUnlockBtn'),
  httpsWarningBanner: document.getElementById('httpsWarningBanner'),

  botBanner: document.getElementById('botBanner'),
  phaseBadge: document.getElementById('phaseBadge'),
  pausedBadge: document.getElementById('pausedBadge'),
  botSpeechText: document.getElementById('botSpeechText'),
  phaseTimerLabel: document.getElementById('phaseTimerLabel'),
  gameActionBar: document.getElementById('gameActionBar'),

  stageViewport: document.getElementById('stageViewport'),
  stageGrid: document.getElementById('stageGrid'),
  focusModeBar: document.getElementById('focusModeBar'),
  focusModeLabel: document.getElementById('focusModeLabel'),
  focusScreenAudioWrap: document.getElementById('focusScreenAudioWrap'),
  focusScreenMuteBtn: document.getElementById('focusScreenMuteBtn'),
  focusScreenVolRange: document.getElementById('focusScreenVolRange'),
  nativeFullscreenBtn: document.getElementById('nativeFullscreenBtn'),
  exitFocusBtn: document.getElementById('exitFocusBtn'),
  phaseSplash: document.getElementById('phaseSplash'),
  voteResultsPanel: document.getElementById('voteResultsPanel'),
  voteResultsTitle: document.getElementById('voteResultsTitle'),
  closeVoteResultsBtn: document.getElementById('closeVoteResultsBtn'),
  voteResultsBody: document.getElementById('voteResultsBody'),
  sheriffResultModal: document.getElementById('sheriffResultModal'),
  sheriffResultCard: document.getElementById('sheriffResultCard'),
  sheriffResultEmblem: document.getElementById('sheriffResultEmblem'),
  sheriffResultTarget: document.getElementById('sheriffResultTarget'),
  sheriffResultVerdict: document.getElementById('sheriffResultVerdict'),
  closeSheriffResultBtn: document.getElementById('closeSheriffResultBtn'),
  cornerRoleWidget: document.getElementById('cornerRoleWidget'),
  cornerRoleIcon: document.getElementById('cornerRoleIcon'),
  cornerRoleName: document.getElementById('cornerRoleName'),
  cornerRoleToggleBtn: document.getElementById('cornerRoleToggleBtn'),
  roleRevealModal: document.getElementById('roleRevealModal'),
  roleRevealCard: document.getElementById('roleRevealCard'),
  roleRevealEmblem: document.getElementById('roleRevealEmblem'),
  roleRevealName: document.getElementById('roleRevealName'),
  roleRevealDesc: document.getElementById('roleRevealDesc'),
  roleRevealTeam: document.getElementById('roleRevealTeam'),
  roleRevealProgress: document.getElementById('roleRevealProgress'),
  acceptRoleBtn: document.getElementById('acceptRoleBtn'),
  mobileTabStageBtn: document.getElementById('mobileTabStageBtn'),
  mobileTabChatBtn: document.getElementById('mobileTabChatBtn'),
  chatUnreadBadge: document.getElementById('chatUnreadBadge'),
  dockSubStatus: document.getElementById('dockSubStatus'),
  micToggleBtn: document.getElementById('micToggleBtn'),
  micMenuBtn: document.getElementById('micMenuBtn'),
  camToggleBtn: document.getElementById('camToggleBtn'),
  camMenuBtn: document.getElementById('camMenuBtn'),
  screenSplitBtn: document.getElementById('screenSplitBtn'),
  screenToggleBtn: document.getElementById('screenToggleBtn'),
  screenMenuBtn: document.getElementById('screenMenuBtn'),
  deafenToggleBtn: document.getElementById('deafenToggleBtn'),
  speakerMenuBtn: document.getElementById('speakerMenuBtn'),
  readyToggleBtn: document.getElementById('readyToggleBtn'),
  dockSettingsBtn: document.getElementById('dockSettingsBtn'),
  leaveRoomBtn: document.getElementById('leaveRoomBtn'),

  devicePopover: document.getElementById('devicePopover'),
  closeDevicePopoverBtn: document.getElementById('closeDevicePopoverBtn'),
  settingsTabs: Array.from(document.querySelectorAll('.settings-tab')),
  settingsPanes: Array.from(document.querySelectorAll('.settings-pane')),

  micDeviceSelect: document.getElementById('micDeviceSelect'),
  refreshDevicesBtn: document.getElementById('refreshDevicesBtn'),
  micLevelStatus: document.getElementById('micLevelStatus'),
  micMeterFill: document.getElementById('micMeterFill'),
  micLoopbackBtn: document.getElementById('micLoopbackBtn'),
  echoCancelToggle: document.getElementById('echoCancelToggle'),
  noiseSuppressToggle: document.getElementById('noiseSuppressToggle'),
  autoGainToggle: document.getElementById('autoGainToggle'),

  speakerDeviceSelect: document.getElementById('speakerDeviceSelect'),
  refreshSpeakersBtn: document.getElementById('refreshSpeakersBtn'),
  speakerSupportHint: document.getElementById('speakerSupportHint'),
  masterVolumeRange: document.getElementById('masterVolumeRange'),
  masterVolumeValue: document.getElementById('masterVolumeValue'),
  voiceCompressorToggle: document.getElementById('voiceCompressorToggle'),
  testSpeakerBtn: document.getElementById('testSpeakerBtn'),
  resetPeerVolumesBtn: document.getElementById('resetPeerVolumesBtn'),

  camDeviceSelect: document.getElementById('camDeviceSelect'),
  refreshCamsBtn: document.getElementById('refreshCamsBtn'),
  videoQualitySelect: document.getElementById('videoQualitySelect'),
  videoFpsSelect: document.getElementById('videoFpsSelect'),
  screenQualitySelect: document.getElementById('screenQualitySelect'),
  screenFpsSelect: document.getElementById('screenFpsSelect'),
  mirrorSelfToggle: document.getElementById('mirrorSelfToggle'),
  videoCoverToggle: document.getElementById('videoCoverToggle'),
  bgPickerGrid: document.getElementById('bgPickerGrid'),
  bgStatusText: document.getElementById('bgStatusText'),
  customBgTileBtn: document.getElementById('customBgTileBtn'),
  customBgInput: document.getElementById('customBgInput'),
  camPreviewVideo: document.getElementById('camPreviewVideo'),
  camPreviewPlaceholder: document.getElementById('camPreviewPlaceholder'),
  previewCamBtn: document.getElementById('previewCamBtn'),

  devicePermHint: document.getElementById('devicePermHint'),
  grantMediaPermBtn: document.getElementById('grantMediaPermBtn'),

  hostPanel: document.getElementById('hostPanel'),
  hostLobbySetup: document.getElementById('hostLobbySetup'),
  hostMafiaCountSelect: document.getElementById('hostMafiaCountSelect'),
  hostSheriffToggle: document.getElementById('hostSheriffToggle'),
  hostDoctorToggle: document.getElementById('hostDoctorToggle'),
  addBotBtn: document.getElementById('addBotBtn'),
  removeBotBtn: document.getElementById('removeBotBtn'),
  botsCountLabel: document.getElementById('botsCountLabel'),
  startGameBtn: document.getElementById('startGameBtn'),
  hostActiveControls: document.getElementById('hostActiveControls'),
  pauseGameBtn: document.getElementById('pauseGameBtn'),
  skipPhaseBtn: document.getElementById('skipPhaseBtn'),
  stopGameBtn: document.getElementById('stopGameBtn'),
  hostBotModeRow: document.getElementById('hostBotModeRow'),
  toggleBotModeBtn: document.getElementById('toggleBotModeBtn'),
  toggleLockBtn: document.getElementById('toggleLockBtn'),
  hostMaxPlayersSelect: document.getElementById('hostMaxPlayersSelect'),

  roleSecretCard: document.getElementById('roleSecretCard'),
  roleSecretTitle: document.getElementById('roleSecretTitle'),
  toggleRoleBlurBtn: document.getElementById('toggleRoleBlurBtn'),
  roleSecretBody: document.getElementById('roleSecretBody'),
  mafiaChatWrap: document.getElementById('mafiaChatWrap'),
  mafiaChatMessages: document.getElementById('mafiaChatMessages'),
  mafiaChatForm: document.getElementById('mafiaChatForm'),
  mafiaChatInput: document.getElementById('mafiaChatInput'),

  chatMessages: document.getElementById('chatMessages'),
  chatForm: document.getElementById('chatForm'),
  chatInput: document.getElementById('chatInput'),
  toast: document.getElementById('toast'),
};

let saveMediaPrefsTimer = null;

function saveMediaPrefs() {
  if (saveMediaPrefsTimer) {
    clearTimeout(saveMediaPrefsTimer);
    saveMediaPrefsTimer = null;
  }
  try {
    localStorage.setItem(
      PREFS_KEY,
      JSON.stringify({
        selectedMicId: media.selectedMicId,
        selectedSpeakerId: media.selectedSpeakerId,
        selectedCamId: media.selectedCamId,
        echoCancellation: media.echoCancellation,
        noiseSuppression: media.noiseSuppression,
        autoGainControl: media.autoGainControl,
        voiceCompressor: media.voiceCompressor,
        masterVolume: media.masterVolume,
        videoQuality: media.videoQuality,
        videoFps: media.videoFps,
        screenQuality: media.screenQuality,
        screenFps: media.screenFps,
        mirrorSelf: media.mirrorSelf,
        videoCover: media.videoCover,
        botVoiceEnabled: state.botVoiceEnabled,
        modernTheme: state.modernTheme,
        bgMode: media.bgMode,
      })
    );
  } catch {
    // ignore storage errors
  }
}

function scheduleSaveMediaPrefs() {
  if (!saveMediaPrefsTimer) {
    saveMediaPrefsTimer = setTimeout(saveMediaPrefs, 140);
  }
}

function saveCustomBgDataUrl(dataUrl) {
  try {
    if (dataUrl) localStorage.setItem(CUSTOM_BG_KEY, dataUrl);
    else localStorage.removeItem(CUSTOM_BG_KEY);
  } catch {
    // ignore quota errors
  }
}

function setBgStatusText(text) {
  if (!els.bgStatusText) return;
  if (!text) {
    els.bgStatusText.classList.add('hidden');
    els.bgStatusText.textContent = '';
  } else {
    els.bgStatusText.textContent = text;
    els.bgStatusText.classList.remove('hidden');
  }
}

function syncBgPickerUI() {
  if (!els.bgPickerGrid) return;
  const tiles = els.bgPickerGrid.querySelectorAll('.bg-tile');
  for (const btn of tiles) {
    btn.classList.toggle('is-active', btn.dataset.bg === media.bgMode);
  }
  if (els.customBgTileBtn) {
    if (media.customBgDataUrl) {
      els.customBgTileBtn.style.backgroundImage = `url("${media.customBgDataUrl}")`;
      els.customBgTileBtn.classList.add('has-custom-img');
    } else {
      els.customBgTileBtn.style.backgroundImage = '';
      els.customBgTileBtn.classList.remove('has-custom-img');
    }
  }
}

function applyThemeUI() {
  if (els.modernThemeLink) {
    els.modernThemeLink.disabled = !state.modernTheme;
  }
  if (els.themeToggleBtn) {
    els.themeToggleBtn.textContent = state.modernTheme ? '✨ Модерн' : '🎨 Классика';
    els.themeToggleBtn.title = state.modernTheme
      ? 'Нажмите, чтобы откатиться к классическому дизайну'
      : 'Нажмите, чтобы включить современный стеклянный дизайн';
  }
}

function updateBotVoiceButtonUI() {
  if (!els.botVoiceToggleBtn) return;
  els.botVoiceToggleBtn.textContent = state.botVoiceEnabled ? '🔊 Ведущий' : '🔇 Ведущий';
  els.botVoiceToggleBtn.classList.toggle('btn-secondary', state.botVoiceEnabled);
  els.botVoiceToggleBtn.classList.toggle('btn-danger', !state.botVoiceEnabled);
}

function applyPrefsToSettingsUI() {
  els.echoCancelToggle.checked = media.echoCancellation;
  els.noiseSuppressToggle.checked = media.noiseSuppression;
  els.autoGainToggle.checked = media.autoGainControl;
  if (els.voiceCompressorToggle) els.voiceCompressorToggle.checked = media.voiceCompressor;
  els.masterVolumeRange.value = String(media.masterVolume);
  els.masterVolumeValue.textContent = `${media.masterVolume}%`;
  els.masterVolumeValue.classList.toggle('is-boosted', media.masterVolume > 100);
  els.videoQualitySelect.value = media.videoQuality;
  els.videoFpsSelect.value = media.videoFps;
  if (els.screenQualitySelect) els.screenQualitySelect.value = media.screenQuality;
  if (els.screenFpsSelect) els.screenFpsSelect.value = media.screenFps;
  if (els.screenSplitBtn) {
    const canShare = Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getDisplayMedia === 'function');
    els.screenSplitBtn.classList.toggle('hidden', !canShare);
  }
  els.mirrorSelfToggle.checked = media.mirrorSelf;
  if (els.videoCoverToggle) els.videoCoverToggle.checked = media.videoCover;
  if (els.stageGrid) els.stageGrid.classList.toggle('video-fit-cover', media.videoCover);
  if (media.bgMode === 'custom' && !media.customBgDataUrl) {
    media.bgMode = 'none';
  }
  syncBgPickerUI();
  updateBotVoiceButtonUI();
  applyThemeUI();
}

function showToast(text) {
  els.toast.textContent = text;
  els.toast.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => {
    els.toast.classList.add('hidden');
  }, 2800);
}

function showLandingError(msg) {
  if (!msg) {
    els.landingError.classList.add('hidden');
    els.landingError.textContent = '';
    return;
  }
  els.landingError.textContent = msg;
  els.landingError.classList.remove('hidden');
}

function saveSession() {
  if (!state.code || !state.playerId || !state.token) {
    sessionStorage.removeItem(SESSION_KEY);
    return;
  }
  sessionStorage.setItem(
    SESSION_KEY,
    JSON.stringify({
      code: state.code,
      playerId: state.playerId,
      token: state.token,
    })
  );
}

function loadSession() {
  try {
    const raw = sessionStorage.getItem(SESSION_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function getInviteUrl(code) {
  const base = state.room?.publicUrl || window.location.origin;
  return `${base}/?room=${encodeURIComponent(code)}`;
}

async function api(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json' },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Ошибка сервера (${res.status})`);
  }
  return data;
}

async function loadIceConfig() {
  try {
    const data = await api('/api/ice-config');
    if (Array.isArray(data.iceServers) && data.iceServers.length > 0) {
      state.iceServers = data.iceServers;
    }
  } catch {
    state.iceServers = DEFAULT_ICE_SERVERS;
  }
}

function isSecureForMedia() {
  return (
    window.isSecureContext ||
    window.location.hostname === 'localhost' ||
    window.location.hostname === '127.0.0.1'
  );
}

function supportsSinkId() {
  return typeof HTMLMediaElement !== 'undefined' && typeof HTMLMediaElement.prototype.setSinkId === 'function';
}

async function applySpeakerSinkToElement(audioEl) {
  if (!audioEl || !supportsSinkId()) return;
  const sinkId = media.selectedSpeakerId || 'default';
  if (audioEl._appliedSinkId === sinkId) return;
  try {
    await audioEl.setSinkId(sinkId);
    audioEl._appliedSinkId = sinkId;
  } catch {
    if (sinkId !== 'default') {
      media.selectedSpeakerId = '';
      saveMediaPrefs();
      try {
        await audioEl.setSinkId('default');
        audioEl._appliedSinkId = 'default';
      } catch {}
    }
  }
}

function getCurrentMediaPolicy() {
  return state.room?.game?.mediaPolicy || null;
}

function isRemoteAudioAllowed(peerId) {
  if (media.deafened) return false;
  const policy = getCurrentMediaPolicy();
  if (policy && Array.isArray(policy.forcedMutedIds) && policy.forcedMutedIds.includes(peerId)) {
    return false;
  }
  return true;
}

function isRemoteVideoAllowed(peerId) {
  const policy = getCurrentMediaPolicy();
  if (policy && Array.isArray(policy.forcedCamHiddenIds) && policy.forcedCamHiddenIds.includes(peerId)) {
    return false;
  }
  return true;
}

function isRemoteScreenAudioAllowed(peerId) {
  if (media.deafened) return false;
  const peer = peers.get(peerId);
  if (peer && peer.screenMuted) return false;
  const player = state.room?.players.find((p) => p.id === peerId);
  if (player && (!player.screenOn || !player.screenAudioOn)) return false;
  return isRemoteVideoAllowed(peerId);
}

function isAudioCtxBlocked(ctx = media.audioCtx) {
  return Boolean(ctx && ctx.state !== 'running' && ctx.state !== 'closed');
}

function hasActiveRemoteAudio() {
  for (const peer of peers.values()) {
    if (peer.audioTrack || peer.screenAudioTrack || peer.relayGain || peer.relayScreenGain) {
      return true;
    }
  }
  return false;
}

function syncAudioUnlockBanner() {
  if (!state.room) {
    els.audioUnlockBanner.classList.add('hidden');
    return;
  }
  const ctxBlocked = isAudioCtxBlocked(media.audioCtx) && hasActiveRemoteAudio();
  const streamBlocked = Boolean(
    media.masterRoutingMode === 'stream' &&
      media.masterOutputEl &&
      media.masterOutputEl.paused &&
      hasActiveRemoteAudio()
  );
  let elemBlocked = false;
  for (const peer of peers.values()) {
    if (peer.audioEl && peer.audioEl.srcObject && peer.audioEl.paused) {
      elemBlocked = true;
      break;
    }
    if (peer.screenAudioEl && peer.screenAudioEl.srcObject && peer.screenAudioEl.paused) {
      elemBlocked = true;
      break;
    }
  }
  els.audioUnlockBanner.classList.toggle('hidden', !(ctxBlocked || streamBlocked || elemBlocked));
}

function getEffectiveMasterFactor() {
  if (media.deafened) return 0;
  return clampMasterVolume(media.masterVolume, 100) / 100;
}

function syncMasterBusParams() {
  if (!media.audioCtx || !media.masterGainNode) return;
  const masterFactor = getEffectiveMasterFactor();
  try {
    media.masterGainNode.gain.setTargetAtTime(masterFactor, media.audioCtx.currentTime, 0.015);
  } catch {
    media.masterGainNode.gain.value = masterFactor;
  }
}

async function syncMasterOutputRouting() {
  const ctx = media.audioCtx;
  if (!ctx || !media.masterGainNode || !media.masterCompressorNode) return;

  const effectiveSinkId =
    media.selectedSpeakerId && media.selectedSpeakerId !== 'default' ? media.selectedSpeakerId : '';
  const canCtxSink = typeof ctx.setSinkId === 'function';
  const needsStreamSink = Boolean(
    effectiveSinkId && !canCtxSink && supportsSinkId() && typeof ctx.createMediaStreamDestination === 'function'
  );
  const routeSig = `${media.voiceCompressor ? 1 : 0}:${effectiveSinkId}:${needsStreamSink ? 'stream' : 'direct'}`;
  // Не рвём граф Web Audio без реального изменения маршрута/компрессора/выхода (иначе будут щелчки в речи!)
  if (media.lastMasterRouteSig === routeSig) {
    if (needsStreamSink && media.masterOutputEl && media.masterOutputEl.paused) {
      media.masterOutputEl.play().catch(() => {
        if (hasActiveRemoteAudio()) els.audioUnlockBanner.classList.remove('hidden');
      });
    }
    return;
  }

  const routeSeq = ++media.masterRouteSeq;
  media.lastMasterRouteSig = routeSig;

  try { media.masterGainNode.disconnect(); } catch {}
  try { media.masterCompressorNode.disconnect(); } catch {}

  const outputNode = media.voiceCompressor ? media.masterCompressorNode : media.masterGainNode;
  if (media.voiceCompressor) {
    media.masterGainNode.connect(media.masterCompressorNode);
  }

  if (needsStreamSink) {
    if (!media.masterOutputDest) {
      media.masterOutputDest = ctx.createMediaStreamDestination();
    }
    if (!media.masterOutputEl) {
      const outEl = document.createElement('audio');
      outEl.autoplay = true;
      outEl.playsInline = true;
      outEl.muted = false;
      outEl.volume = 1;
      outEl.srcObject = media.masterOutputDest.stream;
      document.body.appendChild(outEl);
      media.masterOutputEl = outEl;
    }
    media.masterOutputEl.muted = false;
    outputNode.connect(media.masterOutputDest);
    media.masterRoutingMode = 'stream';
    await applySpeakerSinkToElement(media.masterOutputEl);
    if (routeSeq !== media.masterRouteSeq || media.audioCtx !== ctx) return;
    // Если выбранный динамик отвалился и applySpeakerSinkToElement сбросил на default — возвращаемся в прямой режим без задержки
    if (!media.selectedSpeakerId) {
      media.lastMasterRouteSig = '';
      await syncMasterOutputRouting();
      return;
    }
    media.masterOutputEl.play().catch(() => {
      if (hasActiveRemoteAudio()) els.audioUnlockBanner.classList.remove('hidden');
    });
  } else {
    outputNode.connect(ctx.destination);
    media.masterRoutingMode = 'direct';
    if (media.masterOutputEl) {
      media.masterOutputEl.muted = true;
      media.masterOutputEl.pause();
    }
    if (canCtxSink) {
      const targetSink = effectiveSinkId;
      if (media.audioCtxSinkId !== targetSink) {
        try {
          await ctx.setSinkId(targetSink);
          if (routeSeq !== media.masterRouteSeq || media.audioCtx !== ctx) return;
          media.audioCtxSinkId = targetSink;
        } catch {
          if (routeSeq !== media.masterRouteSeq || media.audioCtx !== ctx) return;
          if (targetSink) {
            media.selectedSpeakerId = '';
            media.audioCtxSinkId = '';
            saveMediaPrefs();
            media.lastMasterRouteSig = `${media.voiceCompressor ? 1 : 0}::direct`;
            try { await ctx.setSinkId(''); } catch {}
          }
        }
      }
    }
  }
}

function ensureAudioContext() {
  // iOS Safari 16.4+: режим play-and-record предотвращает глушение комнаты физическим тумблером Silent
  if (typeof navigator !== 'undefined' && 'audioSession' in navigator && navigator.audioSession) {
    try {
      if (navigator.audioSession.type !== 'play-and-record') {
        navigator.audioSession.type = 'play-and-record';
      }
    } catch {}
  }

  if (!media.audioCtx) {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (Ctx) {
      try {
        media.audioCtx = new Ctx({ sampleRate: 48000, latencyHint: 'interactive' });
      } catch {
        media.audioCtx = new Ctx();
      }
    }
  }
  const ctx = media.audioCtx;
  if (ctx && !media.masterGainNode) {
    media.masterGainNode = ctx.createGain();
    // Выставляем начальную громкость ДО подключения к выходу (исключаем щелчок при 0% или deafened)
    media.masterGainNode.gain.value = getEffectiveMasterFactor();
    const comp = ctx.createDynamicsCompressor();
    // Защитный мастер-лимитер: прозрачен на обычной речи, держит пики при 8–12 говорящих и 200% громкости
    comp.threshold.value = -2;
    comp.knee.value = 6;
    comp.ratio.value = 14;
    comp.attack.value = 0.001;
    comp.release.value = 0.12;
    media.masterCompressorNode = comp;
    ctx.onstatechange = () => {
      if (media.audioCtx !== ctx) return;
      syncAudioUnlockBanner();
    };
    syncMasterOutputRouting();
  }
  if (isAudioCtxBlocked(ctx)) {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

function getMasterAudioInputNode() {
  const ctx = ensureAudioContext();
  if (!ctx) return null;
  return media.masterGainNode || ctx.destination;
}

function applyPeerVoiceVolume(peer) {
  if (!peer) return;
  const allowed = isRemoteAudioAllowed(peer.id);
  const clampedVol = clampPeerVolume(peer.volume, 1);
  const targetGain = allowed ? clampedVol : 0;

  if (peer.webAudioActive && peer.voiceGain && media.audioCtx) {
    // Web Audio API управляет усилением (0–300%) — <audio> всегда muted, чтобы звук НЕ двоился!
    if (peer.audioEl && !peer.audioEl.muted) {
      peer.audioEl.muted = true;
    }
    try {
      peer.voiceGain.gain.setTargetAtTime(targetGain, media.audioCtx.currentTime, 0.015);
    } catch {
      peer.voiceGain.gain.value = targetGain;
    }
  } else if (peer.audioEl) {
    const masterFactor = getEffectiveMasterFactor();
    peer.audioEl.muted = !allowed || clampedVol === 0 || masterFactor === 0;
    peer.audioEl.volume = Math.max(0, Math.min(1, clampedVol * masterFactor));
  }

  if (peer.relayGain && media.audioCtx) {
    try {
      peer.relayGain.gain.setTargetAtTime(targetGain, media.audioCtx.currentTime, 0.015);
    } catch {
      peer.relayGain.gain.value = targetGain;
    }
  }
}

function applyPeerScreenAudioVolume(peer) {
  if (!peer) return;
  const allowed = isRemoteScreenAudioAllowed(peer.id);
  const rawScreenVol = Number(peer.screenVolume);
  const clampedVol = Number.isFinite(rawScreenVol) ? Math.max(0, Math.min(2, rawScreenVol)) : 0.8;
  const targetGain = allowed ? clampedVol : 0;

  if (peer.screenWebAudioActive && peer.screenAudioGain && media.audioCtx) {
    if (peer.screenAudioEl && !peer.screenAudioEl.muted) {
      peer.screenAudioEl.muted = true;
    }
    try {
      peer.screenAudioGain.gain.setTargetAtTime(targetGain, media.audioCtx.currentTime, 0.015);
    } catch {
      peer.screenAudioGain.gain.value = targetGain;
    }
  } else if (peer.screenAudioEl) {
    const masterFactor = getEffectiveMasterFactor();
    peer.screenAudioEl.volume = Math.max(0, Math.min(1, clampedVol * masterFactor));
    peer.screenAudioEl.muted = !allowed || clampedVol === 0 || masterFactor === 0;
  }

  if (peer.relayScreenGain && media.audioCtx) {
    try {
      peer.relayScreenGain.gain.setTargetAtTime(targetGain, media.audioCtx.currentTime, 0.015);
    } catch {
      peer.relayScreenGain.gain.value = targetGain;
    }
  }
}

function disconnectPeerVoicePipeline(peer) {
  if (!peer) return;
  if (peer.audioTrack) {
    peer.audioTrack.onunmute = null;
  }
  if (peer.voiceSource) {
    try { peer.voiceSource.disconnect(); } catch {}
    peer.voiceSource = null;
  }
  if (peer.voiceGain) {
    try { peer.voiceGain.disconnect(); } catch {}
    peer.voiceGain = null;
  }
  if (peer.voiceCompressor) {
    try { peer.voiceCompressor.disconnect(); } catch {}
    peer.voiceCompressor = null;
  }
  if (peer.analyser) {
    if (!peer.analyser.ownedByPipeline && peer.analyser.source) {
      try { peer.analyser.source.disconnect(); } catch {}
    }
    if (peer.analyser.analyser) {
      try { peer.analyser.analyser.disconnect(); } catch {}
    }
    peer.analyser = null;
  }
  peer.webAudioActive = false;
  peer.compressorWiredState = null;
}

function disconnectPeerScreenAudioPipeline(peer) {
  if (!peer) return;
  if (peer.screenAudioTrack) {
    peer.screenAudioTrack.onunmute = null;
  }
  if (peer.screenAudioSource) {
    try { peer.screenAudioSource.disconnect(); } catch {}
    peer.screenAudioSource = null;
  }
  if (peer.screenAudioGain) {
    try { peer.screenAudioGain.disconnect(); } catch {}
    peer.screenAudioGain = null;
  }
  peer.screenWebAudioActive = false;
}

function rewirePeerVoiceCompressor(peer) {
  if (!peer || !peer.webAudioActive || !peer.voiceGain || !peer.voiceCompressor) return;
  const wantComp = Boolean(media.voiceCompressor);
  if (peer.compressorWiredState === wantComp) return;
  const masterIn = getMasterAudioInputNode();
  if (!masterIn) return;
  try { peer.voiceGain.disconnect(); } catch {}
  try { peer.voiceCompressor.disconnect(); } catch {}
  if (wantComp) {
    peer.voiceGain.connect(peer.voiceCompressor);
    peer.voiceCompressor.connect(masterIn);
  } else {
    peer.voiceGain.connect(masterIn);
  }
  peer.compressorWiredState = wantComp;
}

function attachPeerVoicePipeline(peer, track) {
  if (!peer || !track) return;
  disconnectPeerVoicePipeline(peer);

  const stream = new MediaStream([track]);
  peer.audioTrack = track;
  peer.audioEl.srcObject = stream;
  // В Chromium и WebKit удалённый WebRTC-поток должен быть привязан к muted <audio>, чтобы Web Audio стабильно получал декодированные кадры
  peer.audioEl.muted = true;
  peer.audioEl.play().catch(() => {
    els.audioUnlockBanner.classList.remove('hidden');
  });

  track.onunmute = () => {
    if (peer.audioTrack !== track) return;
    if (peer.audioEl && peer.audioEl.srcObject && peer.audioEl.paused) {
      peer.audioEl.play().catch(() => {
        els.audioUnlockBanner.classList.remove('hidden');
      });
    }
    if (media.audioCtx && isAudioCtxBlocked(media.audioCtx)) {
      media.audioCtx.resume().catch(() => {});
    }
    applyPeerVoiceVolume(peer);
    syncAudioUnlockBanner();
  };

  const ctx = ensureAudioContext();
  const masterIn = getMasterAudioInputNode();
  if (ctx && masterIn) {
    try {
      const source = ctx.createMediaStreamSource(stream);
      const gain = ctx.createGain();
      // Устанавливаем целевую громкость ДО подключения графа (исключаем короткий всплеск для заглушённых 0% игроков)
      const initialGain = isRemoteAudioAllowed(peer.id) ? clampPeerVolume(peer.volume, 1) : 0;
      gain.gain.value = initialGain;

      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -10;
      comp.knee.value = 12;
      comp.ratio.value = 4;
      comp.attack.value = 0.003;
      comp.release.value = 0.12;

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.55;

      source.connect(analyser);
      source.connect(gain);
      if (media.voiceCompressor) {
        gain.connect(comp);
        comp.connect(masterIn);
      } else {
        gain.connect(masterIn);
      }

      peer.voiceSource = source;
      peer.voiceGain = gain;
      peer.voiceCompressor = comp;
      peer.analyser = { source, analyser, bins: new Uint8Array(analyser.frequencyBinCount), ownedByPipeline: true };
      peer.webAudioActive = true;
      peer.compressorWiredState = Boolean(media.voiceCompressor);
      applyPeerVoiceVolume(peer);

      if (isAudioCtxBlocked(ctx)) {
        els.audioUnlockBanner.classList.remove('hidden');
      }
      return;
    } catch {
      disconnectPeerVoicePipeline(peer);
      peer.audioTrack = track;
    }
  }

  // Fallback если Web Audio недоступен
  peer.webAudioActive = false;
  applyPeerVoiceVolume(peer);
  applySpeakerSinkToElement(peer.audioEl);
  peer.audioEl.play().catch(() => {
    els.audioUnlockBanner.classList.remove('hidden');
  });
  peer.analyser = setupAnalyserForTrack(track);
}

function attachPeerScreenAudioPipeline(peer, track) {
  if (!peer || !track) return;
  disconnectPeerScreenAudioPipeline(peer);

  const stream = new MediaStream([track]);
  peer.screenAudioTrack = track;
  peer.screenAudioEl.srcObject = stream;
  peer.screenAudioEl.muted = true;
  peer.screenAudioEl.play().catch(() => {
    els.audioUnlockBanner.classList.remove('hidden');
  });

  track.onunmute = () => {
    if (peer.screenAudioTrack !== track) return;
    if (peer.screenAudioEl && peer.screenAudioEl.srcObject && peer.screenAudioEl.paused) {
      peer.screenAudioEl.play().catch(() => {
        els.audioUnlockBanner.classList.remove('hidden');
      });
    }
    applyPeerScreenAudioVolume(peer);
    syncAudioUnlockBanner();
  };

  const ctx = ensureAudioContext();
  const masterIn = getMasterAudioInputNode();
  if (ctx && masterIn) {
    try {
      const source = ctx.createMediaStreamSource(stream);
      const gain = ctx.createGain();
      const rawScreenVol = Number(peer.screenVolume);
      const clampedVol = Number.isFinite(rawScreenVol) ? Math.max(0, Math.min(2, rawScreenVol)) : 0.8;
      gain.gain.value = isRemoteScreenAudioAllowed(peer.id) ? clampedVol : 0;
      source.connect(gain);
      gain.connect(masterIn);
      peer.screenAudioSource = source;
      peer.screenAudioGain = gain;
      peer.screenWebAudioActive = true;
      applyPeerScreenAudioVolume(peer);
      if (isAudioCtxBlocked(ctx)) {
        els.audioUnlockBanner.classList.remove('hidden');
      }
      return;
    } catch {
      disconnectPeerScreenAudioPipeline(peer);
      peer.screenAudioTrack = track;
    }
  }

  peer.screenWebAudioActive = false;
  applyPeerScreenAudioVolume(peer);
  applySpeakerSinkToElement(peer.screenAudioEl);
  peer.screenAudioEl.play().catch(() => {
    els.audioUnlockBanner.classList.remove('hidden');
  });
}

async function applySpeakerSettingsToAll() {
  const masterFactor = getEffectiveMasterFactor();
  const clampedLinear = Math.max(0, Math.min(1, masterFactor));
  syncMasterBusParams();
  const tasks = [syncMasterOutputRouting()];

  for (const peer of peers.values()) {
    rewirePeerVoiceCompressor(peer);
    applyPeerVoiceVolume(peer);
    if (!peer.webAudioActive && peer.audioEl) {
      tasks.push(applySpeakerSinkToElement(peer.audioEl));
    }
    applyPeerScreenAudioVolume(peer);
    if (!peer.screenWebAudioActive && peer.screenAudioEl) {
      tasks.push(applySpeakerSinkToElement(peer.screenAudioEl));
    }
  }
  if (media.loopbackAudioEl) {
    media.loopbackAudioEl.volume = clampedLinear;
    media.loopbackAudioEl.muted = media.deafened || clampedLinear === 0;
    tasks.push(applySpeakerSinkToElement(media.loopbackAudioEl));
  }
  if (botAudioEl) {
    botAudioEl.volume = clampedLinear;
    botAudioEl.muted = media.deafened || !state.botVoiceEnabled || clampedLinear === 0;
    tasks.push(applySpeakerSinkToElement(botAudioEl));
  }
  await Promise.all(tasks);
}

async function unlockAllRemoteAudio() {
  const ctx = ensureAudioContext();
  let anyBlocked = false;
  const tasks = [];

  if (ctx && isAudioCtxBlocked(ctx)) {
    tasks.push(
      ctx.resume().catch(() => {
        anyBlocked = true;
      })
    );
  }
  if (media.masterOutputEl && media.masterRoutingMode === 'stream' && media.masterOutputEl.paused) {
    tasks.push(
      media.masterOutputEl.play().catch(() => {
        anyBlocked = true;
      })
    );
  }
  for (const peer of peers.values()) {
    if (peer.audioEl && peer.audioEl.srcObject) {
      applyPeerVoiceVolume(peer);
      if (peer.audioEl.paused) {
        tasks.push(
          peer.audioEl.play().catch(() => {
            anyBlocked = true;
          })
        );
      }
    }
    if (peer.screenAudioEl && peer.screenAudioEl.srcObject) {
      applyPeerScreenAudioVolume(peer);
      if (peer.screenAudioEl.paused) {
        tasks.push(
          peer.screenAudioEl.play().catch(() => {
            anyBlocked = true;
          })
        );
      }
    }
  }

  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
  if (ctx && isAudioCtxBlocked(ctx)) {
    anyBlocked = true;
  }
  if (media.masterOutputEl && media.masterRoutingMode === 'stream' && media.masterOutputEl.paused) {
    anyBlocked = true;
  }
  if (anyBlocked && hasActiveRemoteAudio()) {
    els.audioUnlockBanner.classList.remove('hidden');
  } else if (!anyBlocked) {
    els.audioUnlockBanner.classList.add('hidden');
  }
}

function disconnectLocalAnalyser() {
  if (!media.localAnalyser) return;
  if (media.localAnalyser.source) {
    try { media.localAnalyser.source.disconnect(); } catch {}
  }
  if (media.localAnalyser.analyser) {
    try { media.localAnalyser.analyser.disconnect(); } catch {}
  }
  media.localAnalyser = null;
}

function setupAnalyserForTrack(track) {
  const ctx = ensureAudioContext();
  if (!ctx || !track) return null;
  try {
    const stream = new MediaStream([track]);
    const source = ctx.createMediaStreamSource(stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.55;
    source.connect(analyser);
    return { source, analyser, bins: new Uint8Array(analyser.frequencyBinCount) };
  } catch {
    return null;
  }
}

function computeLevel(analyserObj) {
  if (!analyserObj) return 0;
  analyserObj.analyser.getByteFrequencyData(analyserObj.bins);
  let sum = 0;
  const len = analyserObj.bins.length;
  for (let i = 0; i < len; i++) sum += analyserObj.bins[i];
  return sum / (len * 255);
}

function startVadLoop() {
  if (media.vadTimer) return;
  media.vadTimer = setInterval(() => {
    if (!state.room || document.hidden) return;

    let localLevel = 0;
    const meterTrack =
      (media.loopbackActive && media.loopbackTrack && media.loopbackTrack.readyState === 'live'
        ? media.loopbackTrack
        : null) || media.audioTrack;
    if (meterTrack && meterTrack.readyState === 'live' && media.localAnalyser) {
      if (media.micOn || media.loopbackActive) {
        localLevel = computeLevel(media.localAnalyser);
      }
    }
    if (!els.devicePopover.classList.contains('hidden')) {
      const meterPct = Math.min(100, Math.round(localLevel * 320));
      els.micMeterFill.style.width = `${meterPct}%`;
      if (els.micLevelStatus) {
        if (!media.micOn && !media.loopbackActive) {
          els.micLevelStatus.textContent = 'Выкл';
          els.micLevelStatus.classList.remove('is-boosted');
        } else if (meterPct < 6) {
          els.micLevelStatus.textContent = 'Тихо';
          els.micLevelStatus.classList.remove('is-boosted');
        } else if (meterPct > 82) {
          els.micLevelStatus.textContent = 'Громко';
          els.micLevelStatus.classList.add('is-boosted');
        } else {
          els.micLevelStatus.textContent = 'Отлично ✓';
          els.micLevelStatus.classList.remove('is-boosted');
        }
      }
    }

    const myCard = cardsById.get(state.playerId);
    if (myCard) {
      myCard.root.classList.toggle('is-speaking', !media.forcedMuted && media.micOn && localLevel > 0.055);
    }

    const nowMs = Date.now();
    const policy = getCurrentMediaPolicy();
    for (const peer of peers.values()) {
      const card = cardsById.get(peer.id);
      if (!card) continue;
      const remotePlayer = state.room.players.find((p) => p.id === peer.id);
      const forcedMuted = Boolean(policy && policy.forcedMutedIds.includes(peer.id));
      const micActive = Boolean(remotePlayer && remotePlayer.connected && remotePlayer.micOn && !forcedMuted);
      const p2pLevel = peer.analyser && micActive ? computeLevel(peer.analyser) : 0;
      const relaySpeaking = micActive && peer.relaySpeakingUntil > nowMs;
      card.root.classList.toggle('is-speaking', (micActive && p2pLevel > 0.05) || relaySpeaking);
    }
  }, 100);
}

function stopVadLoop() {
  if (media.vadTimer) {
    clearInterval(media.vadTimer);
    media.vadTimer = null;
  }
  els.micMeterFill.style.width = '0%';
}

function populateDeviceSelect(selectEl, list, selectedId, emptyLabel, fallbackPrefix) {
  selectEl.innerHTML = '';
  if (list.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = emptyLabel;
    selectEl.appendChild(opt);
    return '';
  }

  let hasMissingLabels = false;
  list.forEach((d, idx) => {
    if (!d.label) hasMissingLabels = true;
    const opt = document.createElement('option');
    opt.value = d.deviceId;
    opt.textContent = d.label || `${fallbackPrefix} ${idx + 1}`;
    selectEl.appendChild(opt);
  });

  if (selectedId && list.some((d) => d.deviceId === selectedId)) {
    selectEl.value = selectedId;
    return selectedId;
  }
  const firstId = list[0].deviceId;
  selectEl.value = firstId;
  return firstId;
}

async function refreshDeviceLists() {
  if (!navigator.mediaDevices || !navigator.mediaDevices.enumerateDevices) return;
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const mics = devices.filter((d) => d.kind === 'audioinput');
    const speakers = devices.filter((d) => d.kind === 'audiooutput');
    const cams = devices.filter((d) => d.kind === 'videoinput');

    media.selectedMicId = populateDeviceSelect(
      els.micDeviceSelect,
      mics,
      media.selectedMicId,
      'Микрофон не найден',
      'Микрофон'
    );
    media.selectedCamId = populateDeviceSelect(
      els.camDeviceSelect,
      cams,
      media.selectedCamId,
      'Камера не найдена',
      'Камера'
    );

    const prevSpeakerId = media.selectedSpeakerId;
    if (supportsSinkId()) {
      media.selectedSpeakerId = populateDeviceSelect(
        els.speakerDeviceSelect,
        speakers,
        media.selectedSpeakerId,
        'Динамики по умолчанию',
        'Динамики / Наушники'
      );
      els.speakerDeviceSelect.disabled = false;
      els.speakerSupportHint.classList.add('hidden');
      els.speakerSupportHint.textContent = '';
    } else {
      els.speakerDeviceSelect.innerHTML = '<option value="">Системный вывод по умолчанию</option>';
      els.speakerDeviceSelect.disabled = true;
      els.speakerSupportHint.textContent =
        'Выбор конкретного устройства вывода поддерживается в Chrome, Edge и Opera; в этом браузере используется системное устройство.';
      els.speakerSupportHint.classList.remove('hidden');
    }

    const anyHiddenLabel = devices.some(
      (d) => (d.kind === 'audioinput' || d.kind === 'videoinput') && !d.label
    );
    els.devicePermHint.classList.toggle('hidden', !anyHiddenLabel);
    saveMediaPrefs();
    if (prevSpeakerId !== media.selectedSpeakerId && media.audioCtx) {
      applySpeakerSettingsToAll();
    }
  } catch {
    // ignore enumeration error
  }
}

function getOutgoingVideoTrack() {
  if (media.screenOn && media.screenTrack && media.screenTrack.readyState === 'live') {
    return media.screenTrack;
  }
  if (media.camOn && media.videoTrack && media.videoTrack.readyState === 'live') {
    return media.videoTrack;
  }
  return null;
}

function getOutgoingVideoStream() {
  if (media.screenOn && media.localScreenStream) {
    return media.localScreenStream;
  }
  if (media.camOn && media.localVideoStream) {
    return media.localVideoStream;
  }
  return null;
}

async function syncMediaStateToServer() {
  if (!state.code || !state.playerId || !state.token) return;
  try {
    await api(`/api/rooms/${encodeURIComponent(state.code)}/media`, {
      method: 'POST',
      body: JSON.stringify({
        playerId: state.playerId,
        token: state.token,
        micOn: media.micOn,
        camOn: Boolean(media.camOn || media.screenOn),
        screenOn: Boolean(media.screenOn),
        screenAudioOn: Boolean(media.screenOn && media.screenAudioOn),
      }),
    });
  } catch {
    // ignore transient network error
  }
}

function updateDockControls() {
  const effectiveMicOn = media.micOn && !media.forcedMuted;
  const effectiveCamOn = media.camOn && !media.forcedCamHidden;
  const effectiveScreenOn = media.screenOn && !media.forcedCamHidden;
  const effectiveVideoStream = !media.forcedCamHidden ? getOutgoingVideoStream() : null;

  els.micToggleBtn.disabled = media.forcedMuted;
  els.micToggleBtn.classList.toggle('is-active', effectiveMicOn);
  els.micToggleBtn.classList.toggle('is-off', !effectiveMicOn);
  els.micToggleBtn.querySelector('.dock-icon').textContent = effectiveMicOn ? '🎙️' : '🔇';
  els.micToggleBtn.querySelector('.dock-label').textContent = media.forcedMuted
    ? 'Заглушён'
    : effectiveMicOn
      ? 'Микрофон'
      : 'Выкл. мик';

  els.camToggleBtn.disabled = media.forcedCamHidden;
  els.camToggleBtn.classList.toggle('is-active', effectiveCamOn && !effectiveScreenOn);
  els.camToggleBtn.classList.toggle('is-off', !effectiveCamOn);
  els.camToggleBtn.querySelector('.dock-icon').textContent = effectiveCamOn ? '📹' : '📷';
  els.camToggleBtn.querySelector('.dock-label').textContent = media.forcedCamHidden
    ? 'Скрыта'
    : effectiveCamOn
      ? 'Камера вкл'
      : 'Камера';

  if (els.screenToggleBtn) {
    els.screenToggleBtn.disabled = media.forcedCamHidden;
    els.screenToggleBtn.classList.toggle('is-screen-active', effectiveScreenOn);
    els.screenToggleBtn.querySelector('.dock-icon').textContent = effectiveScreenOn ? '🖥️' : '🖥️';
    els.screenToggleBtn.querySelector('.dock-label').textContent = effectiveScreenOn ? 'Стоп экран' : 'Экран';
  }

  els.deafenToggleBtn.classList.toggle('is-off', media.deafened);
  els.deafenToggleBtn.querySelector('.dock-icon').textContent = media.deafened ? '🔕' : '🎧';
  els.deafenToggleBtn.querySelector('.dock-label').textContent = media.deafened ? 'Без звука' : 'Звук';

  const me = state.room?.players.find((p) => p.id === state.playerId);
  const ready = Boolean(me?.ready);
  const gameActive = Boolean(state.room?.game?.active && state.room.game.phase !== 'GAME_OVER');
  els.readyToggleBtn.classList.toggle('hidden', gameActive);
  els.readyToggleBtn.classList.toggle('is-ready', ready);
  els.readyToggleBtn.querySelector('.dock-label').textContent = ready ? 'Готов ✓' : 'Готов';

  const connectedPeers = Array.from(peers.values()).filter((p) => p.rtcState === 'connected').length;
  if (peers.size === 0) {
    els.dockSubStatus.textContent = gameActive ? 'Режим игры с ведущим' : 'Ожидание друзей за столом';
  } else {
    els.dockSubStatus.textContent = `Связь P2P: ${connectedPeers}/${peers.size}`;
  }

  const myCard = cardsById.get(state.playerId);
  if (myCard) {
    myCard.root.classList.toggle('is-screen-sharing', effectiveScreenOn);
    if (myCard.screenPill) {
      myCard.screenPill.classList.toggle('hidden', !effectiveScreenOn);
      myCard.screenPill.textContent = effectiveScreenOn && media.screenAudioOn ? '🖥️🔊 Экран' : '🖥️ Экран';
    }
    if (effectiveVideoStream) {
      if (myCard.videoEl.srcObject !== effectiveVideoStream) {
        myCard.videoEl.srcObject = effectiveVideoStream;
      }
      if (myCard.videoEl.paused) {
        myCard.videoEl.play().catch(() => {});
      }
      myCard.videoEl.classList.toggle('is-mirrored', !effectiveScreenOn && media.mirrorSelf);
      myCard.root.classList.add('has-video');
    } else {
      if (myCard.videoEl.srcObject) {
        myCard.videoEl.srcObject = null;
      }
      myCard.root.classList.remove('has-video');
    }
    setCardMicBadgeState(myCard, effectiveMicOn);
    myCard.camBadge.textContent = effectiveScreenOn ? '🖥️' : effectiveCamOn ? '📹' : '📷✕';
    myCard.camBadge.classList.toggle('is-muted', !effectiveCamOn && !effectiveScreenOn);
  }

  syncCameraPreviewUI();
}

function syncCameraPreviewUI() {
  els.camPreviewVideo.classList.toggle('is-mirrored', media.mirrorSelf);
  if (media.camOn && media.localVideoStream) {
    if (els.camPreviewVideo.srcObject !== media.localVideoStream) {
      els.camPreviewVideo.srcObject = media.localVideoStream;
      els.camPreviewVideo.play().catch(() => {});
    }
    els.camPreviewPlaceholder.classList.add('hidden');
    els.previewCamBtn.textContent = '📹 Камера включена в комнате';
    els.previewCamBtn.disabled = true;
  } else if (media.previewStream) {
    if (els.camPreviewVideo.srcObject !== media.previewStream) {
      els.camPreviewVideo.srcObject = media.previewStream;
      els.camPreviewVideo.play().catch(() => {});
    }
    els.camPreviewPlaceholder.classList.add('hidden');
    els.previewCamBtn.textContent = '✕ Остановить предпросмотр';
    els.previewCamBtn.disabled = false;
  } else {
    els.camPreviewVideo.srcObject = null;
    els.camPreviewPlaceholder.classList.remove('hidden');
    els.previewCamBtn.textContent = '👁️ Проверить камеру';
    els.previewCamBtn.disabled = false;
  }
}

function isMobileDevice() {
  return /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent || '');
}

function getActiveVideoPeersCount() {
  if (!state.room) return Math.max(1, peers.size);
  let activeRemoteVideo = 0;
  for (const p of state.room.players) {
    if (p.id === state.playerId || p.isBot || !p.connected) continue;
    if (p.camOn || p.screenOn) activeRemoteVideo += 1;
  }
  // Учитываем и общее число живых пиров (чтобы не перегружать исходящий канал),
  // но если камеры включены не у всех — сохраняем максимальное качество!
  const effectivePeers = Math.max(1, activeRemoteVideo, Math.ceil(peers.size * 0.75));
  return effectivePeers;
}

function getDynamicVideoProfile() {
  const peerCount = getActiveVideoPeersCount();
  const mobile = isMobileDevice();

  // Демонстрация экрана (1080p / 2K 1440p / 4K 2160p): приоритет чёткости + защита телефонов при толпе
  if (media.screenOn) {
    const sq = String(media.screenQuality || '1440');
    const sfps = Number(media.screenFps) || 30;
    if (peerCount >= 8) {
      return { maxBitrate: 1_100_000, maxFramerate: Math.min(sfps, 20), scaleResolutionDownBy: 1.5, isScreen: true };
    }
    if (peerCount >= 5) {
      return { maxBitrate: 1_800_000, maxFramerate: Math.min(sfps, 24), scaleResolutionDownBy: 1.25, isScreen: true };
    }
    if (peerCount >= 3) {
      return {
        maxBitrate: sq === '2160' ? 3_400_000 : sq === '1440' ? 2_800_000 : 2_000_000,
        maxFramerate: Math.min(sfps, 30),
        scaleResolutionDownBy: 1.0,
        isScreen: true,
      };
    }
    return {
      maxBitrate: sq === '2160' ? 6_000_000 : sq === '1440' ? 4_200_000 : 2_800_000,
      maxFramerate: sfps,
      scaleResolutionDownBy: 1.0,
      isScreen: true,
    };
  }

  // Веб-камера (адаптивно: кристальное Full HD при малом числе камер, плавно без лагов на телефонах при 6–12 игроках)
  const isFhd = String(media.videoQuality) === '1080';
  const isHd = isFhd || String(media.videoQuality) === '720';
  const reqFps = Number(media.videoFps) || 24;

  if (peerCount >= 8) {
    return { maxBitrate: mobile ? 200_000 : 340_000, maxFramerate: mobile ? 15 : 18, scaleResolutionDownBy: mobile ? 2.0 : 1.75, isScreen: false };
  }
  if (peerCount >= 5) {
    return { maxBitrate: mobile ? 420_000 : 720_000, maxFramerate: 20, scaleResolutionDownBy: 1.5, isScreen: false };
  }
  if (peerCount >= 3) {
    return {
      maxBitrate: isFhd ? (mobile ? 850_000 : 1_500_000) : mobile ? 620_000 : 950_000,
      maxFramerate: Math.min(reqFps, 24),
      scaleResolutionDownBy: mobile ? 1.25 : 1.0,
      isScreen: false,
    };
  }
  return {
    maxBitrate: isFhd
      ? mobile
        ? 1_600_000
        : 2_800_000
      : isHd
        ? mobile
          ? 1_150_000
          : 1_800_000
        : mobile
          ? 850_000
          : 1_250_000,
    maxFramerate: reqFps,
    scaleResolutionDownBy: 1.0,
    isScreen: false,
  };
}

function preferHardwareVideoCodecs(tx) {
  if (!tx || typeof tx.setCodecPreferences !== 'function') return;
  if (typeof RTCRtpSender === 'undefined' || typeof RTCRtpSender.getCapabilities !== 'function') return;
  try {
    const caps = RTCRtpSender.getCapabilities('video');
    if (!caps || !Array.isArray(caps.codecs) || caps.codecs.length === 0) return;
    const h264 = [];
    const vp8 = [];
    const rest = [];
    for (const c of caps.codecs) {
      const mime = String(c.mimeType || '').toLowerCase();
      if (mime === 'video/h264') h264.push(c);
      else if (mime === 'video/vp8') vp8.push(c);
      else rest.push(c);
    }
    const ordered = [...h264, ...vp8, ...rest];
    if (ordered.length > 0) {
      tx.setCodecPreferences(ordered);
    }
  } catch {
    // ignore unsupported codec preference
  }
}

async function applyVideoSenderParams(peer, { force = false } = {}) {
  if (!peer || !peer.pc || peer.pc.connectionState === 'closed') return;
  const tx = getPeerVideoTransceiver(peer.pc);
  if (!tx || !tx.sender || typeof tx.sender.getParameters !== 'function') return;
  const profile = getDynamicVideoProfile();
  const deg = profile.isScreen
    ? 'maintain-resolution'
    : String(media.videoQuality) === '1080'
      ? 'balanced'
      : 'maintain-framerate';
  const sig = `${profile.maxBitrate}:${profile.maxFramerate}:${profile.scaleResolutionDownBy}:${deg}`;
  if (!force && peer.lastVideoProfileSig === sig) return;
  try {
    const params = tx.sender.getParameters() || {};
    if (!Array.isArray(params.encodings) || params.encodings.length === 0) {
      params.encodings = [{}];
    }
    params.degradationPreference = deg;
    params.encodings[0].maxBitrate = profile.maxBitrate;
    params.encodings[0].maxFramerate = profile.maxFramerate;
    params.encodings[0].scaleResolutionDownBy = profile.scaleResolutionDownBy;
    await tx.sender.setParameters(params);
    peer.lastVideoProfileSig = sig;
  } catch {
    // ignore browser-specific parameter rejections
  }
}

async function applyAudioBitrateLimit(tx, maxBitrate) {
  if (!tx || !tx.sender || typeof tx.sender.getParameters !== 'function') return;
  try {
    const params = tx.sender.getParameters() || {};
    if (!Array.isArray(params.encodings) || params.encodings.length === 0) {
      params.encodings = [{}];
    }
    if (params.encodings[0].maxBitrate === maxBitrate) return;
    params.encodings[0].maxBitrate = maxBitrate;
    await tx.sender.setParameters(params);
  } catch {
    // ignore
  }
}

async function applyAudioSenderParams(peer) {
  if (!peer || !peer.pc || peer.pc.connectionState === 'closed') return;
  const audioTxs = getPeerAudioTransceivers(peer.pc);
  const tasks = [];
  if (audioTxs[0] && audioTxs[0].sender?.track) {
    tasks.push(applyAudioBitrateLimit(audioTxs[0], 64_000));
  }
  if (audioTxs[1] && audioTxs[1].sender?.track) {
    tasks.push(applyAudioBitrateLimit(audioTxs[1], 128_000));
  }
  if (tasks.length > 0) {
    await Promise.all(tasks);
  }
}

async function applyAllVideoSenderParams({ force = false } = {}) {
  if (window.VirtualBgEngine && typeof window.VirtualBgEngine.setMaxWidth === 'function') {
    window.VirtualBgEngine.setMaxWidth(getActiveVideoPeersCount() >= 6 ? 640 : 1280);
  }
  const tasks = [];
  for (const peer of peers.values()) {
    tasks.push(applyVideoSenderParams(peer, { force }));
  }
  await Promise.all(tasks);
}

function getPeerAudioTransceivers(pc) {
  return pc
    .getTransceivers()
    .filter((t) => !t.stopped && (t.receiver?.track?.kind === 'audio' || t.sender?.track?.kind === 'audio'));
}

function getPeerVideoTransceiver(pc) {
  return (
    pc
      .getTransceivers()
      .find((t) => !t.stopped && (t.receiver?.track?.kind === 'video' || t.sender?.track?.kind === 'video')) || null
  );
}

function peerTransceiverNeedsNegotiation(tx) {
  if (!tx) return false;
  return tx.currentDirection !== 'sendrecv' && tx.currentDirection !== 'sendonly';
}

async function applyTrackToPeer(peer, kind, track) {
  if (!peer || !peer.pc || peer.pc.connectionState === 'closed') return;
  let tx = null;
  if (kind === 'audio') {
    const audioTxs = getPeerAudioTransceivers(peer.pc);
    tx = audioTxs[0] || null;
  } else {
    tx = getPeerVideoTransceiver(peer.pc);
  }
  if (tx) {
    if (tx.direction !== 'sendrecv') {
      tx.direction = 'sendrecv';
    }
    if (kind === 'video') {
      preferHardwareVideoCodecs(tx);
    }
    try {
      await tx.sender.replaceTrack(track);
      if (kind === 'video' && track) {
        await applyVideoSenderParams(peer, { force: true });
      } else if (kind === 'audio' && track) {
        await applyAudioBitrateLimit(tx, 64_000);
      }
    } catch {
      // ignore if peer closed mid-transition
    }
  }
}

async function applyScreenAudioToPeer(peer, track) {
  if (!peer || !peer.pc || peer.pc.connectionState === 'closed') return;
  const audioTxs = getPeerAudioTransceivers(peer.pc);
  const tx = audioTxs[1] || null;
  if (!tx) return;
  if (tx.direction !== 'sendrecv') {
    tx.direction = 'sendrecv';
  }
  try {
    await tx.sender.replaceTrack(track || null);
    if (track) {
      await applyAudioBitrateLimit(tx, 128_000);
    }
  } catch {
    // ignore
  }
}

async function applyScreenAudioToAllPeers(track) {
  const tasks = [];
  for (const peer of peers.values()) {
    tasks.push(applyScreenAudioToPeer(peer, track));
  }
  await Promise.all(tasks);
}

async function applyTrackToAllPeers(kind, track) {
  const tasks = [];
  for (const peer of peers.values()) {
    tasks.push(applyTrackToPeer(peer, kind, track));
  }
  await Promise.all(tasks);
}

async function syncLocalTracksToPeer(peer) {
  if (media.audioTrack && media.audioTrack.readyState === 'live') {
    await applyTrackToPeer(peer, 'audio', media.audioTrack);
  }
  const outVideo = getOutgoingVideoTrack();
  if (outVideo) {
    await applyTrackToPeer(peer, 'video', outVideo);
  }
  if (media.screenOn && media.screenAudioTrack && media.screenAudioTrack.readyState === 'live') {
    await applyScreenAudioToPeer(peer, media.screenAudioTrack);
  }
}

function buildAudioConstraints(deviceId = '') {
  const audioConstraints = {
    echoCancellation: media.echoCancellation,
    noiseSuppression: media.noiseSuppression,
    autoGainControl: media.autoGainControl,
    sampleRate: { ideal: 48000 },
    sampleSize: { ideal: 16 },
    channelCount: { ideal: 1 },
  };
  if (deviceId) {
    audioConstraints.deviceId = { ideal: deviceId };
  }
  return audioConstraints;
}

// Тюнинг Opus в SDP для чистого «дискордного» голоса 48 кГц с FEC (защита от заиканий при 8+ игроках)
function enhanceOpusSdp(sdp) {
  if (!sdp || typeof sdp !== 'string') return sdp;
  const eol = sdp.includes('\r\n') ? '\r\n' : '\n';
  const sections = sdp.split(/(?=^m=)/m);
  let audioIdx = 0;

  for (let s = 0; s < sections.length; s++) {
    if (!sections[s].startsWith('m=audio ')) continue;
    const isScreenAudio = audioIdx >= 1;
    audioIdx += 1;
    if (/^m=audio 0\b/.test(sections[s])) continue;

    const rtpmapMatch = sections[s].match(/^a=rtpmap:(\d+)\s+opus\/48000/im);
    if (!rtpmapMatch) continue;
    const pt = rtpmapMatch[1];

    const desiredParams = isScreenAudio
      ? {
          minptime: '10',
          useinbandfec: '1',
          usedtx: '0',
          maxplaybackrate: '48000',
          'sprop-maxcapturerate': '48000',
          stereo: '1',
          'sprop-stereo': '1',
          maxaveragebitrate: '128000',
        }
      : {
          minptime: '10',
          useinbandfec: '1',
          usedtx: '0',
          maxplaybackrate: '48000',
          'sprop-maxcapturerate': '48000',
          stereo: '0',
          'sprop-stereo': '0',
          maxaveragebitrate: '64000',
        };

    const fmtpRe = new RegExp(`^a=fmtp:${pt}\\s+([^\\r\\n]+)`, 'm');
    if (fmtpRe.test(sections[s])) {
      sections[s] = sections[s].replace(fmtpRe, (_full, existing) => {
        const map = new Map();
        for (const pair of existing.split(';')) {
          const trimmed = pair.trim();
          if (!trimmed) continue;
          const eq = trimmed.indexOf('=');
          if (eq === -1) map.set(trimmed.toLowerCase(), null);
          else map.set(trimmed.slice(0, eq).trim().toLowerCase(), trimmed.slice(eq + 1).trim());
        }
        for (const [k, v] of Object.entries(desiredParams)) {
          map.set(k, v);
        }
        const merged = Array.from(map.entries())
          .map(([k, v]) => (v === null ? k : `${k}=${v}`))
          .join(';');
        return `a=fmtp:${pt} ${merged}`;
      });
    } else {
      const merged = Object.entries(desiredParams)
        .map(([k, v]) => `${k}=${v}`)
        .join(';');
      sections[s] = sections[s].replace(
        new RegExp(`(^a=rtpmap:${pt}[^\\r\\n]+)`, 'm'),
        `$1${eol}a=fmtp:${pt} ${merged}`
      );
    }
  }
  return sections.join('');
}

function buildVideoConstraints(deviceId = '') {
  const q = QUALITY_MAP[media.videoQuality] || QUALITY_MAP['720'];
  const fps = Number(media.videoFps) || 24;
  const portraitMobile = isMobileDevice() && window.innerHeight > window.innerWidth;
  const videoConstraints = {
    width: { ideal: portraitMobile ? q.height : q.width, max: 1920 },
    height: { ideal: portraitMobile ? q.width : q.height, max: 1920 },
    frameRate: { ideal: fps, max: 30 },
  };
  if (deviceId) {
    videoConstraints.deviceId = { ideal: deviceId };
  } else {
    videoConstraints.facingMode = 'user';
  }
  return videoConstraints;
}

async function acquireMicTrack(deviceId = '') {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Браузер не поддерживает доступ к микрофону.');
  }
  let stream = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      audio: buildAudioConstraints(deviceId),
      video: false,
    });
  } catch (err) {
    if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
      throw err;
    }
    // Fallback 1: сохраняем пользовательские EC/NS/AGC, ослабляя sampleRate/deviceId (Bluetooth/Firefox/Android)
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: media.echoCancellation,
          noiseSuppression: media.noiseSuppression,
          autoGainControl: media.autoGainControl,
        },
        video: false,
      });
      if (deviceId) {
        media.selectedMicId = '';
        saveMediaPrefs();
      }
    } catch (err2) {
      if (err2 && (err2.name === 'NotAllowedError' || err2.name === 'PermissionDeniedError')) {
        throw err2;
      }
      // Fallback 2: базовый запрос аудио без доп. ограничений
      media.selectedMicId = '';
      saveMediaPrefs();
      stream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    }
  }
  const tracks = stream.getAudioTracks();
  const track = tracks[0];
  for (let i = 1; i < tracks.length; i++) {
    try { tracks[i].stop(); } catch {}
  }
  if (!track) throw new Error('Не удалось получить аудиодорожку.');
  try {
    if ('contentHint' in track) track.contentHint = 'speech';
  } catch {}
  return track;
}

async function acquireCamTrack(deviceId = '') {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    throw new Error('Браузер не поддерживает камеру.');
  }
  let stream = null;
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: buildVideoConstraints(deviceId),
      audio: false,
    });
  } catch (err) {
    if (err && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
      throw err;
    }
    media.selectedCamId = '';
    saveMediaPrefs();
    stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
  }
  const track = stream.getVideoTracks()[0];
  if (!track) throw new Error('Не удалось получить видео с камеры.');
  return track;
}

async function enableMic({ silentIfDenied = false, forceNewTrack = false } = {}) {
  if (!isSecureForMedia()) {
    els.httpsWarningBanner.classList.remove('hidden');
    if (!silentIfDenied) showToast('Для микрофона нужен HTTPS или localhost.');
    return false;
  }

  ensureAudioContext();

  if (media.forcedMuted) {
    return false;
  }

  if (media.audioTrack && media.audioTrack.readyState === 'live' && !forceNewTrack) {
    media.audioTrack.enabled = true;
    media.micOn = true;
    if (media.loopbackTrack) {
      // Переходим с отдельного loopback-трека на основной трек, чтобы не держать два захвата микрофона
      try { media.loopbackTrack.stop(); } catch {}
      media.loopbackTrack = null;
      disconnectLocalAnalyser();
      media.localAnalyser = setupAnalyserForTrack(media.audioTrack);
      if (media.loopbackActive && media.loopbackAudioEl) {
        media.loopbackAudioEl.srcObject = new MediaStream([media.audioTrack]);
        media.loopbackAudioEl.play().catch(() => {});
      }
    }
    updateDockControls();
    await syncMediaStateToServer();
    syncRelaySenders();
    return true;
  }

  const opSeq = ++media.micOpSeq;
  try {
    const newTrack = await acquireMicTrack(media.selectedMicId);
    if (opSeq !== media.micOpSeq || !state.code || media.forcedMuted) {
      try { newTrack.stop(); } catch {}
      return false;
    }
    if (media.audioTrack) {
      media.audioTrack.onended = null;
      try { media.audioTrack.stop(); } catch {}
    }
    if (media.loopbackTrack) {
      try { media.loopbackTrack.stop(); } catch {}
      media.loopbackTrack = null;
    }
    disconnectLocalAnalyser();

    media.audioTrack = newTrack;
    media.audioTrack.enabled = true;
    media.micOn = true;
    newTrack.onended = () => {
      if (media.audioTrack !== newTrack) return;
      media.audioTrack = null;
      disconnectLocalAnalyser();
      if (media.loopbackActive) stopMicLoopback();
      if (media.micOn) {
        media.micOn = false;
        applyTrackToAllPeers('audio', null);
        updateDockControls();
        syncMediaStateToServer();
        syncRelaySenders();
        showToast('Микрофон отключился — выберите устройство или нажмите 🎙️');
      }
    };
    media.localAnalyser = setupAnalyserForTrack(newTrack);

    await applyTrackToAllPeers('audio', newTrack);
    for (const peer of peers.values()) {
      const audioTx = getPeerAudioTransceivers(peer.pc)[0] || null;
      if (
        audioTx &&
        peerTransceiverNeedsNegotiation(audioTx) &&
        !peer.sentAudioOnce &&
        peer.pc.signalingState === 'stable'
      ) {
        peer.sentAudioOnce = true;
        negotiatePeer(peer.id);
      }
    }
    if (media.loopbackActive && media.loopbackAudioEl) {
      media.loopbackAudioEl.srcObject = new MediaStream([newTrack]);
      media.loopbackAudioEl.play().catch(() => {});
    }
    await refreshDeviceLists();
    updateDockControls();
    await syncMediaStateToServer();
    syncRelaySenders();
    return true;
  } catch (err) {
    media.micOn = false;
    updateDockControls();
    if (!silentIfDenied) {
      showToast(`Микрофон недоступен: ${err.message || 'нет разрешения'}`);
    } else {
      showToast('Микрофон не подключён — вы можете слушать или включить его кнопкой 🎙️');
    }
    return false;
  }
}

async function toggleMic() {
  ensureAudioContext();
  if (media.forcedMuted) {
    showToast('Микрофон недоступен (ночная фаза или выбывание).');
    return;
  }
  if (media.micOn) {
    // Останавливаем локальный loopback, чтобы не держать включённый трек в эфире при выключении микрофона
    if (media.loopbackActive) {
      await stopMicLoopback();
    }
    if (media.audioTrack) {
      media.audioTrack.enabled = false;
    }
    media.micOn = false;
    updateDockControls();
    await syncMediaStateToServer();
    syncRelaySenders();
  } else {
    await enableMic({ silentIfDenied: false });
  }
}

function resolveBgImageUrl(mode) {
  if (mode === 'custom') return media.customBgDataUrl || '';
  return BG_PRESET_URLS[mode] || '';
}

async function buildActiveVideoTrack(rawTrack) {
  const mode = media.bgMode || 'none';
  if (mode === 'none' || !window.VirtualBgEngine || !window.VirtualBgEngine.isSupported()) {
    if (window.VirtualBgEngine) window.VirtualBgEngine.stop();
    setBgStatusText('');
    return rawTrack;
  }
  const imageUrl = resolveBgImageUrl(mode);
  if (typeof window.VirtualBgEngine.setMaxWidth === 'function') {
    window.VirtualBgEngine.setMaxWidth(getActiveVideoPeersCount() >= 6 ? 640 : 1280);
  }
  try {
    const res = await window.VirtualBgEngine.start({
      rawTrack,
      mode,
      imageUrl,
      fps: Number(media.videoFps) || 24,
      onStatus: setBgStatusText,
    });
    if (res && res.cancelled) return null;
    return res.processedTrack || rawTrack;
  } catch (err) {
    setBgStatusText('');
    showToast(`Фон камеры недоступен: ${err.message || 'включена обычная камера'}`);
    media.bgMode = 'none';
    saveMediaPrefs();
    syncBgPickerUI();
    return rawTrack;
  }
}

async function applyVirtualBgSelection(nextMode) {
  if (nextMode === 'custom' && !media.customBgDataUrl) {
    if (els.customBgInput) els.customBgInput.click();
    return;
  }
  const reqSeq = ++media.bgSelectionSeq;
  media.bgMode = nextMode || 'none';
  saveMediaPrefs();
  syncBgPickerUI();

  const imageUrl = resolveBgImageUrl(media.bgMode);

  // 1. Если камера уже включена в комнате — меняем фон на лету без обрыва WebRTC!
  if (media.camOn && media.rawVideoTrack && media.rawVideoTrack.readyState === 'live') {
    const rawTrackRef = media.rawVideoTrack;
    if (
      media.bgMode !== 'none' &&
      window.VirtualBgEngine &&
      window.VirtualBgEngine.isActive()
    ) {
      try {
        await window.VirtualBgEngine.setEffect({
          mode: media.bgMode,
          imageUrl,
          onStatus: setBgStatusText,
        });
        if (reqSeq !== media.bgSelectionSeq || !media.camOn || media.rawVideoTrack !== rawTrackRef) return;
        setBgStatusText('');
        showToast('Фон камеры обновлён');
        return;
      } catch {
        // перезапустим конвейер ниже
      }
    }

    const outTrack = await buildActiveVideoTrack(rawTrackRef);
    if (reqSeq !== media.bgSelectionSeq || !outTrack || !media.camOn || media.rawVideoTrack !== rawTrackRef) {
      if (outTrack && outTrack !== rawTrackRef) {
        try { outTrack.stop(); } catch {}
      }
      return;
    }
    if (media.videoTrack && media.videoTrack !== media.rawVideoTrack && media.videoTrack !== outTrack) {
      try { media.videoTrack.stop(); } catch {}
    }
    media.videoTrack = outTrack;
    media.localVideoStream = new MediaStream([outTrack]);
    await applyTrackToAllPeers('video', getOutgoingVideoTrack() || outTrack);
    await applyAllVideoSenderParams();
    updateDockControls();
    syncRelaySenders();
    showToast(media.bgMode === 'none' ? 'Виртуальный фон отключён' : 'Фон камеры применён');
    return;
  }

  // 2. Если открыт предпросмотр камеры — сразу показываем фон там
  if (media.previewRawTrack && media.previewRawTrack.readyState === 'live') {
    const previewRawRef = media.previewRawTrack;
    if (
      media.bgMode !== 'none' &&
      window.VirtualBgEngine &&
      window.VirtualBgEngine.isActive()
    ) {
      try {
        await window.VirtualBgEngine.setEffect({
          mode: media.bgMode,
          imageUrl,
          onStatus: setBgStatusText,
        });
        if (reqSeq !== media.bgSelectionSeq || media.previewRawTrack !== previewRawRef) return;
        setBgStatusText('');
        return;
      } catch {}
    }

    const outTrack = await buildActiveVideoTrack(previewRawRef);
    if (reqSeq !== media.bgSelectionSeq || !outTrack || media.previewRawTrack !== previewRawRef) {
      if (outTrack && outTrack !== previewRawRef) {
        try { outTrack.stop(); } catch {}
      }
      return;
    }
    if (media.previewTrack && media.previewTrack !== media.previewRawTrack && media.previewTrack !== outTrack) {
      try { media.previewTrack.stop(); } catch {}
    }
    media.previewTrack = outTrack;
    media.previewStream = new MediaStream([outTrack]);
    syncCameraPreviewUI();
    return;
  }

  // 3. Камера и предпросмотр выключены — подсказываем, что фон сохранён
  showToast(
    media.bgMode === 'none'
      ? 'Фон отключён — будет обычная камера'
      : 'Фон выбран! Нажмите «Проверить камеру» или включите камеру'
  );
}

function loadCustomBackgroundFile(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const img = new Image();
    img.onload = () => {
      const maxW = 1024;
      const scale = Math.min(1, maxW / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
      const w = Math.max(160, Math.round(img.naturalWidth * scale));
      const h = Math.max(120, Math.round(img.naturalHeight * scale));
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, w, h);
      const dataUrl = c.toDataURL('image/jpeg', 0.82);
      media.customBgDataUrl = dataUrl;
      saveCustomBgDataUrl(dataUrl);
      applyVirtualBgSelection('custom');
    };
    img.onerror = () => showToast('Не удалось прочитать картинку.');
    img.src = String(reader.result || '');
  };
  reader.readAsDataURL(file);
}

function stopCameraPreview() {
  media.previewOpSeq += 1;
  if (!media.camOn && window.VirtualBgEngine) {
    window.VirtualBgEngine.stop();
  }
  if (media.previewTrack && media.previewTrack !== media.previewRawTrack) {
    try { media.previewTrack.stop(); } catch {}
  }
  if (media.previewRawTrack) {
    try { media.previewRawTrack.stop(); } catch {}
    media.previewRawTrack = null;
  }
  media.previewTrack = null;
  media.previewStream = null;
  setBgStatusText('');
  syncCameraPreviewUI();
}

async function startCameraPreview() {
  if (!isSecureForMedia()) {
    showToast('Для камеры нужен HTTPS или localhost.');
    return;
  }
  stopCameraPreview();
  const opSeq = ++media.previewOpSeq;
  try {
    const rawTrack = await acquireCamTrack(media.selectedCamId);
    if (opSeq !== media.previewOpSeq || media.camOn) {
      try { rawTrack.stop(); } catch {}
      return;
    }
    media.previewRawTrack = rawTrack;
    const bgSeqBefore = media.bgSelectionSeq;
    const outTrack = await buildActiveVideoTrack(rawTrack);
    if (opSeq !== media.previewOpSeq || media.camOn || media.previewRawTrack !== rawTrack) {
      if (outTrack && outTrack !== rawTrack) {
        try { outTrack.stop(); } catch {}
      }
      if (media.previewRawTrack === rawTrack) {
        media.previewRawTrack = null;
      }
      try { rawTrack.stop(); } catch {}
      return;
    }
    if (!outTrack) {
      // Отменено переключением фона (applyVirtualBgSelection уже перехватил previewRawTrack) — не убиваем трек камеры
      if (bgSeqBefore !== media.bgSelectionSeq || rawTrack.readyState === 'live') {
        return;
      }
      media.previewRawTrack = null;
      return;
    }
    media.previewTrack = outTrack;
    media.previewStream = new MediaStream([outTrack]);
    await refreshDeviceLists();
    syncCameraPreviewUI();
  } catch (err) {
    showToast(`Камера недоступна: ${err.message || 'нет разрешения'}`);
  }
}

async function enableCamera({ forceNewTrack = false } = {}) {
  if (!isSecureForMedia()) {
    els.httpsWarningBanner.classList.remove('hidden');
    showToast('Для камеры нужен HTTPS или localhost.');
    return false;
  }
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showToast('Браузер не поддерживает камеру.');
    return false;
  }

  stopCameraPreview();

  if (media.forcedCamHidden) {
    return false;
  }

  if (media.videoTrack && media.videoTrack.readyState === 'live' && !forceNewTrack) {
    media.camOn = true;
    updateDockControls();
    await syncMediaStateToServer();
    syncRelaySenders();
    return true;
  }

  const opSeq = ++media.camOpSeq;
  try {
    const rawTrack = await acquireCamTrack(media.selectedCamId);
    if (opSeq !== media.camOpSeq || media.forcedCamHidden || media.eliminatedCamShutdownDone) {
      try { rawTrack.stop(); } catch {}
      return false;
    }

    if (window.VirtualBgEngine) {
      window.VirtualBgEngine.stop();
    }
    if (media.videoTrack && media.videoTrack !== media.rawVideoTrack) {
      try { media.videoTrack.stop(); } catch {}
    }
    if (media.rawVideoTrack) {
      media.rawVideoTrack.onended = null;
      try { media.rawVideoTrack.stop(); } catch {}
    }

    media.rawVideoTrack = rawTrack;
    rawTrack.onended = () => {
      if (media.rawVideoTrack === rawTrack) {
        disableCamera();
      }
    };
    const bgSeqBefore = media.bgSelectionSeq;
    let outTrack = await buildActiveVideoTrack(rawTrack);
    if (
      opSeq !== media.camOpSeq ||
      !state.code ||
      media.forcedCamHidden ||
      media.eliminatedCamShutdownDone ||
      media.rawVideoTrack !== rawTrack
    ) {
      if (window.VirtualBgEngine) window.VirtualBgEngine.stop();
      if (outTrack && outTrack !== rawTrack) {
        try { outTrack.stop(); } catch {}
      }
      if (media.rawVideoTrack === rawTrack) {
        media.rawVideoTrack = null;
      }
      rawTrack.onended = null;
      try { rawTrack.stop(); } catch {}
      return false;
    }
    if (!outTrack) {
      if (bgSeqBefore !== media.bgSelectionSeq) {
        // Управление перехвачено applyVirtualBgSelection — не перезаписываем выбранный фон сырым треком
        return false;
      }
      outTrack = rawTrack;
    }
    media.videoTrack = outTrack;
    media.localVideoStream = new MediaStream([outTrack]);
    media.camOn = true;

    try {
      if ('contentHint' in outTrack) outTrack.contentHint = 'motion';
    } catch {}

    const activeOutTrack = getOutgoingVideoTrack() || outTrack;
    await applyTrackToAllPeers('video', activeOutTrack);
    await applyAllVideoSenderParams();
    for (const peer of peers.values()) {
      const videoTx = getPeerVideoTransceiver(peer.pc);
      if (
        videoTx &&
        peerTransceiverNeedsNegotiation(videoTx) &&
        !peer.sentVideoOnce &&
        peer.pc.signalingState === 'stable'
      ) {
        peer.sentVideoOnce = true;
        negotiatePeer(peer.id);
      }
    }
    await refreshDeviceLists();
    updateDockControls();
    await syncMediaStateToServer();
    syncRelaySenders();
    return true;
  } catch (err) {
    media.camOn = false;
    updateDockControls();
    showToast(`Камера недоступна: ${err.message || 'нет разрешения'}`);
    return false;
  }
}

async function disableCamera({ preserveWanted = false } = {}) {
  media.camOpSeq += 1;
  if (!preserveWanted) {
    media.userWantedCam = false;
  }
  if (window.VirtualBgEngine) {
    window.VirtualBgEngine.stop();
  }
  if (media.videoTrack && media.videoTrack !== media.rawVideoTrack) {
    media.videoTrack.onended = null;
    try { media.videoTrack.stop(); } catch {}
  }
  if (media.rawVideoTrack) {
    media.rawVideoTrack.onended = null;
    try { media.rawVideoTrack.stop(); } catch {}
    media.rawVideoTrack = null;
  }
  media.videoTrack = null;
  media.localVideoStream = null;
  media.camOn = false;
  setBgStatusText('');
  await applyTrackToAllPeers('video', getOutgoingVideoTrack());
  updateDockControls();
  await syncMediaStateToServer();
  syncRelaySenders();
}

async function startScreenShare() {
  if (!isSecureForMedia()) {
    els.httpsWarningBanner.classList.remove('hidden');
    showToast('Для демонстрации экрана нужен HTTPS или localhost.');
    return false;
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
    showToast('Этот браузер не поддерживает демонстрацию экрана.');
    return false;
  }
  if (media.forcedCamHidden) {
    showToast('Ведущий скрыл видео (ночная фаза или выбывание).');
    return false;
  }

  const sq = SCREEN_QUALITY_MAP[media.screenQuality] || SCREEN_QUALITY_MAP['1440'];
  const sfps = Number(media.screenFps) || 30;
  const opSeq = ++media.screenOpSeq;
  try {
    let stream = null;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: sq.width, max: sq.width },
          height: { ideal: sq.height, max: sq.height },
          frameRate: { ideal: sfps, max: sfps },
        },
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        },
      });
    } catch (audioConstraintErr) {
      if (audioConstraintErr && (audioConstraintErr.name === 'NotAllowedError' || audioConstraintErr.name === 'AbortError')) {
        throw audioConstraintErr;
      }
      stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: sq.width, max: sq.width },
          height: { ideal: sq.height, max: sq.height },
          frameRate: { ideal: sfps, max: sfps },
        },
        audio: false,
      });
    }
    if (opSeq !== media.screenOpSeq || !state.code || media.forcedCamHidden || media.eliminatedCamShutdownDone) {
      stream.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
      return false;
    }
    const track = stream.getVideoTracks()[0];
    if (!track) {
      stream.getTracks().forEach((t) => {
        try { t.stop(); } catch {}
      });
      return false;
    }
    const audioTracks = stream.getAudioTracks();
    const screenAudioTrack = audioTracks[0] || null;
    for (let i = 1; i < audioTracks.length; i++) {
      try { audioTracks[i].stop(); } catch {}
    }

    if (media.screenTrack) {
      media.screenTrack.onended = null;
      try { media.screenTrack.stop(); } catch {}
    }
    if (media.screenAudioTrack) {
      media.screenAudioTrack.onended = null;
      try { media.screenAudioTrack.stop(); } catch {}
    }

    try {
      if ('contentHint' in track) track.contentHint = sfps >= 45 ? 'motion' : 'detail';
    } catch {}
    if (screenAudioTrack) {
      try {
        if ('contentHint' in screenAudioTrack) screenAudioTrack.contentHint = 'music';
      } catch {}
    }

    media.screenTrack = track;
    media.screenAudioTrack = screenAudioTrack;
    media.screenAudioOn = Boolean(screenAudioTrack);
    media.localScreenStream = new MediaStream([track]);
    media.screenOn = true;

    track.onended = () => {
      if (media.screenTrack === track) {
        stopScreenShare();
      }
    };
    if (screenAudioTrack) {
      screenAudioTrack.onended = () => {
        if (media.screenAudioTrack === screenAudioTrack) {
          media.screenAudioTrack = null;
          media.screenAudioOn = false;
          applyScreenAudioToAllPeers(null);
          stopRelayScreenAudioSender();
          updateDockControls();
          syncMediaStateToServer();
        }
      };
    }

    await applyTrackToAllPeers('video', track);
    await applyScreenAudioToAllPeers(screenAudioTrack);
    await applyAllVideoSenderParams({ force: true });
    for (const peer of peers.values()) {
      const videoTx = getPeerVideoTransceiver(peer.pc);
      const screenAudioTx = getPeerAudioTransceivers(peer.pc)[1] || null;
      const needVideoNeg = Boolean(videoTx && peerTransceiverNeedsNegotiation(videoTx) && !peer.sentVideoOnce);
      const needAudioNeg = Boolean(
        screenAudioTrack && screenAudioTx && peerTransceiverNeedsNegotiation(screenAudioTx) && !peer.sentScreenAudioOnce
      );
      if ((needVideoNeg || needAudioNeg) && peer.pc.signalingState === 'stable') {
        if (needVideoNeg) peer.sentVideoOnce = true;
        if (needAudioNeg) peer.sentScreenAudioOnce = true;
        negotiatePeer(peer.id);
      }
    }
    updateDockControls();
    await syncMediaStateToServer();
    syncRelaySenders();
    showToast(
      screenAudioTrack
        ? `🖥️ Экран запущен со звуком (${sq.label}, ${sfps} FPS)`
        : `🖥️ Демонстрация экрана запущена (${sq.label}, ${sfps} FPS)`
    );
    return true;
  } catch (err) {
    if (err && (err.name === 'NotAllowedError' || err.name === 'AbortError')) {
      return false;
    }
    showToast(`Не удалось запустить экран: ${err?.message || 'отменено'}`);
    return false;
  }
}

async function stopScreenShare({ silent = false } = {}) {
  media.screenOpSeq += 1;
  if (!media.screenOn && !media.screenTrack && !media.screenAudioTrack) return;
  if (media.screenTrack) {
    media.screenTrack.onended = null;
    try { media.screenTrack.stop(); } catch {}
    media.screenTrack = null;
  }
  if (media.screenAudioTrack) {
    media.screenAudioTrack.onended = null;
    try { media.screenAudioTrack.stop(); } catch {}
    media.screenAudioTrack = null;
  }
  media.localScreenStream = null;
  media.screenOn = false;
  media.screenAudioOn = false;
  stopRelayScreenAudioSender();

  const fallbackTrack = getOutgoingVideoTrack();
  await applyTrackToAllPeers('video', fallbackTrack);
  await applyScreenAudioToAllPeers(null);
  await applyAllVideoSenderParams({ force: true });
  updateDockControls();
  await syncMediaStateToServer();
  syncRelaySenders();
  if (!silent) {
    showToast('Демонстрация экрана остановлена');
  }
}

async function toggleScreenShare() {
  if (media.forcedCamHidden) {
    showToast('Ведущий скрыл видео (ночная фаза или выбывание).');
    return;
  }
  if (media.screenOn) {
    await stopScreenShare();
  } else {
    await startScreenShare();
  }
}

async function toggleCamera() {
  if (media.forcedCamHidden) {
    showToast('Ведущий скрыл камеры (ночная фаза или выбывание).');
    return;
  }
  if (media.screenOn) {
    await stopScreenShare({ silent: true });
    if (media.camOn) {
      showToast('Переключено с экрана на камеру');
      return;
    }
  }
  if (media.camOn) {
    media.userWantedCam = false;
    await disableCamera();
  } else {
    const ok = await enableCamera();
    if (ok) media.userWantedCam = true;
  }
}

function toggleDeafen() {
  media.deafened = !media.deafened;
  if (media.deafened && typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try { window.speechSynthesis.cancel(); } catch {}
  }
  applySpeakerSettingsToAll();
  updateDockControls();
  showToast(media.deafened ? 'Звук участников отключён' : 'Звук участников включён');
}

async function stopMicLoopback() {
  media.loopbackOpSeq += 1;
  media.loopbackActive = false;
  if (els.micLoopbackBtn) {
    els.micLoopbackBtn.textContent = '🎙️ Послушать себя';
  }
  if (media.loopbackAudioEl) {
    media.loopbackAudioEl.pause();
    media.loopbackAudioEl.srcObject = null;
    media.loopbackAudioEl.remove();
    media.loopbackAudioEl = null;
  }
  if (media.loopbackTrack) {
    try { media.loopbackTrack.stop(); } catch {}
    media.loopbackTrack = null;
    disconnectLocalAnalyser();
    if (media.audioTrack && media.audioTrack.readyState === 'live') {
      media.localAnalyser = setupAnalyserForTrack(media.audioTrack);
    }
  }
}

async function toggleMicLoopback() {
  if (media.loopbackActive) {
    await stopMicLoopback();
    return;
  }
  ensureAudioContext();
  const opSeq = ++media.loopbackOpSeq;

  let ownedTrack = null;
  let sourceTrack = null;
  const cleanupOwnedTrack = () => {
    if (!ownedTrack) return;
    const trackRef = ownedTrack;
    ownedTrack = null;
    try { trackRef.stop(); } catch {}
    if (media.loopbackTrack === trackRef) {
      media.loopbackTrack = null;
      disconnectLocalAnalyser();
      if (media.audioTrack && media.audioTrack.readyState === 'live') {
        media.localAnalyser = setupAnalyserForTrack(media.audioTrack);
      }
    }
  };

  if (media.micOn && media.audioTrack && media.audioTrack.readyState === 'live') {
    sourceTrack = media.audioTrack;
  } else {
    // Отдельный локальный трек для прослушивания, чтобы проверка микрофона при выключенном мике НИКОГДА не уходила в комнату!
    try {
      const testTrack = await acquireMicTrack(media.selectedMicId);
      if (opSeq !== media.loopbackOpSeq) {
        try { testTrack.stop(); } catch {}
        return;
      }
      if (media.micOn && media.audioTrack && media.audioTrack.readyState === 'live') {
        // Пользователь включил основной микрофон во время acquireMicTrack — не держим второй захват и не трогаем localAnalyser
        try { testTrack.stop(); } catch {}
        sourceTrack = media.audioTrack;
      } else {
        if (media.loopbackTrack) {
          try { media.loopbackTrack.stop(); } catch {}
        }
        ownedTrack = testTrack;
        media.loopbackTrack = testTrack;
        disconnectLocalAnalyser();
        media.localAnalyser = setupAnalyserForTrack(testTrack);
        sourceTrack = testTrack;
      }
      await refreshDeviceLists();
      if (opSeq !== media.loopbackOpSeq) {
        cleanupOwnedTrack();
        return;
      }
      if (ownedTrack && media.micOn && media.audioTrack && media.audioTrack.readyState === 'live') {
        cleanupOwnedTrack();
        sourceTrack = media.audioTrack;
      }
    } catch (err) {
      cleanupOwnedTrack();
      showToast(`Микрофон недоступен: ${err.message || 'нет разрешения'}`);
      return;
    }
  }

  if (!sourceTrack || sourceTrack.readyState !== 'live') {
    if (media.micOn && media.audioTrack && media.audioTrack.readyState === 'live') {
      cleanupOwnedTrack();
      sourceTrack = media.audioTrack;
    } else {
      cleanupOwnedTrack();
      return;
    }
  }

  const el = document.createElement('audio');
  el.autoplay = true;
  el.playsInline = true;
  const masterLin = Math.max(0, Math.min(1, getEffectiveMasterFactor()));
  el.volume = masterLin;
  el.muted = media.deafened || masterLin === 0;
  el.srcObject = new MediaStream([sourceTrack]);
  document.body.appendChild(el);
  await applySpeakerSinkToElement(el);
  if (opSeq !== media.loopbackOpSeq) {
    el.pause();
    el.srcObject = null;
    el.remove();
    cleanupOwnedTrack();
    return;
  }
  if (ownedTrack && media.micOn && media.audioTrack && media.audioTrack.readyState === 'live') {
    cleanupOwnedTrack();
    sourceTrack = media.audioTrack;
    el.srcObject = new MediaStream([sourceTrack]);
  }
  if (media.loopbackAudioEl) {
    media.loopbackAudioEl.pause();
    media.loopbackAudioEl.srcObject = null;
    media.loopbackAudioEl.remove();
  }
  el.play().catch(() => {});

  media.loopbackAudioEl = el;
  media.loopbackActive = true;
  els.micLoopbackBtn.textContent = '⏹️ Остановить проверку';
}

async function playSpeakerTestChime() {
  if (media.deafened) {
    showToast('Звук выключен кнопкой «Без звука» — включите 🎧 для проверки');
    return;
  }
  if (clampMasterVolume(media.masterVolume, 100) <= 0) {
    showToast('Общая громкость установлена на 0%');
    return;
  }
  const ctx = ensureAudioContext();
  if (!ctx) {
    showToast('Аудиоконтекст не поддерживается.');
    return;
  }
  if (isAudioCtxBlocked(ctx)) {
    try { await ctx.resume(); } catch {}
  }
  await syncMasterOutputRouting();
  if (media.masterOutputEl && media.masterRoutingMode === 'stream' && media.masterOutputEl.paused) {
    try { await media.masterOutputEl.play(); } catch {}
  }

  const dest = getMasterAudioInputNode() || ctx.destination;
  const now = ctx.currentTime + 0.015;
  const gain = ctx.createGain();
  const peak = dest === media.masterGainNode ? 0.16 : Math.min(0.24, 0.16 * getEffectiveMasterFactor());
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.001, peak), now + 0.04);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.55);

  const osc1 = ctx.createOscillator();
  osc1.type = 'sine';
  osc1.frequency.setValueAtTime(523.25, now); // C5
  osc1.frequency.setValueAtTime(659.25, now + 0.18); // E5

  osc1.connect(gain);
  gain.connect(dest);
  osc1.onended = () => {
    try { osc1.disconnect(); } catch {}
    try { gain.disconnect(); } catch {}
  };

  osc1.start(now);
  osc1.stop(now + 0.58);
  showToast('Воспроизвожу проверочный сигнал');
}

function stopLocalMedia() {
  stopMicLoopback();
  stopCameraPreview();
  if (window.VirtualBgEngine) {
    window.VirtualBgEngine.stop();
  }
  if (media.audioTrack) {
    media.audioTrack.onended = null;
    try { media.audioTrack.stop(); } catch {}
    media.audioTrack = null;
  }
  if (media.videoTrack && media.videoTrack !== media.rawVideoTrack) {
    media.videoTrack.onended = null;
    try { media.videoTrack.stop(); } catch {}
  }
  if (media.rawVideoTrack) {
    media.rawVideoTrack.onended = null;
    try { media.rawVideoTrack.stop(); } catch {}
    media.rawVideoTrack = null;
  }
  if (media.screenTrack) {
    media.screenTrack.onended = null;
    try { media.screenTrack.stop(); } catch {}
    media.screenTrack = null;
  }
  if (media.screenAudioTrack) {
    media.screenAudioTrack.onended = null;
    try { media.screenAudioTrack.stop(); } catch {}
    media.screenAudioTrack = null;
  }
  stopRelayScreenAudioSender();
  media.videoTrack = null;
  disconnectLocalAnalyser();
  media.localVideoStream = null;
  media.localScreenStream = null;
  media.micOn = false;
  media.camOn = false;
  media.screenOn = false;
  media.screenAudioOn = false;
  media.deafened = false;
  syncMasterBusParams();
  media.userWantedCam = false;
  media.eliminatedCamShutdownDone = false;
  media.forcedMuted = false;
  media.forcedCamHidden = false;
  media.prevSpeakerId = null;
  media.prevNightMode = false;
  media.lastHandledSoftMuteSeq = 0;
  media.micOpSeq += 1;
  media.camOpSeq += 1;
  media.screenOpSeq += 1;
  media.previewOpSeq += 1;
  media.bgSelectionSeq += 1;
}

// ---------- WebRTC + Automatic Server Relay Fallback ----------
const relay = {
  audioSource: null,
  audioProc: null,
  audioGain: null,
  audioTrackRef: null,
  mulawAccum: [],
  mulawAccumLen: 0,
  hangoverUntil: 0,
  screenAudioSource: null,
  screenAudioProc: null,
  screenAudioGain: null,
  screenAudioTrackRef: null,
  screenMulawAccum: [],
  screenMulawAccumLen: 0,
  videoTimer: null,
  videoEl: null,
  canvas: null,
  ctx: null,
  videoEncoding: false,
};

function encodeMuLawSample(sample) {
  const MULAW_MAX = 0x1fff;
  const MULAW_BIAS = 33;
  let pcm = Math.max(-32768, Math.min(32767, (sample * 32767) | 0));
  let sign = (pcm >> 8) & 0x80;
  if (sign !== 0) pcm = -pcm;
  if (pcm > MULAW_MAX) pcm = MULAW_MAX;
  pcm += MULAW_BIAS;
  let exponent = 7;
  for (let expMask = 0x4000; (pcm & expMask) === 0 && exponent > 0; exponent--, expMask >>= 1) {}
  const mantissa = (pcm >> (exponent + 3)) & 0x0f;
  return (~(sign | (exponent << 4) | mantissa)) & 0xff;
}

function decodeMuLawSample(uVal) {
  uVal = (~uVal) & 0xff;
  const sign = uVal & 0x80;
  const exponent = (uVal >> 4) & 0x07;
  const mantissa = uVal & 0x0f;
  let pcm = ((mantissa << 3) + 0x84) << exponent;
  pcm -= 0x84;
  return (sign !== 0 ? -pcm : pcm) / 32768;
}

function downsampleTo16k(input, inRate) {
  const outRate = 16000;
  if (inRate === outRate) return input;
  const ratio = inRate / outRate;
  const outLen = Math.max(1, Math.floor(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const pos = i * ratio;
    const idx = Math.floor(pos);
    const frac = pos - idx;
    const s0 = input[idx] || 0;
    const s1 = input[Math.min(idx + 1, input.length - 1)] || s0;
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

function stopRelayAudioSender() {
  if (relay.audioProc) {
    try { relay.audioProc.disconnect(); } catch {}
    relay.audioProc.onaudioprocess = null;
    relay.audioProc = null;
  }
  if (relay.audioSource) {
    try { relay.audioSource.disconnect(); } catch {}
    relay.audioSource = null;
  }
  if (relay.audioGain) {
    try { relay.audioGain.disconnect(); } catch {}
    relay.audioGain = null;
  }
  relay.audioTrackRef = null;
  relay.mulawAccum = [];
  relay.mulawAccumLen = 0;
}

function startRelayAudioSender() {
  if (!media.audioTrack || media.audioTrack.readyState !== 'live' || !media.micOn) {
    stopRelayAudioSender();
    return;
  }
  if (relay.audioProc && relay.audioTrackRef === media.audioTrack) return;
  stopRelayAudioSender();

  const ctx = ensureAudioContext();
  if (!ctx || typeof ctx.createScriptProcessor !== 'function') return;

  try {
    const src = ctx.createMediaStreamSource(new MediaStream([media.audioTrack]));
    const proc = ctx.createScriptProcessor(2048, 1, 1);
    const silent = ctx.createGain();
    silent.gain.value = 0;

    proc.onaudioprocess = (ev) => {
      if (
        state.relayDemandCount <= 0 ||
        !media.micOn ||
        media.forcedMuted ||
        !state.ws ||
        state.ws.readyState !== WebSocket.OPEN ||
        state.ws.bufferedAmount > 64 * 1024
      ) {
        return;
      }
      const input = ev.inputBuffer.getChannelData(0);
      let peak = 0;
      for (let i = 0; i < input.length; i++) {
        const a = Math.abs(input[i]);
        if (a > peak) peak = a;
      }
      const now = Date.now();
      if (peak > 0.008) {
        relay.hangoverUntil = now + 420;
      } else if (now > relay.hangoverUntil) {
        relay.mulawAccum = [];
        relay.mulawAccumLen = 0;
        return;
      }

      const down = downsampleTo16k(input, ctx.sampleRate);
      const uBytes = new Uint8Array(down.length);
      for (let i = 0; i < down.length; i++) {
        uBytes[i] = encodeMuLawSample(down[i]);
      }
      relay.mulawAccum.push(uBytes);
      relay.mulawAccumLen += uBytes.length;

      if (relay.mulawAccumLen >= 1024) {
        const packet = new Uint8Array(1 + relay.mulawAccumLen);
        packet[0] = 1; // kind=1 (audio mulaw)
        let off = 1;
        for (const chunk of relay.mulawAccum) {
          packet.set(chunk, off);
          off += chunk.length;
        }
        relay.mulawAccum = [];
        relay.mulawAccumLen = 0;
        try { state.ws.send(packet.buffer); } catch {}
      }
    };

    src.connect(proc);
    proc.connect(silent);
    silent.connect(ctx.destination);

    relay.audioSource = src;
    relay.audioProc = proc;
    relay.audioGain = silent;
    relay.audioTrackRef = media.audioTrack;
  } catch {
    stopRelayAudioSender();
  }
}

function stopRelayVideoSender() {
  if (relay.videoTimer) {
    clearTimeout(relay.videoTimer);
    relay.videoTimer = null;
  }
  if (relay.videoEl) {
    relay.videoEl.pause();
    relay.videoEl.srcObject = null;
  }
  if (relay.canvas) {
    relay.canvas.width = 1;
    relay.canvas.height = 1;
  }
  relay.videoEncoding = false;
}

function scheduleNextRelayVideoTick() {
  if (relay.videoTimer) {
    clearTimeout(relay.videoTimer);
    relay.videoTimer = null;
  }
  if (state.relayDemandCount <= 0 || media.forcedCamHidden || !getOutgoingVideoStream()) {
    stopRelayVideoSender();
    return;
  }
  const intervalMs = peers.size >= 8 ? 220 : peers.size >= 5 ? 165 : 115;
  relay.videoTimer = setTimeout(() => {
    relay.videoTimer = null;
    const curStream = getOutgoingVideoStream();
    if (
      state.relayDemandCount <= 0 ||
      media.forcedCamHidden ||
      !curStream
    ) {
      stopRelayVideoSender();
      return;
    }
    if (
      !state.ws ||
      state.ws.readyState !== WebSocket.OPEN ||
      state.ws.bufferedAmount > 96 * 1024 ||
      relay.videoEncoding ||
      !relay.videoEl ||
      relay.videoEl.readyState < 2 ||
      relay.videoEl.videoWidth === 0
    ) {
      scheduleNextRelayVideoTick();
      return;
    }

    const vw = relay.videoEl.videoWidth;
    const vh = relay.videoEl.videoHeight;
    const maxDim = media.screenOn ? (peers.size >= 5 ? 540 : 760) : peers.size >= 5 ? 260 : 360;
    const scale = Math.min(1, maxDim / Math.max(vw, vh));
    const tw = Math.max(80, Math.round(vw * scale));
    const th = Math.max(60, Math.round(vh * scale));
    if (relay.canvas.width !== tw || relay.canvas.height !== th) {
      relay.canvas.width = tw;
      relay.canvas.height = th;
    }

    relay.ctx.drawImage(relay.videoEl, 0, 0, tw, th);
    relay.videoEncoding = true;
    relay.canvas.toBlob(
      async (blob) => {
        try {
          if (!blob || !state.ws || state.ws.readyState !== WebSocket.OPEN) return;
          const ab = await blob.arrayBuffer();
          const packet = new Uint8Array(1 + ab.byteLength);
          packet[0] = 2; // kind=2 (video jpeg)
          packet.set(new Uint8Array(ab), 1);
          state.ws.send(packet.buffer);
        } catch {
          // ignore send errors
        } finally {
          relay.videoEncoding = false;
          if (state.relayDemandCount > 0 && !media.forcedCamHidden && getOutgoingVideoStream()) {
            scheduleNextRelayVideoTick();
          }
        }
      },
      'image/jpeg',
      media.screenOn ? 0.78 : peers.size >= 5 ? 0.58 : 0.72
    );
  }, intervalMs);
}

function startRelayVideoSender() {
  const outStream = getOutgoingVideoStream();
  if (!outStream) {
    stopRelayVideoSender();
    return;
  }
  if (!relay.videoEl) {
    relay.videoEl = document.createElement('video');
    relay.videoEl.muted = true;
    relay.videoEl.playsInline = true;
    relay.videoEl.autoplay = true;
  }
  if (relay.videoEl.srcObject !== outStream) {
    relay.videoEl.srcObject = outStream;
    relay.videoEl.play().catch(() => {});
  }
  if (!relay.canvas) {
    relay.canvas = document.createElement('canvas');
    relay.ctx = relay.canvas.getContext('2d', { alpha: false });
  }
  if (relay.videoTimer || relay.videoEncoding) return;
  scheduleNextRelayVideoTick();
}

function stopRelayScreenAudioSender() {
  if (relay.screenAudioProc) {
    try { relay.screenAudioProc.disconnect(); } catch {}
    relay.screenAudioProc.onaudioprocess = null;
    relay.screenAudioProc = null;
  }
  if (relay.screenAudioSource) {
    try { relay.screenAudioSource.disconnect(); } catch {}
    relay.screenAudioSource = null;
  }
  if (relay.screenAudioGain) {
    try { relay.screenAudioGain.disconnect(); } catch {}
    relay.screenAudioGain = null;
  }
  relay.screenAudioTrackRef = null;
  relay.screenMulawAccum = [];
  relay.screenMulawAccumLen = 0;
}

function startRelayScreenAudioSender() {
  if (!media.screenOn || !media.screenAudioTrack || media.screenAudioTrack.readyState !== 'live') {
    stopRelayScreenAudioSender();
    return;
  }
  if (relay.screenAudioProc && relay.screenAudioTrackRef === media.screenAudioTrack) return;
  stopRelayScreenAudioSender();

  const ctx = ensureAudioContext();
  if (!ctx || typeof ctx.createScriptProcessor !== 'function') return;

  try {
    const src = ctx.createMediaStreamSource(new MediaStream([media.screenAudioTrack]));
    const proc = ctx.createScriptProcessor(2048, 1, 1);
    const silent = ctx.createGain();
    silent.gain.value = 0;

    proc.onaudioprocess = (ev) => {
      if (
        state.relayDemandCount <= 0 ||
        !media.screenOn ||
        media.forcedCamHidden ||
        !media.screenAudioTrack ||
        !state.ws ||
        state.ws.readyState !== WebSocket.OPEN ||
        state.ws.bufferedAmount > 64 * 1024
      ) {
        return;
      }
      const input = ev.inputBuffer.getChannelData(0);
      let peak = 0;
      for (let i = 0; i < input.length; i++) {
        const a = Math.abs(input[i]);
        if (a > peak) peak = a;
      }
      if (peak < 0.002) {
        relay.screenMulawAccum = [];
        relay.screenMulawAccumLen = 0;
        return;
      }

      const down = downsampleTo16k(input, ctx.sampleRate);
      const uBytes = new Uint8Array(down.length);
      for (let i = 0; i < down.length; i++) {
        uBytes[i] = encodeMuLawSample(down[i]);
      }
      relay.screenMulawAccum.push(uBytes);
      relay.screenMulawAccumLen += uBytes.length;

      if (relay.screenMulawAccumLen >= 1024) {
        const packet = new Uint8Array(1 + relay.screenMulawAccumLen);
        packet[0] = 3; // kind=3 (screen share audio mulaw)
        let off = 1;
        for (const chunk of relay.screenMulawAccum) {
          packet.set(chunk, off);
          off += chunk.length;
        }
        relay.screenMulawAccum = [];
        relay.screenMulawAccumLen = 0;
        try { state.ws.send(packet.buffer); } catch {}
      }
    };

    src.connect(proc);
    proc.connect(silent);
    silent.connect(ctx.destination);

    relay.screenAudioSource = src;
    relay.screenAudioProc = proc;
    relay.screenAudioGain = silent;
    relay.screenAudioTrackRef = media.screenAudioTrack;
  } catch {
    stopRelayScreenAudioSender();
  }
}

function syncRelaySenders() {
  const active = Boolean(
    state.room &&
      state.relayDemandCount > 0 &&
      state.ws &&
      state.ws.readyState === WebSocket.OPEN
  );
  if (active && media.micOn && !media.forcedMuted && media.audioTrack) {
    startRelayAudioSender();
  } else {
    stopRelayAudioSender();
  }
  if (active && media.screenOn && !media.forcedCamHidden && media.screenAudioTrack) {
    startRelayScreenAudioSender();
  } else {
    stopRelayScreenAudioSender();
  }
  if (active && !media.forcedCamHidden && getOutgoingVideoStream()) {
    startRelayVideoSender();
  } else {
    stopRelayVideoSender();
  }
}

function updateRelaySubscriptions() {
  if (!state.room || !state.ws || state.ws.readyState !== WebSocket.OPEN) return;
  const now = Date.now();
  const wanted = [];
  for (const p of state.room.players) {
    if (p.id === state.playerId || p.isBot || !p.connected) continue;
    const peer = peers.get(p.id);
    if (!peer) continue;
    const card = cardsById.get(p.id);
    const p2pVideoDecoded = Boolean(
      card && card.videoEl && card.videoEl.readyState >= 2 && card.videoEl.videoWidth > 0
    );
    const needsVideoRescue = Boolean(
      peer.rtcState === 'connected' && p.camOn && !p2pVideoDecoded && peer.staleVideoTicks >= 2
    );
    const needsRelay =
      needsVideoRescue ||
      (peer.rtcState !== 'connected' &&
        (now - peer.createdAt > 5500 || peer.rtcState === 'failed' || peer.iceRestartCount >= 1));
    peer.relayActive = needsRelay;
    if (needsRelay) wanted.push(p.id);
    updatePeerCardRtcBadge(p.id, peer.rtcState, peer.iceRestartCount, peer.relayActive);
  }
  const key = wanted.sort().join(',');
  if (key !== state.lastRelaySubKey) {
    state.lastRelaySubKey = key;
    try {
      state.ws.send(JSON.stringify({ type: 'relay-subscribe', targetIds: wanted }));
    } catch {}
  }
}

function revokeCardRelayUrls(card) {
  if (!card) return;
  if (card.relayImgEl) {
    card.relayImgEl.onload = null;
    card.relayImgEl.onerror = null;
    card.relayImgEl.removeAttribute('src');
  }
  if (card.pendingRelayUrl) {
    URL.revokeObjectURL(card.pendingRelayUrl);
    card.pendingRelayUrl = null;
  }
  if (card.activeRelayUrl) {
    URL.revokeObjectURL(card.activeRelayUrl);
    card.activeRelayUrl = null;
  }
  if (card.lastRelayUrl) {
    URL.revokeObjectURL(card.lastRelayUrl);
    card.lastRelayUrl = null;
  }
  card.hasRelayFrame = false;
}

function handleRelayBinaryFrame(arrayBuffer) {
  const view = new Uint8Array(arrayBuffer);
  if (view.length < 3) return;
  const kind = view[0];
  const idLen = view[1];
  if (view.length < 2 + idLen + 1) return;
  const fromId = new TextDecoder().decode(view.subarray(2, 2 + idLen));
  const payload = view.subarray(2 + idLen);

  const peer = peers.get(fromId);
  if (!peer) return;

  if (kind === 1) {
    if (peer.rtcState === 'connected') return;
    if (!isRemoteAudioAllowed(fromId)) return;
    // Audio µ-law 16kHz
    const ctx = ensureAudioContext();
    if (!ctx || isAudioCtxBlocked(ctx)) {
      els.audioUnlockBanner.classList.remove('hidden');
      return;
    }
    if (!peer.relayGain) {
      peer.relayGain = ctx.createGain();
      peer.relayGain.gain.value = clampPeerVolume(peer.volume, 1);
      peer.relayGain.connect(getMasterAudioInputNode() || ctx.destination);
      peer.relayNextTime = 0;
    }
    applyPeerVoiceVolume(peer);

    const buf = ctx.createBuffer(1, payload.length, 16000);
    const ch = buf.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < payload.length; i++) {
      const s = decodeMuLawSample(payload[i]);
      ch[i] = s;
      const a = Math.abs(s);
      if (a > peak) peak = a;
    }
    if (peak > 0.04) {
      peer.relaySpeakingUntil = Date.now() + 260;
    }

    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(peer.relayGain);
    src.onended = () => {
      try { src.disconnect(); } catch {}
    };

    const now = ctx.currentTime;
    if (!peer.relayNextTime || peer.relayNextTime < now + 0.015 || peer.relayNextTime > now + 0.38) {
      peer.relayNextTime = now + 0.045;
    }
    src.start(peer.relayNextTime);
    peer.relayNextTime += buf.duration;
  } else if (kind === 2) {
    if (!isRemoteVideoAllowed(fromId)) return;
    // Video JPEG frame (принимаем как резерв, если P2P-видео ещё не декодирует кадры)
    const card = cardsById.get(fromId);
    if (!card || !card.relayImgEl) return;
    const p2pVideoReady = Boolean(
      peer.rtcState === 'connected' && card.videoEl && card.videoEl.readyState >= 2 && card.videoEl.videoWidth > 0
    );
    if (p2pVideoReady) return;

    // Если предыдущий кадр ещё не успел декодироваться — сразу освобождаем его Blob URL (без утечек!)
    if (card.pendingRelayUrl) {
      URL.revokeObjectURL(card.pendingRelayUrl);
      card.pendingRelayUrl = null;
    }
    const blob = new Blob([payload], { type: 'image/jpeg' });
    const nextUrl = URL.createObjectURL(blob);
    card.pendingRelayUrl = nextUrl;
    card.relayImgEl.onload = () => {
      if (card.activeRelayUrl && card.activeRelayUrl !== nextUrl) {
        URL.revokeObjectURL(card.activeRelayUrl);
      }
      card.activeRelayUrl = nextUrl;
      if (card.pendingRelayUrl === nextUrl) {
        card.pendingRelayUrl = null;
      }
      card.hasRelayFrame = true;
      syncRemoteCardVideo(fromId);
    };
    card.relayImgEl.onerror = () => {
      if (card.pendingRelayUrl === nextUrl) {
        URL.revokeObjectURL(nextUrl);
        card.pendingRelayUrl = null;
      }
    };
    card.relayImgEl.src = nextUrl;
  } else if (kind === 3) {
    // Screen Share Audio µ-law 16kHz (игнорируем, если P2P уже подключён — чтобы звук не двоился!)
    if (peer.rtcState === 'connected') return;
    if (!isRemoteScreenAudioAllowed(fromId)) return;
    const ctx = ensureAudioContext();
    if (!ctx || isAudioCtxBlocked(ctx)) {
      els.audioUnlockBanner.classList.remove('hidden');
      return;
    }
    if (!peer.relayScreenGain) {
      peer.relayScreenGain = ctx.createGain();
      const rawScreenVol = Number(peer.screenVolume);
      peer.relayScreenGain.gain.value = Number.isFinite(rawScreenVol) ? Math.max(0, Math.min(2, rawScreenVol)) : 0.8;
      peer.relayScreenGain.connect(getMasterAudioInputNode() || ctx.destination);
      peer.relayScreenNextTime = 0;
    }
    applyPeerScreenAudioVolume(peer);

    const buf = ctx.createBuffer(1, payload.length, 16000);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < payload.length; i++) {
      ch[i] = decodeMuLawSample(payload[i]);
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(peer.relayScreenGain);
    src.onended = () => {
      try { src.disconnect(); } catch {}
    };

    const now = ctx.currentTime;
    if (!peer.relayScreenNextTime || peer.relayScreenNextTime < now + 0.015 || peer.relayScreenNextTime > now + 0.38) {
      peer.relayScreenNextTime = now + 0.045;
    }
    src.start(peer.relayScreenNextTime);
    peer.relayScreenNextTime += buf.duration;
  }
}

async function sendSignal(toId, kind, data) {
  if (!state.code || !state.playerId || !state.token) return;
  if (state.ws && state.ws.readyState === WebSocket.OPEN) {
    try {
      state.ws.send(JSON.stringify({ type: 'signal', toId, kind, data }));
      return;
    } catch {
      // fall through to HTTP POST
    }
  }
  try {
    await api(`/api/rooms/${encodeURIComponent(state.code)}/signal`, {
      method: 'POST',
      body: JSON.stringify({
        playerId: state.playerId,
        token: state.token,
        toId,
        kind,
        data,
      }),
    });
  } catch {
    // peer may have left
  }
}

async function negotiatePeer(remoteId, { iceRestart = false } = {}) {
  const peer = peers.get(remoteId);
  if (!peer || !peer.pc || peer.pc.connectionState === 'closed') return;
  const pc = peer.pc;
  if (peer.makingOffer || pc.signalingState !== 'stable') return;

  // Polite-пир без трансиверов не отправляет пустой SDP-оффер (ждёт оффер от impolite)
  if (pc.getTransceivers().length === 0) {
    if (peer.polite) return;
    pc.addTransceiver(media.audioTrack || 'audio', { direction: 'sendrecv' });
    const videoTx = pc.addTransceiver(getOutgoingVideoTrack() || 'video', { direction: 'sendrecv' });
    preferHardwareVideoCodecs(videoTx);
    pc.addTransceiver(media.screenAudioTrack || 'audio', { direction: 'sendrecv' });
  }

  let localDescToSend = null;
  const startGen = ++peer.negotiationGen;
  try {
    peer.makingOffer = true;
    await syncLocalTracksToPeer(peer);
    if (peers.get(remoteId) !== peer || pc.connectionState === 'closed' || pc.signalingState !== 'stable' || peer.negotiationGen !== startGen) {
      return;
    }
    const offer = await pc.createOffer(iceRestart ? { iceRestart: true } : undefined);
    if (peers.get(remoteId) !== peer || pc.connectionState === 'closed' || pc.signalingState !== 'stable' || peer.negotiationGen !== startGen) {
      return;
    }
    const tunedOffer = offer?.sdp ? { type: offer.type, sdp: enhanceOpusSdp(offer.sdp) } : offer;
    try {
      await pc.setLocalDescription(tunedOffer);
    } catch {
      await pc.setLocalDescription(offer);
    }
    if (
      peers.get(remoteId) !== peer ||
      pc.connectionState === 'closed' ||
      peer.negotiationGen !== startGen ||
      pc.localDescription?.type !== 'offer'
    ) {
      return;
    }
    localDescToSend = pc.localDescription;
  } catch {
    // Perfect Negotiation handles concurrent offers cleanly
  } finally {
    peer.makingOffer = false;
  }
  if (
    localDescToSend &&
    peers.get(remoteId) === peer &&
    pc.connectionState !== 'closed' &&
    peer.negotiationGen === startGen
  ) {
    await sendSignal(remoteId, 'offer', localDescToSend);
  }
}

function createPeerConnection(remoteId) {
  if (peers.has(remoteId)) return peers.get(remoteId);

  const pc = new RTCPeerConnection({
    iceServers: state.iceServers,
    iceCandidatePoolSize: peers.size >= 5 ? 0 : 2,
  });

  const audioEl = document.createElement('audio');
  audioEl.autoplay = true;
  audioEl.playsInline = true;
  audioEl.muted = true;
  audioEl.volume = 1;
  document.body.appendChild(audioEl);

  const screenAudioEl = document.createElement('audio');
  screenAudioEl.autoplay = true;
  screenAudioEl.playsInline = true;
  screenAudioEl.muted = true;
  screenAudioEl.volume = 1;
  document.body.appendChild(screenAudioEl);

  const remotePlayerObj = state.room?.players.find((p) => p.id === remoteId);
  const initialPeerVol = getSavedPeerVolume(remoteId, remotePlayerObj?.name || '');
  const nowTs = Date.now();

  const peer = {
    id: remoteId,
    pc,
    polite: state.playerId > remoteId,
    makingOffer: false,
    ignoreOffer: false,
    isSettingRemoteAnswerPending: false,
    negotiationGen: 0,
    pendingIce: [],
    signalQueue: Promise.resolve(),
    audioEl,
    screenAudioEl,
    audioTrack: null,
    screenAudioTrack: null,
    videoTrack: null,
    remoteVideoStream: null,
    voiceSource: null,
    voiceGain: null,
    voiceCompressor: null,
    webAudioActive: false,
    compressorWiredState: null,
    screenAudioSource: null,
    screenAudioGain: null,
    screenWebAudioActive: false,
    analyser: null,
    volume: initialPeerVol,
    volumeResolvedName: remotePlayerObj?.name || '',
    volumeManuallySet: false,
    screenVolume: 0.8,
    screenMuted: false,
    rtcState: 'connecting',
    relayActive: false,
    relayGain: null,
    relayNextTime: 0,
    relayScreenGain: null,
    relayScreenNextTime: 0,
    relaySpeakingUntil: 0,
    createdAt: nowTs,
    disconnectedSince: nowTs,
    lastIceRestartAt: 0,
    lastOfferRequestAt: 0,
    sentAudioOnce: Boolean(media.audioTrack),
    sentVideoOnce: Boolean(getOutgoingVideoTrack()),
    sentScreenAudioOnce: Boolean(media.screenAudioTrack),
    lastVideoProfileSig: '',
    iceRestartCount: 0,
    lastFramesDecoded: 0,
    staleVideoTicks: 0,
    politeFallbackTimer: null,
    iceRestartTimer: null,
  };

  peers.set(remoteId, peer);

  pc.onicecandidate = (ev) => {
    if (ev.candidate) {
      sendSignal(remoteId, 'ice', ev.candidate);
    }
  };

  pc.onnegotiationneeded = async () => {
    await negotiatePeer(remoteId);
  };

  pc.ontrack = (ev) => {
    const track = ev.track;
    try {
      if (ev.receiver && 'playoutDelayHint' in ev.receiver) {
        ev.receiver.playoutDelayHint = 0.04;
      }
    } catch {
      // ignore unsupported receiver hint
    }

    if (track.kind === 'audio') {
      const audioTxs = getPeerAudioTransceivers(pc);
      const isScreenAudio = Boolean(ev.transceiver && audioTxs.length >= 2 && ev.transceiver === audioTxs[1]);
      if (isScreenAudio) {
        if (peer.screenAudioTrack === track) return;
        attachPeerScreenAudioPipeline(peer, track);
      } else {
        if (peer.audioTrack === track) return;
        attachPeerVoicePipeline(peer, track);
      }
    } else if (track.kind === 'video') {
      if (peer.videoTrack === track) {
        syncRemoteCardVideo(remoteId);
        return;
      }
      if (peer.videoTrack) {
        peer.videoTrack.onunmute = null;
      }
      peer.videoTrack = track;
      peer.remoteVideoStream = new MediaStream([track]);
      track.onunmute = () => syncRemoteCardVideo(remoteId);
      syncRemoteCardVideo(remoteId);
    }
  };

  const updateRtcBadge = () => {
    if (peers.get(remoteId) !== peer) return;
    const cs = pc.connectionState;
    const is = pc.iceConnectionState;
    if (cs === 'connected' || is === 'connected' || is === 'completed') {
      peer.rtcState = 'connected';
      peer.disconnectedSince = 0;
      peer.lastIceRestartAt = 0;
      peer.iceRestartCount = 0;
      peer.relayActive = false;
      if (peer.iceRestartTimer) {
        clearTimeout(peer.iceRestartTimer);
        peer.iceRestartTimer = null;
      }
      applyVideoSenderParams(peer);
      applyAudioSenderParams(peer);
      syncRemoteCardVideo(remoteId);
    } else if (cs === 'failed' || is === 'failed') {
      peer.rtcState = 'failed';
      if (!peer.disconnectedSince) peer.disconnectedSince = Date.now();
      if (!peer.iceRestartTimer && Date.now() - peer.lastIceRestartAt >= 5000) {
        peer.iceRestartTimer = setTimeout(() => {
          peer.iceRestartTimer = null;
          if (peers.get(remoteId) === peer && pc.signalingState !== 'closed' && peer.rtcState !== 'connected') {
            peer.iceRestartCount += 1;
            peer.lastIceRestartAt = Date.now();
            if (!peer.polite) {
              negotiatePeer(remoteId, { iceRestart: true });
            } else {
              sendSignal(remoteId, 'request-offer', { iceRestart: true });
            }
          }
        }, 1200);
      }
    } else if (cs === 'disconnected' || is === 'disconnected') {
      peer.rtcState = 'reconnecting';
      if (!peer.disconnectedSince) peer.disconnectedSince = Date.now();
    } else {
      peer.rtcState = 'connecting';
      if (!peer.disconnectedSince) peer.disconnectedSince = Date.now();
    }
    updateRelaySubscriptions();
    updatePeerCardRtcBadge(remoteId, peer.rtcState, peer.iceRestartCount, peer.relayActive);
    updateDockControls();
  };

  pc.onconnectionstatechange = updateRtcBadge;
  pc.oniceconnectionstatechange = updateRtcBadge;

  if (!peer.polite) {
    pc.addTransceiver(media.audioTrack || 'audio', { direction: 'sendrecv' });
    const videoTx = pc.addTransceiver(getOutgoingVideoTrack() || 'video', { direction: 'sendrecv' });
    preferHardwareVideoCodecs(videoTx);
    pc.addTransceiver(media.screenAudioTrack || 'audio', { direction: 'sendrecv' });
  } else {
    // Если impolite-оффер не дошёл за 2.2с — просим его переслать оффер вместо создания дублирующих трансиверов
    peer.politeFallbackTimer = setTimeout(() => {
      peer.politeFallbackTimer = null;
      if (peers.get(remoteId) === peer && pc.getTransceivers().length === 0 && pc.signalingState === 'stable') {
        sendSignal(remoteId, 'request-offer', { iceRestart: false });
      }
    }, 2200);
  }

  return peer;
}

function closePeer(remoteId, { skipSync = false } = {}) {
  const peer = peers.get(remoteId);
  if (!peer) return;
  peers.delete(remoteId);
  if (peer.politeFallbackTimer) clearTimeout(peer.politeFallbackTimer);
  if (peer.iceRestartTimer) clearTimeout(peer.iceRestartTimer);
  disconnectPeerVoicePipeline(peer);
  disconnectPeerScreenAudioPipeline(peer);
  if (peer.videoTrack) {
    peer.videoTrack.onunmute = null;
    peer.videoTrack = null;
  }
  const oldVideoStream = peer.remoteVideoStream;
  peer.remoteVideoStream = null;
  peer.audioTrack = null;
  peer.screenAudioTrack = null;
  peer.pendingIce = [];
  if (oldVideoStream) {
    const card = cardsById.get(remoteId);
    if (card && card.videoEl && card.videoEl.srcObject === oldVideoStream) {
      card.videoEl.pause();
      card.videoEl.srcObject = null;
      card.root.classList.remove('has-video');
    }
  }
  if (peer.relayGain) {
    try { peer.relayGain.disconnect(); } catch {}
    peer.relayGain = null;
  }
  if (peer.relayScreenGain) {
    try { peer.relayScreenGain.disconnect(); } catch {}
    peer.relayScreenGain = null;
  }
  if (peer.audioEl) {
    peer.audioEl.pause();
    peer.audioEl.srcObject = null;
    peer.audioEl.remove();
  }
  if (peer.screenAudioEl) {
    peer.screenAudioEl.pause();
    peer.screenAudioEl.srcObject = null;
    peer.screenAudioEl.remove();
  }
  if (peer.pc) {
    peer.pc.onicecandidate = null;
    peer.pc.onnegotiationneeded = null;
    peer.pc.ontrack = null;
    peer.pc.onconnectionstatechange = null;
    peer.pc.oniceconnectionstatechange = null;
    try { peer.pc.close(); } catch {}
  }
  if (!skipSync) {
    updateRelaySubscriptions();
    updateDockControls();
  }
}

function closeAllPeers() {
  for (const id of Array.from(peers.keys())) {
    closePeer(id, { skipSync: true });
  }
  for (const t of peerDisconnectTimers.values()) clearTimeout(t);
  peerDisconnectTimers.clear();
  updateRelaySubscriptions();
  updateDockControls();
}

function handleIncomingSignal(payload) {
  const { fromId, kind, data } = payload || {};
  if (!fromId || fromId === state.playerId) return;

  const peer = createPeerConnection(fromId);
  peer.signalQueue = peer.signalQueue
    .then(() => processPeerSignal(peer, fromId, kind, data))
    .catch(() => {});
}

async function processPeerSignal(peer, fromId, kind, data) {
  if (peers.get(fromId) !== peer) return;
  const pc = peer.pc;
  if (pc.connectionState === 'closed') return;

  if (kind === 'request-offer') {
    const wantIceRestart = Boolean(data && data.iceRestart);
    if (!peer.makingOffer && pc.signalingState === 'have-local-offer') {
      if (!wantIceRestart && pc.localDescription && pc.localDescription.type === 'offer') {
        await sendSignal(fromId, 'offer', pc.localDescription);
        return;
      }
      try {
        await pc.setLocalDescription({ type: 'rollback' });
      } catch {
        // ignore rollback failure
      }
    }
    await negotiatePeer(fromId, { iceRestart: wantIceRestart });
    return;
  }

  if (kind === 'ice') {
    if (!data || peer.ignoreOffer) return;
    if (!pc.remoteDescription || !pc.remoteDescription.type) {
      if (peer.pendingIce.length < 100) {
        peer.pendingIce.push(data);
      }
      return;
    }
    try {
      await pc.addIceCandidate(data);
    } catch {
      // ignore stale candidate
    }
    return;
  }

  if (kind === 'offer' || kind === 'answer') {
    if (kind === 'answer' && pc.signalingState !== 'have-local-offer') {
      return;
    }
    const readyForOffer =
      !peer.makingOffer &&
      (pc.signalingState === 'stable' || peer.isSettingRemoteAnswerPending);
    const offerCollision = kind === 'offer' && !readyForOffer;
    peer.ignoreOffer = !peer.polite && offerCollision;
    if (peer.ignoreOffer) return;

    if (kind === 'offer') {
      peer.negotiationGen += 1;
    }

    peer.isSettingRemoteAnswerPending = kind === 'answer';
    try {
      const remoteDesc = data?.sdp ? { type: data.type, sdp: enhanceOpusSdp(data.sdp) } : data;
      try {
        await pc.setRemoteDescription(remoteDesc);
      } catch {
        await pc.setRemoteDescription(data);
      }
    } finally {
      peer.isSettingRemoteAnswerPending = false;
    }

    while (peer.pendingIce.length > 0) {
      const cand = peer.pendingIce.shift();
      try {
        await pc.addIceCandidate(cand);
      } catch {
        // ignore
      }
    }

    if (kind === 'offer') {
      // Сразу согласуем sendrecv на всех трансиверах ответчика, чтобы последующие вкл/выкл мик/кам/экрана шли через replaceTrack без ренегоциации!
      for (const tx of pc.getTransceivers()) {
        if (!tx.stopped && tx.direction !== 'sendrecv') {
          tx.direction = 'sendrecv';
        }
      }
      const videoTx = getPeerVideoTransceiver(pc);
      if (videoTx) preferHardwareVideoCodecs(videoTx);
      await syncLocalTracksToPeer(peer);
      const answer = await pc.createAnswer();
      const tunedAnswer = answer?.sdp ? { type: answer.type, sdp: enhanceOpusSdp(answer.sdp) } : answer;
      try {
        await pc.setLocalDescription(tunedAnswer);
      } catch {
        await pc.setLocalDescription(answer);
      }
      await sendSignal(fromId, 'answer', pc.localDescription || tunedAnswer);
      await applyVideoSenderParams(peer);
      await applyAudioSenderParams(peer);
    } else {
      await applyVideoSenderParams(peer);
      await applyAudioSenderParams(peer);
    }
  }
}

function startMeshWatchdog() {
  if (state.meshWatchdogTimer) return;
  state.meshWatchdogTimer = setInterval(async () => {
    if (!state.room || state.meshWatchdogRunning) return;
    state.meshWatchdogRunning = true;
    try {
      const now = Date.now();
      const statsTasks = [];

      for (const p of state.room.players) {
        if (p.id === state.playerId || p.isBot || !p.connected) continue;
        let peer = peers.get(p.id);
        if (!peer || peer.pc.connectionState === 'closed') {
          peer = createPeerConnection(p.id);
          continue;
        }

        if (peer.rtcState !== 'connected') {
          const downMs = now - (peer.disconnectedSince || peer.createdAt);
          const sinceLastRestart = now - (peer.lastIceRestartAt || 0);
          if (downMs > 25_000 && peer.iceRestartCount >= 2 && sinceLastRestart >= 12_000) {
            closePeer(p.id);
            createPeerConnection(p.id);
            continue;
          }
          // Экспоненциальный бэкофф между ICE-рестартами (~8s, 13s, 20s, 30s) — без спама каждые 2.5с
          const restartCooldown = Math.min(30_000, Math.round(8_000 * Math.pow(1.6, Math.min(peer.iceRestartCount, 4))));
          if (downMs > 8_000 && sinceLastRestart >= restartCooldown) {
            peer.iceRestartCount += 1;
            peer.lastIceRestartAt = now;
            updatePeerCardRtcBadge(p.id, peer.rtcState, peer.iceRestartCount, peer.relayActive);
            if (!peer.polite) {
              negotiatePeer(p.id, { iceRestart: true });
            } else {
              sendSignal(p.id, 'request-offer', { iceRestart: true });
            }
          }
          continue;
        }

        if (p.camOn && isRemoteVideoAllowed(p.id)) {
          const videoRecv = peer.pc.getReceivers().find((r) => r.track && r.track.kind === 'video');
          if (videoRecv && typeof videoRecv.getStats === 'function') {
            statsTasks.push(
              videoRecv
                .getStats()
                .then((stats) => {
                  if (peers.get(p.id) !== peer || peer.rtcState !== 'connected') return;
                  let framesDecoded = 0;
                  stats.forEach((rep) => {
                    if (rep.type === 'inbound-rtp' && rep.kind === 'video') {
                      framesDecoded = Number(rep.framesDecoded || 0);
                    }
                  });
                  const card = cardsById.get(p.id);
                  const p2pVideoDecoded = Boolean(
                    card && card.videoEl && card.videoEl.readyState >= 2 && card.videoEl.videoWidth > 0
                  );
                  if (framesDecoded > peer.lastFramesDecoded) {
                    peer.lastFramesDecoded = framesDecoded;
                    peer.staleVideoTicks = 0;
                    if (card && !card.root.classList.contains('has-video')) {
                      syncRemoteCardVideo(p.id);
                    }
                  } else if (!p2pVideoDecoded) {
                    peer.staleVideoTicks += 1;
                    if (peer.staleVideoTicks >= 2 && now - (peer.lastOfferRequestAt || 0) >= 12_000) {
                      peer.lastOfferRequestAt = now;
                      syncRemoteCardVideo(p.id);
                      sendSignal(p.id, 'request-offer', { iceRestart: false });
                    }
                  } else {
                    // Видео уже декодируется (например, статичный экран) — не спамим лишними ренегоциациями
                    peer.staleVideoTicks = 0;
                  }
                })
                .catch(() => {})
            );
          }
        } else {
          peer.staleVideoTicks = 0;
        }
      }

      if (statsTasks.length > 0) {
        await Promise.all(statsTasks);
      }
      updateRelaySubscriptions();
    } finally {
      state.meshWatchdogRunning = false;
    }
  }, 2500);
}

function stopMeshWatchdog() {
  if (state.meshWatchdogTimer) {
    clearInterval(state.meshWatchdogTimer);
    state.meshWatchdogTimer = null;
  }
  state.meshWatchdogRunning = false;
}

function syncPeersWithRoom(room) {
  for (const p of room.players) {
    if (p.id === state.playerId || p.isBot) continue;
    if (p.connected) {
      if (peerDisconnectTimers.has(p.id)) {
        clearTimeout(peerDisconnectTimers.get(p.id));
        peerDisconnectTimers.delete(p.id);
      }
      createPeerConnection(p.id);
    } else if (peers.has(p.id) && !peerDisconnectTimers.has(p.id)) {
      const timer = setTimeout(() => {
        peerDisconnectTimers.delete(p.id);
        const current = state.room?.players.find((pl) => pl.id === p.id);
        if (!current || !current.connected) {
          closePeer(p.id);
        }
      }, 4000);
      peerDisconnectTimers.set(p.id, timer);
    }
  }

  for (const existingId of Array.from(peers.keys())) {
    const stillInRoom = room.players.some((p) => p.id === existingId && !p.isBot);
    if (!stillInRoom) {
      closePeer(existingId);
    }
  }
  updateRelaySubscriptions();
  applyAllVideoSenderParams();
}

function syncRemoteCardVideo(playerId) {
  const card = cardsById.get(playerId);
  const peer = peers.get(playerId);
  const player = state.room?.players.find((p) => p.id === playerId);
  if (!card || !player) return;

  if (player.isBot || !isRemoteVideoAllowed(playerId)) {
    card.root.classList.remove('has-video', 'has-relay-video');
    return;
  }

  if (peer && peer.remoteVideoStream) {
    if (card.videoEl.srcObject !== peer.remoteVideoStream) {
      card.videoEl.srcObject = peer.remoteVideoStream;
    }
    if (player.camOn && card.videoEl.paused) {
      card.videoEl.play().catch(() => {});
    }
  }
  const videoHasFrames = Boolean(
    card.videoEl &&
      card.videoEl.readyState >= 2 &&
      card.videoEl.videoWidth > 0 &&
      card.videoEl.videoHeight > 0
  );
  const hasP2PVideo = Boolean(player.camOn && peer && peer.remoteVideoStream && videoHasFrames);
  const hasRelayVideo = Boolean(player.camOn && !hasP2PVideo && card.hasRelayFrame);
  card.root.classList.toggle('has-video', hasP2PVideo);
  card.root.classList.toggle('has-relay-video', hasRelayVideo);
  if (!player.camOn && (card.hasRelayFrame || card.activeRelayUrl || card.pendingRelayUrl || card.lastRelayUrl)) {
    revokeCardRelayUrls(card);
  }
}

// ---------- Bot-Host TTS, Cue Sounds & Strict Media Policy ----------
let cachedRuVoice = null;

function pickRussianVoice() {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (voices.length === 0) return cachedRuVoice;
  const ruVoices = voices.filter((v) => String(v.lang || '').toLowerCase().startsWith('ru'));
  if (ruVoices.length === 0) return null;
  const preferred =
    ruVoices.find((v) => /google|microsoft|dmitry|pavel|irina|milena|yuri|svetlana/i.test(v.name)) ||
    ruVoices[0];
  cachedRuVoice = preferred;
  return preferred;
}

if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
  window.speechSynthesis.onvoiceschanged = () => {
    pickRussianVoice();
  };
  pickRussianVoice();
}

function playBotTone(soundKind = 'phase') {
  if (!state.botVoiceEnabled || media.deafened || clampMasterVolume(media.masterVolume, 100) <= 0) return;
  const ctx = ensureAudioContext();
  if (!ctx || ctx.state !== 'running') return;
  const dest = getMasterAudioInputNode() || ctx.destination;
  const vol = dest === media.masterGainNode ? 0.11 : Math.min(0.22, getEffectiveMasterFactor() * 0.11);

  const notesByKind = {
    night: [
      { f: 329.63, t: 0, d: 0.22 },
      { f: 246.94, t: 0.18, d: 0.32 },
    ],
    morning: [
      { f: 440, t: 0, d: 0.15 },
      { f: 554.37, t: 0.13, d: 0.15 },
      { f: 659.25, t: 0.26, d: 0.26 },
    ],
    turn: [{ f: 587.33, t: 0, d: 0.14 }],
    vote: [
      { f: 523.25, t: 0, d: 0.12 },
      { f: 659.25, t: 0.14, d: 0.18 },
    ],
    eliminated: [
      { f: 220, t: 0, d: 0.22 },
      { f: 164.81, t: 0.2, d: 0.35 },
    ],
    win: [
      { f: 523.25, t: 0, d: 0.16 },
      { f: 659.25, t: 0.14, d: 0.16 },
      { f: 783.99, t: 0.28, d: 0.34 },
    ],
    nomination: [{ f: 493.88, t: 0, d: 0.16 }],
    prompt: [{ f: 523.25, t: 0, d: 0.14 }],
    phase: [{ f: 440, t: 0, d: 0.14 }],
  };

  const notes = notesByKind[soundKind] || notesByKind.phase;
  const now = ctx.currentTime;
  for (const n of notes) {
    try {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(n.f, now + n.t);
      g.gain.setValueAtTime(0.0001, now + n.t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0005, vol), now + n.t + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);
      osc.connect(g);
      g.connect(dest);
      osc.onended = () => {
        try { osc.disconnect(); } catch {}
        try { g.disconnect(); } catch {}
      };
      osc.start(now + n.t);
      osc.stop(now + n.t + n.d + 0.02);
    } catch {
      // ignore audio graph errors
    }
  }
}

// Приятный звук входа и выхода игроков в стиле Discord
function playPresenceSound(kind = 'join') {
  if (media.deafened || clampMasterVolume(media.masterVolume, 100) <= 0) return;
  const ctx = ensureAudioContext();
  if (!ctx) return;
  if (isAudioCtxBlocked(ctx)) {
    ctx.resume().catch(() => {});
  }
  if (ctx.state !== 'running') return;

  const dest = getMasterAudioInputNode() || ctx.destination;
  const vol = dest === media.masterGainNode ? 0.14 : Math.min(0.24, getEffectiveMasterFactor() * 0.14);
  const now = ctx.currentTime + 0.01;
  // Discord-like тёплый двухнотный аккорд: вверх при входе, мягко вниз при выходе
  const notes =
    kind === 'leave'
      ? [
          { f: 659.25, t: 0.0, d: 0.12 },   // E5
          { f: 493.88, t: 0.095, d: 0.18 }, // B4
        ]
      : [
          { f: 587.33, t: 0.0, d: 0.11 },   // D5
          { f: 880.0, t: 0.09, d: 0.19 },   // A5
        ];

  try {
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2400, now);
    filter.Q.setValueAtTime(0.7, now);
    filter.connect(dest);

    setTimeout(() => {
      try { filter.disconnect(); } catch {}
    }, 520);

    for (const n of notes) {
      const oscMain = ctx.createOscillator();
      const oscWarm = ctx.createOscillator();
      const noteGain = ctx.createGain();
      const warmGain = ctx.createGain();

      oscMain.type = 'sine';
      oscMain.frequency.setValueAtTime(n.f, now + n.t);

      oscWarm.type = 'triangle';
      oscWarm.frequency.setValueAtTime(n.f * 1.5, now + n.t);
      warmGain.gain.setValueAtTime(0.14, now + n.t);

      noteGain.gain.setValueAtTime(0.0001, now + n.t);
      noteGain.gain.exponentialRampToValueAtTime(Math.max(0.0005, vol), now + n.t + 0.014);
      noteGain.gain.exponentialRampToValueAtTime(0.0001, now + n.t + n.d);

      oscMain.connect(noteGain);
      oscWarm.connect(warmGain);
      warmGain.connect(noteGain);
      noteGain.connect(filter);

      oscMain.onended = () => {
        try { oscMain.disconnect(); } catch {}
        try { oscWarm.disconnect(); } catch {}
        try { warmGain.disconnect(); } catch {}
        try { noteGain.disconnect(); } catch {}
      };

      oscMain.start(now + n.t);
      oscWarm.start(now + n.t);
      oscMain.stop(now + n.t + n.d + 0.03);
      oscWarm.stop(now + n.t + n.d + 0.03);
    }
  } catch {
    // ignore WebAudio restrictions before user gesture
  }
}

let botAudioEl = null;
let botSpeechSeq = 0;

function ensureBotAudioEl() {
  if (!botAudioEl) {
    botAudioEl = document.createElement('audio');
    botAudioEl.playsInline = true;
    botAudioEl.preload = 'auto';
  }
  const vol = Math.max(0, Math.min(1, getEffectiveMasterFactor()));
  botAudioEl.volume = vol;
  botAudioEl.muted = media.deafened || !state.botVoiceEnabled || vol === 0;
  applySpeakerSinkToElement(botAudioEl);
  return botAudioEl;
}

function stopBotVoicePlayback() {
  botSpeechSeq += 1;
  if (botAudioEl) {
    try {
      botAudioEl.onerror = null;
      botAudioEl.pause();
      botAudioEl.currentTime = 0;
    } catch {}
  }
  if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
    try { window.speechSynthesis.cancel(); } catch {}
  }
}

function speakBrowserFallback(text) {
  const masterLin = Math.max(0, Math.min(1, getEffectiveMasterFactor()));
  if (!text || !state.botVoiceEnabled || media.deafened || masterLin === 0) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.lang = 'ru-RU';
    utter.rate = 0.98;
    utter.pitch = 0.94;
    utter.volume = masterLin;
    const voice = pickRussianVoice();
    if (voice) utter.voice = voice;
    window.speechSynthesis.speak(utter);
  } catch {
    // ignore speech synthesis restrictions
  }
}

function speakBotPhrase(text, soundKind = 'phase', audioUrl = null) {
  if (!text) return;
  if (!state.botVoiceEnabled || media.deafened || clampMasterVolume(media.masterVolume, 100) <= 0) return;
  playBotTone(soundKind);
  stopBotVoicePlayback();
  const seq = ++botSpeechSeq;

  if (audioUrl) {
    const el = ensureBotAudioEl();
    el.src = audioUrl;
    el.onerror = () => {
      if (seq !== botSpeechSeq) return;
      speakBrowserFallback(text);
    };
    const p = el.play();
    if (p && typeof p.catch === 'function') {
      p.catch((err) => {
        if (seq !== botSpeechSeq || err?.name === 'AbortError') return;
        speakBrowserFallback(text);
      });
    }
    return;
  }

  speakBrowserFallback(text);
}

function handleBotSpeechEvent(payload) {
  if (!payload || !payload.text) return;
  const sid = Number(payload.speechId || 0);
  if (sid && sid <= state.lastSpokenSpeechId) return;
  if (sid) state.lastSpokenSpeechId = sid;
  if (els.botSpeechText) {
    els.botSpeechText.textContent = payload.text;
  }
  speakBotPhrase(payload.text, payload.sound || 'phase', payload.audioUrl || null);
}

function enforceGameMediaPolicy(game) {
  const policy = game?.mediaPolicy || null;
  const myId = state.playerId;
  const gameRunning = Boolean(game && game.active && game.phase !== 'GAME_OVER');
  const isForcedMuted = Boolean(policy && Array.isArray(policy.forcedMutedIds) && policy.forcedMutedIds.includes(myId));
  const isForcedCamHidden = Boolean(
    policy && Array.isArray(policy.forcedCamHiddenIds) && policy.forcedCamHiddenIds.includes(myId)
  );
  const isNight = Boolean(policy && policy.nightMode);
  const isElimEver = Boolean(game?.active && game.eliminatedInfo?.[myId]?.fullyMuted);
  const isElimLocked = Boolean(gameRunning && isElimEver);
  const currentSpeakerId = policy ? policy.currentSpeakerId : null;

  if (!game?.active || game.phase === 'ROLE_REVEAL') {
    media.eliminatedCamShutdownDone = false;
  }
  if (!game?.active) {
    state.roleBlurred = false;
  }

  const prevSpeaker = media.prevSpeakerId;
  const prevNight = media.prevNightMode;

  media.forcedMuted = isForcedMuted;
  media.forcedCamHidden = isForcedCamHidden;
  media.prevSpeakerId = currentSpeakerId;
  media.prevNightMode = isNight;

  // 1. Локальный микрофон (Ночь/выбывание = жёсткий мьют; День = мягкий авто-мьют без блокировки кнопки)
  const sm = policy?.softMuteEvent || null;
  const shouldSoftMuteNow = Boolean(
    sm &&
      Number(sm.seq) > media.lastHandledSoftMuteSeq &&
      Array.isArray(sm.targetIds) &&
      sm.targetIds.includes(myId) &&
      currentSpeakerId !== myId
  );
  if (sm && Number(sm.seq) > media.lastHandledSoftMuteSeq) {
    media.lastHandledSoftMuteSeq = Number(sm.seq);
  }

  if (isForcedMuted || shouldSoftMuteNow) {
    if (media.loopbackActive) {
      stopMicLoopback();
    }
    if (media.audioTrack && media.audioTrack.enabled) {
      media.audioTrack.enabled = false;
    }
    if (media.micOn) {
      media.micOn = false;
      syncRelaySenders();
      syncMediaStateToServer();
    }
  } else if (currentSpeakerId === myId && prevSpeaker !== myId) {
    showToast('🎙️ Ваша очередь говорить — микрофон включён!');
    enableMic({ silentIfDenied: true });
  }

  // 2. Локальная камера и демонстрация экрана (приватность выбывших — при выбывании видео выключается
  // полностью и после окончания партии НЕ включается само внезапно!)
  if (isElimEver && !media.eliminatedCamShutdownDone) {
    media.eliminatedCamShutdownDone = true;
    media.userWantedCam = false;
    if (media.screenOn || media.screenTrack) {
      stopScreenShare({ silent: true });
    }
    if (media.camOn || media.videoTrack) {
      disableCamera();
    }
  } else if (isElimLocked) {
    media.userWantedCam = false;
    if (media.screenOn || media.screenTrack) {
      stopScreenShare({ silent: true });
    }
    if (media.camOn || media.videoTrack) {
      disableCamera();
    }
  } else if (isForcedCamHidden) {
    if (media.screenOn || media.screenTrack) {
      stopScreenShare({ silent: true });
    }
    if (media.camOn) {
      media.userWantedCam = true;
      disableCamera({ preserveWanted: true });
    }
  } else if (prevNight && !isNight && media.userWantedCam && !media.camOn && !isElimEver) {
    enableCamera();
  }

  // 3. Приёмная сторона (защита от утечек аудио/видео других игроков без пересборки Web Audio графа!)
  for (const peer of peers.values()) {
    applyPeerVoiceVolume(peer);
    applyPeerScreenAudioVolume(peer);
  }
  for (const p of state.room?.players || []) {
    if (p.id !== myId) {
      syncRemoteCardVideo(p.id);
    }
  }
}

// ---------- Game Actions, Timer, Role Secret Card & Contextual Action Bar ----------
async function runGameAction(type, extra = {}) {
  if (!state.code || !state.playerId || !state.token) return;
  try {
    await api(`/api/rooms/${encodeURIComponent(state.code)}/game-action`, {
      method: 'POST',
      body: JSON.stringify({
        playerId: state.playerId,
        token: state.token,
        type,
        ...extra,
      }),
    });
  } catch (err) {
    showToast(err.message);
  }
}

function formatCountdown(ms) {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function updatePhaseTimerDisplay() {
  const game = state.room?.game;
  if (!game || !game.active) {
    els.phaseTimerLabel.classList.add('hidden');
    return;
  }

  if (game.paused) {
    if (game.pausedRemainingMs !== null && game.pausedRemainingMs !== undefined) {
      els.phaseTimerLabel.textContent = formatCountdown(game.pausedRemainingMs);
      els.phaseTimerLabel.classList.remove('hidden', 'is-urgent', 'is-leadin');
    } else {
      els.phaseTimerLabel.classList.add('hidden');
    }
    return;
  }

  if (!game.hasTimer) {
    els.phaseTimerLabel.classList.add('hidden');
    return;
  }

  const nowServer = Date.now() + state.phaseClockOffsetMs;

  // Строго: пока ведущий не договорил фразу — таймер не идёт вниз и держит полное время игрока
  if (game.speakingLeadIn || (game.timerStartsAt && nowServer < game.timerStartsAt)) {
    const fullMs = game.phaseDurationMs || (game.phaseEndsAt && game.timerStartsAt ? game.phaseEndsAt - game.timerStartsAt : 0);
    els.phaseTimerLabel.textContent = `🎙️ ${formatCountdown(fullMs)}`;
    els.phaseTimerLabel.classList.remove('hidden', 'is-urgent');
    els.phaseTimerLabel.classList.add('is-leadin');
    return;
  }

  if (!game.phaseEndsAt) {
    els.phaseTimerLabel.classList.add('hidden');
    return;
  }

  const remMs = Math.max(0, game.phaseEndsAt - nowServer);
  els.phaseTimerLabel.textContent = formatCountdown(remMs);
  els.phaseTimerLabel.classList.remove('hidden', 'is-leadin');
  els.phaseTimerLabel.classList.toggle('is-urgent', remMs <= 10_000);
}

function startPhaseTimerLoop() {
  if (state.phaseTimerInterval) return;
  state.phaseTimerInterval = setInterval(updatePhaseTimerDisplay, 250);
}

function stopPhaseTimerLoop() {
  if (state.phaseTimerInterval) {
    clearInterval(state.phaseTimerInterval);
    state.phaseTimerInterval = null;
  }
}

function canReorderSeats() {
  const room = state.room;
  if (!room || room.hostId !== state.playerId) return false;
  const game = room.game;
  return !game || !game.active || game.phase === 'GAME_OVER';
}

function handleSwapButtonClick(playerId) {
  if (!canReorderSeats()) return;
  if (!state.swapSourceId) {
    state.swapSourceId = playerId;
    const p = state.room?.players.find((pl) => pl.id === playerId);
    showToast(`Выбрано место №${p ? p.seat : '?'} — нажмите ⇄ на карточке второго игрока`);
    renderRoom();
    return;
  }
  if (state.swapSourceId === playerId) {
    state.swapSourceId = null;
    renderRoom();
    return;
  }
  const sourceId = state.swapSourceId;
  state.swapSourceId = null;
  runHostAction('swap-seats', { sourceId, targetId: playerId });
}

function getPhaseDisplayLabel(game) {
  if (!game || !game.active) return 'Лобби';
  if (game.phase === 'DAY_SPEECH') return `День ${game.dayNumber} · Речь`;
  if (game.phase === 'DAY_NOMINATE_PROMPT') return `День ${game.dayNumber} · Выставление`;
  if (game.phase === 'MORNING_RESULT') return `Утро · День ${game.dayNumber}`;
  if (game.phase === 'DEFENSE_SPEECH') {
    return game.isAutocatastrophe ? 'Автокатастрофа · Речь' : 'Оправдательная речь';
  }
  if (game.phase === 'VOTING_CANDIDATE') {
    return game.isAutocatastrophe ? 'Автокатастрофа · Голосование' : 'Голосование';
  }
  return PHASE_LABELS[game.phase] || game.phase;
}

function showPhaseSplash(text, variant = '') {
  if (!els.phaseSplash || !text) return;
  clearTimeout(state.splashTimer);
  els.phaseSplash.classList.add('hidden');
  void els.phaseSplash.offsetWidth;
  els.phaseSplash.className = `phase-splash${variant ? ` ${variant}` : ''}`;
  els.phaseSplash.textContent = text;
  state.splashTimer = setTimeout(() => {
    els.phaseSplash.classList.add('hidden');
  }, 2150);
}

function syncRoomMoodAndSplash(game) {
  if (!game || !game.active) {
    els.roomView.dataset.mood = 'lobby';
    state.lastSplashKey = '';
    return;
  }

  let mood = 'day';
  if (game.phase === 'GAME_OVER') mood = 'gameover';
  else if (game.mediaPolicy?.nightMode) mood = 'night';
  else if (
    game.phase === 'VOTING_ANNOUNCE' ||
    game.phase === 'VOTING_CANDIDATE' ||
    game.phase === 'VOTING_RESULTS' ||
    game.isAutocatastrophe
  ) {
    mood = 'vote';
  }
  els.roomView.dataset.mood = mood;

  let splashKey = '';
  let splashText = '';
  let splashVariant = '';

  if (game.phase === 'NIGHT_MAFIA') {
    splashKey = `night_${game.dayNumber}`;
    splashText = '🌙 Город засыпает';
    splashVariant = 'is-night';
  } else if (game.phase === 'MORNING_RESULT') {
    splashKey = `morning_${game.dayNumber}`;
    splashText = `☀️ Утро · День ${game.dayNumber}`;
  } else if (game.phase === 'VOTING_ANNOUNCE') {
    splashKey = `vote_${game.dayNumber}_${game.isAutocatastrophe ? 'ac' : '1'}`;
    splashText = game.isAutocatastrophe ? '💥 Автокатастрофа · Повторное голосование' : '⚖️ Голосование';
  } else if (game.phase === 'GAME_OVER') {
    splashKey = `gameover_${game.winner}`;
    splashText = game.winner === 'mafia' ? '🏆 Победа Мафии!' : '🏆 Победа Мирных!';
    splashVariant = 'is-win';
  }

  if (splashKey && splashKey !== state.lastSplashKey) {
    state.lastSplashKey = splashKey;
    showPhaseSplash(splashText, splashVariant);
  }
}

function renderVoteResultsPanel(game) {
  const vb = game?.active ? game.lastVoteBreakdown : null;
  if (!vb || state.dismissedVoteBreakdownId === vb.id) {
    els.voteResultsPanel.classList.add('hidden');
    if (!vb) state.lastRenderedVoteBreakdownId = null;
    return;
  }

  els.voteResultsPanel.classList.remove('hidden');
  if (state.lastRenderedVoteBreakdownId === vb.id) return;
  state.lastRenderedVoteBreakdownId = vb.id;

  let title = '📊 Итоги голосования';
  if (vb.outcome === 'autocatastrophe') {
    title = `💥 Автокатастрофа! Ничья: №${vb.leaderSeats.join(', №')}`;
  } else if (vb.outcome === 'eliminated' && vb.leaderSeats.length === 1) {
    title = `⚖️ Итоги голосования · Выбывает игрок №${vb.leaderSeats[0]}`;
  } else if (vb.outcome === 'tie_sleep') {
    title = '🌙 Повторная ничья — никто не выбывает';
  } else if (vb.outcome === 'no_votes') {
    title = '🌙 Никто не набрал голосов';
  }
  els.voteResultsTitle.textContent = title;

  els.voteResultsBody.innerHTML = '';
  const denom = Math.max(1, vb.totalVotes || 1);

  for (const cand of vb.candidates || []) {
    const row = document.createElement('div');
    row.className = `vote-row${cand.isLeader ? ' is-leader' : ''}`;

    const top = document.createElement('div');
    top.className = 'vote-row-top';

    const candInfo = document.createElement('div');
    candInfo.className = 'vote-cand-info';
    const seatEl = document.createElement('span');
    seatEl.className = 'vote-cand-seat';
    seatEl.textContent = `№${cand.seat}`;
    const nameEl = document.createElement('span');
    nameEl.textContent = cand.name;
    candInfo.append(seatEl, nameEl);

    const cntEl = document.createElement('span');
    cntEl.className = 'vote-count-pill';
    cntEl.textContent = `${cand.count}`;
    top.append(candInfo, cntEl);

    const barTrack = document.createElement('div');
    barTrack.className = 'vote-bar-track';
    const barFill = document.createElement('div');
    barFill.className = 'vote-bar-fill';
    barFill.style.width = `${Math.round((cand.count / denom) * 100)}%`;
    barTrack.appendChild(barFill);

    const votersList = document.createElement('div');
    votersList.className = 'vote-voters-list';
    if (cand.votes && cand.votes.length > 0) {
      for (const v of cand.votes) {
        const chip = document.createElement('span');
        chip.className = `voter-chip${v.isAuto ? ' is-auto' : ''}`;
        chip.textContent = v.isAuto ? `№${v.seat} ${v.name} (авто)` : `№${v.seat} ${v.name}`;
        votersList.appendChild(chip);
      }
    } else {
      const none = document.createElement('span');
      none.className = 'vote-empty-hint';
      none.textContent = 'Голосов нет';
      votersList.appendChild(none);
    }

    row.append(top, barTrack, votersList);
    els.voteResultsBody.appendChild(row);
  }
}

function hideSheriffResultModal() {
  clearTimeout(state.sheriffModalTimer);
  state.sheriffModalTimer = null;
  els.sheriffResultModal.classList.add('hidden');
}

function renderSheriffCheckModal(game) {
  if (!game || !game.active || game.myRole?.role !== 'sheriff') {
    state.lastSheriffCheckCount = 0;
    hideSheriffResultModal();
    return;
  }

  const checks = Array.isArray(game.sheriffChecks) ? game.sheriffChecks : [];
  if (checks.length > state.lastSheriffCheckCount) {
    state.lastSheriffCheckCount = checks.length;
    const latest = checks[checks.length - 1];
    els.sheriffResultCard.className = `role-reveal-card sheriff-result-card ${
      latest.isMafia ? 'is-mafia' : 'is-civilian'
    }`;
    els.sheriffResultEmblem.textContent = latest.isMafia ? '🔫' : '🕊️';
    els.sheriffResultTarget.textContent = `Игрок №${latest.seat} · ${latest.name}`;
    els.sheriffResultVerdict.textContent = latest.isMafia ? 'МАФИЯ!' : 'МИРНЫЙ';
    els.sheriffResultModal.classList.remove('hidden');

    clearTimeout(state.sheriffModalTimer);
    state.sheriffModalTimer = setTimeout(() => {
      hideSheriffResultModal();
    }, 6500);
  }
}

function getCardActionForPlayer(player, game, amHost) {
  if (!game || !game.active || game.paused || game.phase === 'GAME_OVER') return null;

  // 1. Ночное действие самого игрока (убить / проверить / вылечить кликом по карточке)
  if (game.nightPrompt) {
    const np = game.nightPrompt;
    const target = (np.targets || []).find((t) => t.id === player.id);
    if (target) {
      if (np.action === 'mafia_kill') {
        const myVote = np.mafiaVotes ? np.mafiaVotes[state.playerId] : null;
        let count = 0;
        if (np.mafiaVotes) {
          for (const tid of Object.values(np.mafiaVotes)) {
            if (tid === player.id) count++;
          }
        }
        return {
          cls: 'action-kill',
          label: count > 0 ? `🔫 Цель · ${count}` : '🔫 Убить',
          selected: myVote === player.id,
          blocked: false,
          run: () => runGameAction('night-action', { targetId: player.id }),
        };
      }
      if (np.action === 'sheriff_check') {
        return {
          cls: 'action-check',
          label: '🕵️ Проверить',
          selected: false,
          blocked: false,
          run: () => runGameAction('night-action', { targetId: player.id }),
        };
      }
      if (np.action === 'doctor_heal') {
        if (target.blocked) {
          return {
            cls: 'action-blocked',
            label: '🚫 Нельзя 2 ночи',
            selected: false,
            blocked: true,
            run: null,
          };
        }
        return {
          cls: 'action-heal',
          label: '💉 Вылечить',
          selected: false,
          blocked: false,
          run: () => runGameAction('night-action', { targetId: player.id }),
        };
      }
    }
  }

  // 2. Голосование кликом по карточке кандидата (скрыто от самого кандидата и уже проголосовавших!)
  if (game.votingPrompt && game.votingPrompt.canVote && game.votingPrompt.candidateId === player.id) {
    return {
      cls: 'action-vote',
      label: `🗳️ Голосовать за №${player.seat}`,
      selected: false,
      blocked: false,
      run: () => runGameAction('vote', { vote: true }),
    };
  }

  // 3. Выставление кандидата кликом по карточке во время своей речи (День 2+)
  if (game.nominationPrompt) {
    const target = (game.nominationPrompt.targets || []).find((t) => t.id === player.id);
    if (target) {
      return {
        cls: 'action-nominate',
        label: `⚖️ Выставить №${player.seat}`,
        selected: false,
        blocked: false,
        run: () => runGameAction('nominate', { targetId: player.id }),
      };
    }
  }

  // 4. Ручное управление за ботов кликом прямо по карточке (только для хоста)
  if (amHost && game.botControlPrompt) {
    const bcp = game.botControlPrompt;
    if (bcp.action === 'bot_night') {
      const target = (bcp.targets || []).find((t) => t.id === player.id);
      if (target) {
        if (target.blocked) {
          return {
            cls: 'action-blocked',
            label: '🚫 Блок (бот)',
            selected: false,
            blocked: true,
            run: null,
          };
        }
        const meta =
          bcp.nightRole === 'mafia'
            ? { cls: 'action-kill', label: '🔫 Убить (бот)' }
            : bcp.nightRole === 'sheriff'
              ? { cls: 'action-check', label: '🕵️ Проверить (бот)' }
              : { cls: 'action-heal', label: '💉 Вылечить (бот)' };
        return {
          ...meta,
          selected: false,
          blocked: false,
          run: () =>
            runGameAction('night-action', {
              asBotId: bcp.botId,
              targetId: player.id,
              confirm: true,
            }),
        };
      }
    } else if ((bcp.action === 'bot_speech' && bcp.canNominate) || bcp.action === 'bot_nominate_prompt') {
      const target = (bcp.targets || []).find((t) => t.id === player.id);
      if (target) {
        return {
          cls: 'action-nominate',
          label: `⚖️ Выставить (бот №${bcp.seat})`,
          selected: false,
          blocked: false,
          run: () => runGameAction('nominate', { asBotId: bcp.botId, targetId: player.id }),
        };
      }
    } else if (bcp.action === 'bot_vote' && bcp.candidateId === player.id && bcp.bots?.length > 0) {
      const nextBot = bcp.bots[0];
      return {
        cls: 'action-vote',
        label: `🗳️ Голос бота №${nextBot.seat}`,
        selected: false,
        blocked: false,
        run: () => runGameAction('vote', { asBotId: nextBot.id, vote: true }),
      };
    }
  }

  return null;
}

function renderRoleSecretCard(game) {
  if (!game || !game.active || !game.myRole) {
    els.myRolePillBtn.classList.add('hidden');
    els.roleSecretCard.classList.add('hidden');
    return;
  }

  const roleCode = game.myRole.role;
  const roleLabel = game.myRole.label;

  els.myRolePillBtn.classList.remove('hidden');
  els.myRolePillBtn.textContent = state.roleBlurred ? '🎭 Роль скрыта' : `🎭 ${roleLabel}`;

  els.roleSecretCard.classList.remove('hidden');
  els.roleSecretTitle.textContent = `🎭 Ваша роль: ${state.roleBlurred ? '•••' : roleLabel}`;
  els.toggleRoleBlurBtn.textContent = state.roleBlurred ? 'Показать' : 'Скрыть';
  els.roleSecretBody.classList.toggle('is-hidden-role', state.roleBlurred);

  els.roleSecretBody.innerHTML = '';

  const introDiv = document.createElement('div');
  const roleStrong = document.createElement('strong');
  roleStrong.textContent = roleLabel;
  introDiv.append(roleStrong, document.createTextNode(` — ${ROLE_DESCRIPTIONS[roleCode] || ''}`));
  els.roleSecretBody.appendChild(introDiv);

  if (Array.isArray(game.mafiaTeam) && game.mafiaTeam.length > 0) {
    const teamDiv = document.createElement('div');
    teamDiv.style.marginTop = '6px';
    teamDiv.style.color = '#fca5a5';
    const lbl = document.createElement('strong');
    lbl.textContent = 'Команда мафии: ';
    const teamText = game.mafiaTeam
      .map((m) => `№${m.seat} ${m.name} (${m.label})`)
      .join(', ');
    teamDiv.append(lbl, document.createTextNode(teamText));
    els.roleSecretBody.appendChild(teamDiv);
  }

  if (roleCode === 'sheriff') {
    const checksWrap = document.createElement('div');
    checksWrap.style.marginTop = '6px';
    if (Array.isArray(game.sheriffChecks) && game.sheriffChecks.length > 0) {
      const hdr = document.createElement('strong');
      hdr.textContent = 'Проверки шерифа:';
      checksWrap.appendChild(hdr);
      for (const c of game.sheriffChecks) {
        const row = document.createElement('div');
        const verdict = document.createElement('strong');
        verdict.style.color = c.isMafia ? '#fda4af' : '#86efac';
        verdict.textContent = c.isMafia ? 'МАФИЯ' : 'МИРНЫЙ';
        row.append(
          document.createTextNode(`Ночь ${c.night}: Игрок №${c.seat} (${c.name}) — `),
          verdict
        );
        checksWrap.appendChild(row);
      }
    } else {
      checksWrap.style.color = '#cbd5e1';
      checksWrap.textContent = 'Проверок пока нет.';
    }
    els.roleSecretBody.appendChild(checksWrap);
  }

  const isMafia = roleCode === 'mafia' || roleCode === 'don';
  els.mafiaChatWrap.classList.toggle('hidden', !isMafia);
  if (isMafia) {
    const msgs = Array.isArray(game.mafiaMessages) ? game.mafiaMessages : [];
    const stickBottom =
      els.mafiaChatMessages.scrollHeight - els.mafiaChatMessages.scrollTop - els.mafiaChatMessages.clientHeight < 36;
    els.mafiaChatMessages.innerHTML = '';
    for (const m of msgs) {
      const row = document.createElement('div');
      row.textContent = `№${m.seat} ${m.author}: ${m.text}`;
      els.mafiaChatMessages.appendChild(row);
    }
    if (stickBottom) {
      els.mafiaChatMessages.scrollTop = els.mafiaChatMessages.scrollHeight;
    }
  }
}

function renderCornerRoleWidget(game) {
  if (!game || !game.active || !game.myRole) {
    els.cornerRoleWidget.classList.add('hidden');
    return;
  }
  const roleCode = game.myRole.role;
  const roleLabel = game.myRole.label;
  els.cornerRoleWidget.className = `corner-role-widget role-${roleCode}${state.roleBlurred ? ' is-blurred' : ''}`;
  els.cornerRoleIcon.textContent = ROLE_ICONS[roleCode] || '🎭';
  els.cornerRoleName.textContent = roleLabel;
  els.cornerRoleToggleBtn.textContent = state.roleBlurred ? '🙈' : '👁️';
}

function renderRoleRevealModal(game) {
  const showModal = Boolean(
    game &&
      game.active &&
      game.phase === 'ROLE_REVEAL' &&
      game.myRole &&
      !game.roleAcceptProgress?.viewerAccepted
  );

  els.roleRevealModal.classList.toggle('hidden', !showModal);
  if (!showModal) return;

  const roleCode = game.myRole.role;
  const roleLabel = game.myRole.label;
  els.roleRevealCard.className = `role-reveal-card role-${roleCode}`;
  els.roleRevealEmblem.textContent = ROLE_ICONS[roleCode] || '🎭';
  els.roleRevealName.textContent = roleLabel;
  els.roleRevealDesc.textContent = ROLE_DESCRIPTIONS[roleCode] || '';

  if (Array.isArray(game.mafiaTeam) && game.mafiaTeam.length > 0) {
    const teamText = game.mafiaTeam.map((m) => `№${m.seat} ${m.name} (${m.label})`).join(', ');
    els.roleRevealTeam.textContent = `Ваша команда мафии: ${teamText}`;
    els.roleRevealTeam.classList.remove('hidden');
  } else {
    els.roleRevealTeam.classList.add('hidden');
  }

  const prog = game.roleAcceptProgress || { accepted: 0, total: 0 };
  els.roleRevealProgress.textContent = `Приняли роль: ${prog.accepted} / ${prog.total} — круг начнётся, когда все подтвердят`;
  els.acceptRoleBtn.disabled = Boolean(game.paused);
}

function buildBotControlSection(bcp) {
  if (!bcp) return null;
  const sec = document.createElement('div');
  sec.className = 'action-bar-section';

  const title = document.createElement('div');
  title.className = 'action-bar-title';
  const tag = document.createElement('span');
  tag.className = 'action-bar-bot-tag';
  tag.textContent = '🎮 ЗА БОТОВ';
  title.appendChild(tag);

  const wrap = document.createElement('div');
  wrap.className = 'action-bar-buttons';

  if (bcp.action === 'bot_accept_roles') {
    title.appendChild(document.createTextNode(`Подтвердите роли ботов (${bcp.bots.length})`));
    const allBtn = document.createElement('button');
    allBtn.type = 'button';
    allBtn.className = 'btn btn-primary btn-sm';
    allBtn.textContent = `✓ Принять за всех ботов (${bcp.bots.length})`;
    allBtn.addEventListener('click', () => runGameAction('accept-all-bots'));
    wrap.appendChild(allBtn);

    for (const b of bcp.bots) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'target-num-btn';
      btn.textContent = `№${b.seat} ${b.name} (${b.roleLabel})`;
      btn.title = 'Нажмите, чтобы принять роль за этого бота';
      btn.addEventListener('click', () => runGameAction('accept-role', { asBotId: b.id }));
      wrap.appendChild(btn);
    }
  } else if (bcp.action === 'bot_speech') {
    title.appendChild(document.createTextNode(`Ход бота №${bcp.seat} (${bcp.name})`));
    if (bcp.canNominate && bcp.targets.length > 0) {
      const nomLbl = document.createElement('span');
      nomLbl.style.fontSize = '0.78rem';
      nomLbl.style.color = '#cbd5e1';
      nomLbl.textContent = 'Выставить:';
      wrap.appendChild(nomLbl);
      for (const t of bcp.targets) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'target-num-btn';
        btn.textContent = `№${t.seat}`;
        btn.addEventListener('click', () =>
          runGameAction('nominate', { asBotId: bcp.botId, targetId: t.id })
        );
        wrap.appendChild(btn);
      }
    }
    const endBtn = document.createElement('button');
    endBtn.type = 'button';
    endBtn.className = 'btn btn-primary btn-sm';
    endBtn.textContent = `⏭ Закончить речь за №${bcp.seat}`;
    endBtn.addEventListener('click', () => runGameAction('end-speech', { asBotId: bcp.botId }));
    wrap.appendChild(endBtn);
  } else if (bcp.action === 'bot_nominate_prompt') {
    title.appendChild(document.createTextNode(`№${bcp.seat} (${bcp.name}): Кого выставить?`));
    for (const t of bcp.targets || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'target-num-btn';
      btn.textContent = `№${t.seat} ${t.name}`;
      btn.addEventListener('click', () =>
        runGameAction('nominate', { asBotId: bcp.botId, targetId: t.id })
      );
      wrap.appendChild(btn);
    }
    const absBtn = document.createElement('button');
    absBtn.type = 'button';
    absBtn.className = 'btn btn-secondary btn-sm';
    absBtn.textContent = 'Воздержаться';
    absBtn.addEventListener('click', () =>
      runGameAction('nominate', { asBotId: bcp.botId, abstain: true })
    );
    wrap.appendChild(absBtn);
  } else if (bcp.action === 'bot_night') {
    const roleLabel =
      bcp.nightRole === 'mafia'
        ? 'Мафии (бот)'
        : bcp.nightRole === 'sheriff'
          ? `Шерифа №${bcp.seat}`
          : `Доктора №${bcp.seat}`;
    title.appendChild(document.createTextNode(`Ночной выбор за ${roleLabel}`));
    for (const t of bcp.targets || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'target-num-btn';
      let lbl = `№${t.seat} ${t.name}`;
      if (t.isMafia) lbl += ' (маф)';
      if (t.blocked) {
        btn.disabled = true;
        lbl += ' (блок)';
      }
      btn.textContent = lbl;
      btn.addEventListener('click', () =>
        runGameAction('night-action', { asBotId: bcp.botId, targetId: t.id, confirm: true })
      );
      wrap.appendChild(btn);
    }
  } else if (bcp.action === 'bot_vote') {
    title.appendChild(document.createTextNode(`Голоса ботов за игрока №${bcp.candidateSeat}`));
    const allVoteBtn = document.createElement('button');
    allVoteBtn.type = 'button';
    allVoteBtn.className = 'btn btn-primary btn-xs';
    allVoteBtn.textContent = `🗳️ Все боты ЗА №${bcp.candidateSeat}`;
    allVoteBtn.addEventListener('click', () => runGameAction('bot-bulk-vote', { vote: true }));

    const allPassBtn = document.createElement('button');
    allPassBtn.type = 'button';
    allPassBtn.className = 'btn btn-secondary btn-xs';
    allPassBtn.textContent = 'Все боты: Пас';
    allPassBtn.addEventListener('click', () => runGameAction('bot-bulk-vote', { pass: true }));

    wrap.append(allVoteBtn, allPassBtn);
    for (const b of bcp.bots) {
      const vBtn = document.createElement('button');
      vBtn.type = 'button';
      vBtn.className = 'target-num-btn';
      vBtn.textContent = `№${b.seat}: ЗА`;
      vBtn.addEventListener('click', () => runGameAction('vote', { asBotId: b.id, vote: true }));

      const pBtn = document.createElement('button');
      pBtn.type = 'button';
      pBtn.className = 'btn btn-secondary btn-xs';
      pBtn.textContent = `№${b.seat}: Пас`;
      pBtn.addEventListener('click', () => runGameAction('vote', { asBotId: b.id, pass: true }));
      wrap.append(vBtn, pBtn);
    }
  }

  sec.append(title, wrap);
  return sec;
}

function renderGameActionBar(game, amHost) {
  if (!game || !game.active) {
    state.lastActionBarSig = '';
    els.gameActionBar.classList.add('hidden');
    els.gameActionBar.innerHTML = '';
    return;
  }

  const sig = JSON.stringify({
    p: game.phase,
    paused: game.paused,
    lead: game.speakingLeadIn,
    sp: game.currentSpeakerId,
    acc: game.roleAcceptProgress,
    nom: game.nominationPrompt,
    night: game.nightPrompt,
    vote: game.votingPrompt,
    bot: game.botControlPrompt,
    win: game.winner,
    host: amHost,
  });

  if (sig === state.lastActionBarSig) return;
  state.lastActionBarSig = sig;
  els.gameActionBar.innerHTML = '';

  // 1. Пауза
  if (game.paused) {
    const sec = document.createElement('div');
    sec.className = 'action-bar-section';
    const title = document.createElement('div');
    title.className = 'action-bar-title';
    title.textContent = '⏸ Игра на паузе — таймер и бот-ведущий остановлены';
    sec.appendChild(title);

    if (amHost) {
      const wrap = document.createElement('div');
      wrap.className = 'action-bar-buttons';
      const resumeBtn = document.createElement('button');
      resumeBtn.className = 'btn btn-primary btn-sm';
      resumeBtn.textContent = '▶ Продолжить игру';
      resumeBtn.addEventListener('click', () => runGameAction('pause'));
      wrap.appendChild(resumeBtn);
      sec.appendChild(wrap);
    }
    els.gameActionBar.appendChild(sec);
    els.gameActionBar.classList.remove('hidden');
    return;
  }

  // 2. Конец игры
  if (game.phase === 'GAME_OVER') {
    const sec = document.createElement('div');
    sec.className = 'action-bar-section';
    const title = document.createElement('div');
    title.className = 'action-bar-title';
    title.textContent = `🏆 ${game.winnerText || 'Партия завершена'}`;
    sec.appendChild(title);

    if (amHost) {
      const wrap = document.createElement('div');
      wrap.className = 'action-bar-buttons';
      const backBtn = document.createElement('button');
      backBtn.className = 'btn btn-primary btn-sm';
      backBtn.textContent = '🔄 Вернуться в лобби';
      backBtn.addEventListener('click', () => runGameAction('stop'));
      wrap.appendChild(backBtn);
      sec.appendChild(wrap);
    }
    els.gameActionBar.appendChild(sec);
    els.gameActionBar.classList.remove('hidden');
    return;
  }

  let hasAnySection = false;

  // 3. Ожидание принятия ролей всеми игроками
  if (game.phase === 'ROLE_REVEAL' && game.roleAcceptProgress?.viewerAccepted) {
    const prog = game.roleAcceptProgress;
    const sec = document.createElement('div');
    sec.className = 'action-bar-section';
    const title = document.createElement('div');
    title.className = 'action-bar-title';
    title.textContent = `✓ Вы приняли роль · Ожидаем остальных игроков: ${prog.accepted} / ${prog.total}`;
    sec.appendChild(title);
    els.gameActionBar.appendChild(sec);
    hasAnySection = true;
  }

  // 4. Ночное действие игрока (видно ТОЛЬКО живой активной роли)
  if (game.nightPrompt) {
    const np = game.nightPrompt;
    const sec = document.createElement('div');
    sec.className = 'action-bar-section';
    const title = document.createElement('div');
    title.className = 'action-bar-title';
    title.textContent = `🌙 ${np.title}`;
    sec.appendChild(title);

    const wrap = document.createElement('div');
    wrap.className = 'action-bar-buttons';

    const myVoteTargetId = np.mafiaVotes ? np.mafiaVotes[state.playerId] : null;
    const voteCounts = {};
    if (np.mafiaVotes) {
      for (const tid of Object.values(np.mafiaVotes)) {
        voteCounts[tid] = (voteCounts[tid] || 0) + 1;
      }
    }

    for (const t of np.targets || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'target-num-btn';
      if (myVoteTargetId === t.id) btn.classList.add('is-selected');
      let label = `№${t.seat} ${t.name}`;
      if (t.isMafia) label += ' (маф)';
      if (voteCounts[t.id]) label += ` · ${voteCounts[t.id]}`;
      if (t.blocked) {
        btn.disabled = true;
        btn.title = 'Нельзя лечить две ночи подряд';
        label += ' (блок)';
      }
      btn.textContent = label;
      btn.addEventListener('click', () => runGameAction('night-action', { targetId: t.id }));
      wrap.appendChild(btn);
    }

    if (np.canConfirmAsDon && myVoteTargetId) {
      const confirmBtn = document.createElement('button');
      confirmBtn.type = 'button';
      confirmBtn.className = 'btn btn-primary btn-sm';
      confirmBtn.textContent = '✓ Утвердить выстрел (Дон)';
      confirmBtn.addEventListener('click', () =>
        runGameAction('night-action', { targetId: myVoteTargetId, confirm: true })
      );
      wrap.appendChild(confirmBtn);
    }

    sec.appendChild(wrap);
    els.gameActionBar.appendChild(sec);
    hasAnySection = true;
  }

  // 5. Голосование игрока (скрыто для самого кандидата и для уже проголосовавших!)
  if (game.votingPrompt && game.votingPrompt.canVote) {
    const vp = game.votingPrompt;
    const sec = document.createElement('div');
    sec.className = 'action-bar-section';
    const title = document.createElement('div');
    title.className = 'action-bar-title';
    title.textContent = `🗳️ Кто голосует за игрока ${vp.candidateSeat}?`;
    sec.appendChild(title);

    const wrap = document.createElement('div');
    wrap.className = 'action-bar-buttons';

    const voteBtn = document.createElement('button');
    voteBtn.type = 'button';
    voteBtn.className = 'btn btn-primary btn-sm';
    voteBtn.textContent = `🗳️ Проголосовать за №${vp.candidateSeat}`;
    voteBtn.addEventListener('click', () => runGameAction('vote', { vote: true }));

    const passBtn = document.createElement('button');
    passBtn.type = 'button';
    passBtn.className = 'btn btn-secondary btn-sm';
    passBtn.textContent = 'Пропустить';
    passBtn.addEventListener('click', () => runGameAction('vote', { pass: true }));

    wrap.append(voteBtn, passBtn);
    sec.appendChild(wrap);
    els.gameActionBar.appendChild(sec);
    hasAnySection = true;
  }

  // 6. Вопрос «Кого вы хотите выставить?» после минуты
  if (game.nominationPrompt && game.nominationPrompt.isAfterMinute) {
    const sec = document.createElement('div');
    sec.className = 'action-bar-section';
    const title = document.createElement('div');
    title.className = 'action-bar-title';
    title.textContent = '⚖️ Кого вы хотите выставить?';
    sec.appendChild(title);

    const wrap = document.createElement('div');
    wrap.className = 'action-bar-buttons';

    for (const t of game.nominationPrompt.targets || []) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'target-num-btn';
      btn.textContent = `№${t.seat} ${t.name}`;
      btn.addEventListener('click', () => runGameAction('nominate', { targetId: t.id }));
      wrap.appendChild(btn);
    }

    const abstainBtn = document.createElement('button');
    abstainBtn.type = 'button';
    abstainBtn.className = 'btn btn-secondary btn-sm';
    abstainBtn.textContent = 'Воздержаться';
    abstainBtn.addEventListener('click', () => runGameAction('nominate', { abstain: true }));
    wrap.appendChild(abstainBtn);

    sec.appendChild(wrap);
    els.gameActionBar.appendChild(sec);
    hasAnySection = true;
  }

  // 7. Текущая речь игрока (День / Оправдательная / Прощальная)
  const isMySpeech =
    game.currentSpeakerId === state.playerId &&
    (game.phase === 'DAY_SPEECH' || game.phase === 'DEFENSE_SPEECH' || game.phase === 'LAST_WORD');
  if (isMySpeech) {
    const sec = document.createElement('div');
    sec.className = 'action-bar-section';
    const title = document.createElement('div');
    title.className = 'action-bar-title';
    if (game.speakingLeadIn) {
      title.textContent = '🎙️ Ведущий объявляет ваш ход — время пойдёт сразу после его фразы…';
    } else if (game.phase === 'LAST_WORD') {
      title.textContent = '🕯️ Ваша прощальная речь (30 сек)';
    } else if (game.phase === 'DEFENSE_SPEECH') {
      title.textContent = '🛡️ Ваша оправдательная речь (30 сек)';
    } else {
      title.textContent = '🎙️ Ваша минута — микрофон включён';
    }
    sec.appendChild(title);

    const wrap = document.createElement('div');
    wrap.className = 'action-bar-buttons';

    if (game.nominationPrompt && !game.nominationPrompt.isAfterMinute && game.nominationPrompt.targets.length > 0) {
      const nomLbl = document.createElement('span');
      nomLbl.style.fontSize = '0.78rem';
      nomLbl.style.color = '#cbd5e1';
      nomLbl.textContent = 'Выставить:';
      wrap.appendChild(nomLbl);

      for (const t of game.nominationPrompt.targets) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'target-num-btn';
        btn.textContent = `№${t.seat}`;
        btn.title = `Выставить игрока №${t.seat} (${t.name})`;
        btn.addEventListener('click', () => runGameAction('nominate', { targetId: t.id }));
        wrap.appendChild(btn);
      }
    }

    const endBtn = document.createElement('button');
    endBtn.type = 'button';
    endBtn.className = 'btn btn-primary btn-sm';
    endBtn.textContent = '⏭ Закончить речь';
    endBtn.addEventListener('click', () => runGameAction('end-speech'));
    wrap.appendChild(endBtn);

    sec.appendChild(wrap);
    els.gameActionBar.appendChild(sec);
    hasAnySection = true;
  }

  // 8. Панель ручного управления за ботов (только для хоста, если включён режим ручного управления)
  if (amHost && game.botControlPrompt) {
    const botSec = buildBotControlSection(game.botControlPrompt);
    if (botSec) {
      els.gameActionBar.appendChild(botSec);
      hasAnySection = true;
    }
  }

  els.gameActionBar.classList.toggle('hidden', !hasAnySection);
}

function renderGameUI(room) {
  const game = room.game;
  const amHost = room.hostId === state.playerId;

  if (game && game.serverNow) {
    state.phaseClockOffsetMs = game.serverNow - Date.now();
  }

  // Bot Banner
  if (game && game.active) {
    els.botBanner.classList.remove('hidden');
    els.botBanner.classList.toggle('is-night', Boolean(game.mediaPolicy?.nightMode));
    els.phaseBadge.textContent = getPhaseDisplayLabel(game);
    els.pausedBadge.classList.toggle('hidden', !game.paused);
    els.botSpeechText.textContent = game.lastBotText || '';
  } else {
    els.botBanner.classList.add('hidden');
  }

  // Host Panel Setup / Active Controls + Bot Mode Toggle
  if (amHost) {
    const inProgress = Boolean(game && game.active && game.phase !== 'GAME_OVER');
    els.hostLobbySetup.classList.toggle('hidden', inProgress);
    els.hostActiveControls.classList.toggle('hidden', !inProgress);

    if (game && game.settings) {
      els.hostMafiaCountSelect.value = String(game.settings.mafiaCount ?? 'auto');
      els.hostSheriffToggle.checked = Boolean(game.settings.enableSheriff);
      els.hostDoctorToggle.checked = Boolean(game.settings.enableDoctor);
    }

    const botCount = room.players.filter((p) => p.isBot).length;
    els.botsCountLabel.textContent = `Ботов: ${botCount}`;
    els.removeBotBtn.disabled = botCount === 0;
    els.addBotBtn.disabled = room.players.length >= room.maxPlayers;
    els.startGameBtn.disabled = room.players.length < 2;

    els.hostBotModeRow.classList.toggle('hidden', botCount === 0);
    const manualBots = Boolean(game?.settings?.manualBotControl);
    els.toggleBotModeBtn.textContent = manualBots
      ? '🎮 Боты: Управляю вручную (нажать для Авто)'
      : '🤖 Боты: Авто (нажать, чтобы управлять за них)';
    els.toggleBotModeBtn.classList.toggle('btn-manual-bots', manualBots);

    els.pauseGameBtn.textContent = game?.paused ? '▶ Продолжить' : '⏸ Пауза';
    els.pauseGameBtn.classList.toggle('btn-primary', Boolean(game?.paused));
    els.pauseGameBtn.classList.toggle('btn-secondary', !game?.paused);
  }

  if (!canReorderSeats() && state.swapSourceId) {
    state.swapSourceId = null;
  }

  syncRoomMoodAndSplash(game);
  renderRoleSecretCard(game);
  renderCornerRoleWidget(game);
  renderRoleRevealModal(game);
  renderVoteResultsPanel(game);
  renderSheriffCheckModal(game);
  renderGameActionBar(game, amHost);
  updatePhaseTimerDisplay();
  enforceGameMediaPolicy(game);
}

// ---------- Stage Cards ----------
function updatePeerCardRtcBadge(playerId, rtcState, restartCount = 0, relayActive = false) {
  const card = cardsById.get(playerId);
  if (!card || !card.rtcPill) return;
  const wsOpen = Boolean(state.ws && state.ws.readyState === WebSocket.OPEN);
  const isWarn = rtcState === 'failed' || restartCount >= 2;
  const isOk = rtcState === 'connected' || (relayActive && !isWarn);
  let text = 'Связь…';
  let color = '#cbd5e1';
  if (rtcState === 'connected') {
    text = 'P2P ✓';
    color = '#86efac';
  } else if (relayActive && wsOpen) {
    text = 'Реле ✓';
    color = '#7dd3fc';
  } else if (rtcState === 'failed' || restartCount >= 3) {
    text = 'Связь…';
    color = '#fda4af';
  }
  const badgeKey = `${text}|${color}|${isWarn ? 1 : 0}|${isOk ? 1 : 0}`;
  if (card.rtcPill._badgeKey === badgeKey) return;
  card.rtcPill._badgeKey = badgeKey;
  card.rtcPill.classList.toggle('is-rtc-warn', isWarn);
  card.rtcPill.classList.toggle('is-rtc-ok', isOk);
  card.rtcPill.textContent = text;
  card.rtcPill.style.color = color;
}

const SVG_MIC_ON =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="2" width="6" height="11" rx="3"/><path d="M5 10a7 7 0 0 0 14 0"/><line x1="12" y1="17" x2="12" y2="22"/></svg>';
const SVG_MIC_OFF =
  '<svg viewBox="0 0 24 24" width="13" height="13" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><line x1="2" y1="2" x2="22" y2="22"/><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><line x1="12" y1="19" x2="12" y2="22"/></svg>';

function setCardMicBadgeState(card, micActive) {
  if (!card || !card.micBadge) return;
  const muted = !micActive;
  if (card.micBadge._mutedState !== muted) {
    card.micBadge._mutedState = muted;
    card.micBadge.innerHTML = muted ? SVG_MIC_OFF : SVG_MIC_ON;
    card.micBadge.title = muted ? 'Микрофон выключен' : 'Микрофон включён';
    card.micBadge.setAttribute('aria-label', muted ? 'Микрофон выключен' : 'Микрофон включён');
  }
  card.micBadge.classList.toggle('is-muted', muted);
  card.root.classList.toggle('is-mic-muted', muted);
}

function resumeVisibleVideos() {
  const myCard = cardsById.get(state.playerId);
  if (myCard && myCard.videoEl && myCard.videoEl.srcObject && myCard.videoEl.paused) {
    myCard.videoEl.play().catch(() => {});
  }
  for (const p of state.room?.players || []) {
    if (p.id === state.playerId || p.isBot) continue;
    const card = cardsById.get(p.id);
    if (card && card.videoEl && card.videoEl.srcObject && card.videoEl.paused) {
      card.videoEl.play().catch(() => {});
    }
    syncRemoteCardVideo(p.id);
  }
}

function isNativeFullscreen() {
  return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
}

function isTrueFullscreenActive() {
  return isNativeFullscreen() || state.pseudoFullscreen;
}

function syncFullscreenButtonUI() {
  const active = isTrueFullscreenActive();
  const pseudoActive = state.pseudoFullscreen && !isNativeFullscreen();
  if (els.nativeFullscreenBtn) {
    els.nativeFullscreenBtn.textContent = active ? '✕ Свернуть' : '⛶ Весь экран';
    els.nativeFullscreenBtn.title = active ? 'Выйти из полноэкранного режима' : 'Развернуть на весь экран (ПК и телефон)';
  }
  if (els.stageViewport) {
    els.stageViewport.classList.toggle('is-pseudo-fullscreen', pseudoActive);
  }
  document.body.classList.toggle('has-pseudo-fullscreen', pseudoActive);
}

async function exitTrueFullscreen() {
  state.pseudoFullscreen = false;
  if (isNativeFullscreen()) {
    try {
      if (document.exitFullscreen) await document.exitFullscreen();
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    } catch {}
  }
  syncFullscreenButtonUI();
}

async function toggleTrueFullscreen() {
  if (isTrueFullscreenActive()) {
    await exitTrueFullscreen();
    resumeVisibleVideos();
    return;
  }
  const el = els.stageViewport;
  if (!el || !state.pinnedPlayerId) return;
  const req = el.requestFullscreen || el.webkitRequestFullscreen;
  const nativeAllowed =
    typeof req === 'function' &&
    document.fullscreenEnabled !== false &&
    document.webkitFullscreenEnabled !== false;
  if (nativeAllowed) {
    try {
      await Promise.race([
        Promise.resolve(req.call(el)),
        new Promise((resolve) => setTimeout(resolve, 250)),
      ]);
    } catch {
      // Фолбэк для iOS / Safari / WebView, где Fullscreen API ограничен на контейнерах
    }
  }
  if (!state.pinnedPlayerId) {
    await exitTrueFullscreen();
    return;
  }
  if (!isNativeFullscreen()) {
    state.pseudoFullscreen = true;
  }
  syncFullscreenButtonUI();
  resumeVisibleVideos();
}

function syncFocusScreenAudioUI(focusedPlayer) {
  if (!els.focusScreenAudioWrap) return;
  const show = Boolean(
    focusedPlayer &&
      focusedPlayer.id !== state.playerId &&
      focusedPlayer.screenOn &&
      focusedPlayer.screenAudioOn
  );
  els.focusScreenAudioWrap.classList.toggle('hidden', !show);
  if (!show) return;
  const peer = peers.get(focusedPlayer.id);
  const volPct = Math.round(((peer?.screenVolume ?? 0.8) * 100));
  const muted = Boolean(peer?.screenMuted);
  if (els.focusScreenMuteBtn) {
    els.focusScreenMuteBtn.textContent = muted || volPct === 0 ? '🔇' : '🔊';
  }
  if (els.focusScreenVolRange && document.activeElement !== els.focusScreenVolRange) {
    els.focusScreenVolRange.value = String(volPct);
  }
}

function exitFocusMode() {
  closeAllCardVolPopovers();
  if (isTrueFullscreenActive()) {
    exitTrueFullscreen();
  }
  if (!state.pinnedPlayerId) return;
  state.pinnedPlayerId = null;
  renderRoom();
  resumeVisibleVideos();
}

function togglePinPlayer(playerId) {
  closeAllCardVolPopovers();
  if (state.pinnedPlayerId === playerId) {
    exitFocusMode();
    return;
  }
  state.pinnedPlayerId = playerId;
  renderRoom();
  resumeVisibleVideos();
}

function createCardElements(player) {
  const isMe = player.id === state.playerId;
  const isBot = Boolean(player.isBot);

  const root = document.createElement('div');
  root.className = `peer-card${isBot ? ' is-bot' : ''}`;
  root.dataset.playerId = player.id;

  const videoEl = document.createElement('video');
  videoEl.className = `peer-video${isMe && media.mirrorSelf ? ' is-mirrored' : ''}`;
  videoEl.autoplay = true;
  videoEl.playsInline = true;
  videoEl.muted = true;
  videoEl.setAttribute('autoplay', '');
  videoEl.setAttribute('playsinline', '');
  videoEl.setAttribute('webkit-playsinline', '');
  videoEl.setAttribute('muted', '');
  if (!isMe && !isBot) {
    const onVideoReady = () => {
      if (videoEl.paused) videoEl.play().catch(() => {});
      syncRemoteCardVideo(player.id);
    };
    videoEl.addEventListener('loadedmetadata', onVideoReady);
    videoEl.addEventListener('loadeddata', onVideoReady);
    videoEl.addEventListener('playing', onVideoReady);
    videoEl.addEventListener('resize', onVideoReady);
  }

  let relayImgEl = null;
  if (!isMe && !isBot) {
    relayImgEl = document.createElement('img');
    relayImgEl.className = 'peer-relay-img';
    relayImgEl.alt = '';
  }

  const avatarStage = document.createElement('div');
  avatarStage.className = 'peer-avatar-stage';
  const avatarCircle = document.createElement('div');
  avatarCircle.className = 'peer-avatar-circle';
  avatarStage.appendChild(avatarCircle);

  // Нуарные заглушки для ночи и выбывания
  const nightOverlay = document.createElement('div');
  nightOverlay.className = 'peer-overlay-img peer-night-overlay';
  const nightLbl = document.createElement('span');
  nightLbl.className = 'overlay-night-label';
  nightLbl.textContent = 'НОЧЬ';
  nightOverlay.appendChild(nightLbl);

  const eliminatedOverlay = document.createElement('div');
  eliminatedOverlay.className = 'peer-overlay-img peer-eliminated-overlay';
  const elimStamp = document.createElement('span');
  elimStamp.className = 'overlay-stamp';
  elimStamp.textContent = 'УБИТ';
  eliminatedOverlay.appendChild(elimStamp);

  // Интерактивный оверлей прямого действия по клику/тапу на карточке
  const actionOverlay = document.createElement('div');
  actionOverlay.className = 'card-action-overlay hidden';
  const actionPill = document.createElement('span');
  actionPill.className = 'card-action-pill';
  actionOverlay.appendChild(actionPill);

  const topBar = document.createElement('div');
  topBar.className = 'peer-top-bar';

  const topBadges = document.createElement('div');
  topBadges.className = 'peer-top-badges';

  const seatPill = document.createElement('span');
  seatPill.className = 'seat-corner-tag';

  const hostPill = document.createElement('span');
  hostPill.className = 'card-pill card-pill-host hidden';
  hostPill.textContent = '👑';
  hostPill.title = 'Хост комнаты';

  const botPill = document.createElement('span');
  botPill.className = `card-pill${isBot ? '' : ' hidden'}`;
  botPill.textContent = '🤖 Бот';

  const speakerPill = document.createElement('span');
  speakerPill.className = 'card-pill card-pill-speaker hidden';
  speakerPill.textContent = '🎙️ Говорит';

  const nominatedPill = document.createElement('span');
  nominatedPill.className = 'card-pill card-pill-nominated hidden';
  nominatedPill.textContent = 'Выставлен';

  const rolePill = document.createElement('span');
  rolePill.className = 'card-pill card-pill-role hidden';

  const screenPill = document.createElement('span');
  screenPill.className = 'card-pill card-pill-screen hidden';
  screenPill.textContent = '🖥️ Экран';

  const readyPill = document.createElement('span');
  readyPill.className = 'card-pill card-pill-ready hidden';
  readyPill.textContent = '✓';
  readyPill.title = 'Готов';

  let rtcPill = null;
  if (!isMe && !isBot) {
    rtcPill = document.createElement('span');
    rtcPill.className = 'card-pill card-pill-rtc';
    rtcPill.textContent = 'Связь…';
  }

  topBadges.append(seatPill, hostPill, botPill, speakerPill, nominatedPill, rolePill, screenPill, readyPill);
  if (rtcPill) topBadges.appendChild(rtcPill);

  const topActions = document.createElement('div');
  topActions.className = 'peer-top-actions';

  const swapBtn = document.createElement('button');
  swapBtn.className = 'card-action-btn hidden';
  swapBtn.title = 'Поменять место с другим игроком';
  swapBtn.textContent = '⇄';
  swapBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    handleSwapButtonClick(player.id);
  });
  topActions.appendChild(swapBtn);

  const pinBtn = document.createElement('button');
  pinBtn.className = 'card-action-btn';
  pinBtn.title = 'Развернуть на весь экран';
  pinBtn.textContent = '⛶';
  pinBtn.addEventListener('click', (ev) => {
    ev.stopPropagation();
    togglePinPlayer(player.id);
  });
  topActions.appendChild(pinBtn);

  root.addEventListener('click', (ev) => {
    if (ev.target && ev.target.closest('button, input, label, select, .peer-vol-control')) return;
    const cardRef = cardsById.get(player.id);
    if (cardRef && cardRef.currentAction) {
      if (cardRef.currentAction.blocked) {
        showToast('Нельзя лечить одного и того же игрока две ночи подряд.');
        return;
      }
      if (typeof cardRef.currentAction.run === 'function') {
        cardRef.currentAction.run();
      }
      return;
    }
    // Полноэкранный Focus Mode по клику на карточку/видео/демонстрацию экрана;
    // повторный клик плавно возвращает к общей сетке.
    togglePinPlayer(player.id);
  });

  // Drag-and-Drop перестановка мест для хоста
  root.addEventListener('dragstart', (ev) => {
    if (!canReorderSeats()) {
      ev.preventDefault();
      return;
    }
    state.dragSourceId = player.id;
    root.classList.add('is-dragging');
    try {
      ev.dataTransfer.effectAllowed = 'move';
      ev.dataTransfer.setData('text/plain', player.id);
    } catch {}
  });

  root.addEventListener('dragover', (ev) => {
    if (!canReorderSeats()) return;
    const srcId = state.dragSourceId;
    if (!srcId || srcId === player.id) return;
    ev.preventDefault();
    try { ev.dataTransfer.dropEffect = 'move'; } catch {}
    root.classList.add('is-drag-over');
  });

  root.addEventListener('dragleave', () => {
    root.classList.remove('is-drag-over');
  });

  root.addEventListener('drop', (ev) => {
    ev.preventDefault();
    root.classList.remove('is-drag-over');
    if (!canReorderSeats()) return;
    let srcId = state.dragSourceId;
    if (!srcId) {
      try { srcId = ev.dataTransfer.getData('text/plain'); } catch {}
    }
    state.dragSourceId = null;
    if (srcId && srcId !== player.id) {
      state.swapSourceId = null;
      runHostAction('swap-seats', { sourceId: srcId, targetId: player.id });
    }
  });

  root.addEventListener('dragend', () => {
    state.dragSourceId = null;
    root.classList.remove('is-dragging');
    for (const c of cardsById.values()) {
      c.root.classList.remove('is-drag-over');
    }
  });

  let makeHostBtn = null;
  let kickBtn = null;
  if (!isMe) {
    if (!isBot) {
      makeHostBtn = document.createElement('button');
      makeHostBtn.className = 'card-action-btn hidden';
      makeHostBtn.title = 'Передать права хоста';
      makeHostBtn.textContent = '👑';
      makeHostBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        runHostAction('transfer-host', { targetId: player.id });
      });
      topActions.appendChild(makeHostBtn);
    }

    kickBtn = document.createElement('button');
    kickBtn.className = 'card-action-btn danger hidden';
    kickBtn.title = isBot ? 'Убрать бота' : 'Исключить игрока';
    kickBtn.textContent = '✕';
    kickBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      runHostAction('kick', { targetId: player.id });
    });
    topActions.appendChild(kickBtn);
  }

  topBar.append(topBadges, topActions);

  const bottomBar = document.createElement('div');
  bottomBar.className = 'peer-bottom-bar';

  const namePill = document.createElement('div');
  namePill.className = 'peer-name-pill';
  const nameText = document.createElement('span');
  nameText.className = 'peer-name-text';
  namePill.appendChild(nameText);

  const mediaIcons = document.createElement('div');
  mediaIcons.className = 'peer-media-icons';

  let screenAudioWrap = null;
  let screenMuteBtn = null;
  let screenVolSlider = null;
  let volControl = null;
  let volBtn = null;
  let volPopover = null;
  let volSlider = null;
  let volPctBtn = null;
  let volPresetBtns = null;
  if (!isMe && !isBot) {
    screenAudioWrap = document.createElement('div');
    screenAudioWrap.className = 'peer-screen-audio-wrap hidden';
    screenAudioWrap.title = 'Звук демонстрации экрана (независимо от голоса)';

    screenMuteBtn = document.createElement('button');
    screenMuteBtn.type = 'button';
    screenMuteBtn.className = 'peer-screen-mute-btn';
    screenMuteBtn.textContent = '🔊';
    screenMuteBtn.title = 'Вкл/выкл звук демки';
    screenMuteBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const peer = peers.get(player.id);
      if (!peer) return;
      peer.screenMuted = !peer.screenMuted;
      applyPeerScreenAudioVolume(peer);
      screenMuteBtn.textContent = peer.screenMuted || peer.screenVolume === 0 ? '🔇' : '🔊';
      if (state.pinnedPlayerId === player.id) {
        const fp = state.room?.players.find((p) => p.id === player.id);
        syncFocusScreenAudioUI(fp);
      }
    });

    screenVolSlider = document.createElement('input');
    screenVolSlider.type = 'range';
    screenVolSlider.min = '0';
    screenVolSlider.max = '100';
    screenVolSlider.value = '80';
    screenVolSlider.className = 'peer-screen-vol-slider';
    screenVolSlider.addEventListener('click', (ev) => ev.stopPropagation());
    screenVolSlider.addEventListener('input', () => {
      const peer = peers.get(player.id);
      if (!peer) return;
      peer.screenVolume = Number(screenVolSlider.value) / 100;
      if (peer.screenVolume > 0 && peer.screenMuted) peer.screenMuted = false;
      applyPeerScreenAudioVolume(peer);
      screenMuteBtn.textContent = peer.screenMuted || peer.screenVolume === 0 ? '🔇' : '🔊';
      if (state.pinnedPlayerId === player.id) {
        const fp = state.room?.players.find((p) => p.id === player.id);
        syncFocusScreenAudioUI(fp);
      }
    });

    screenAudioWrap.append(screenMuteBtn, screenVolSlider);
    mediaIcons.appendChild(screenAudioWrap);

    // Индивидуальная громкость игрока (0%–300% через Web Audio API, сохраняется в localStorage)
    const initialVol = getSavedPeerVolume(player.id, player.name);

    volControl = document.createElement('div');
    volControl.className = 'peer-vol-control';
    volControl.addEventListener('click', (ev) => ev.stopPropagation());

    volBtn = document.createElement('button');
    volBtn.type = 'button';
    volBtn.className = 'peer-vol-btn';
    volBtn.title = 'Громкость игрока (0%–300%)';
    volBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      const willOpen = !volControl.classList.contains('is-vol-open');
      closeAllCardVolPopovers(willOpen ? player.id : null);
      volControl.classList.toggle('is-vol-open', willOpen);
      root.classList.toggle('has-vol-open', willOpen);
      if (willOpen) {
        positionPeerVolPopover(volBtn, volPopover);
      } else {
        resetPeerVolPopoverPosition(volPopover);
      }
    });

    volPopover = document.createElement('div');
    volPopover.className = 'peer-vol-popover';
    volPopover.addEventListener('click', (ev) => ev.stopPropagation());
    volPopover.addEventListener('pointerdown', (ev) => ev.stopPropagation());

    const volHead = document.createElement('div');
    volHead.className = 'peer-vol-popover-head';
    const volTitle = document.createElement('span');
    volTitle.textContent = 'Громкость';
    volPctBtn = document.createElement('button');
    volPctBtn.type = 'button';
    volPctBtn.className = 'peer-vol-pct-btn';
    volPctBtn.title = 'Нажмите, чтобы сбросить на 100%';
    volPctBtn.addEventListener('click', (ev) => {
      ev.stopPropagation();
      setPeerVolume(player.id, 1);
    });
    volHead.append(volTitle, volPctBtn);

    volSlider = document.createElement('input');
    volSlider.type = 'range';
    volSlider.min = '0';
    volSlider.max = '300';
    volSlider.step = '5';
    volSlider.value = String(Math.round(initialVol * 100));
    volSlider.className = 'peer-volume-slider';
    volSlider.addEventListener('click', (ev) => ev.stopPropagation());
    volSlider.addEventListener('input', () => {
      setPeerVolume(player.id, Number(volSlider.value) / 100, { fromSlider: true, immediate: false });
    });
    volSlider.addEventListener('change', () => {
      setPeerVolume(player.id, Number(volSlider.value) / 100, { fromSlider: true, immediate: true });
    });

    const volPresets = document.createElement('div');
    volPresets.className = 'peer-vol-presets';
    volPresetBtns = [];
    for (const preset of [
      { pct: 0, label: '🔇' },
      { pct: 100, label: '100%' },
      { pct: 200, label: '200%' },
      { pct: 300, label: '300%' },
    ]) {
      const pBtn = document.createElement('button');
      pBtn.type = 'button';
      pBtn.className = 'peer-vol-preset';
      pBtn.dataset.pct = String(preset.pct);
      pBtn.textContent = preset.label;
      pBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        setPeerVolume(player.id, preset.pct / 100);
      });
      volPresets.appendChild(pBtn);
      volPresetBtns.push(pBtn);
    }

    volPopover.append(volHead, volSlider, volPresets);
    volControl.append(volBtn, volPopover);
    mediaIcons.appendChild(volControl);
  }

  const micBadge = document.createElement('span');
  micBadge.className = 'media-badge media-badge-mic';

  const camBadge = document.createElement('span');
  camBadge.className = 'media-badge media-badge-cam';

  if (!isBot) {
    mediaIcons.append(micBadge, camBadge);
  }
  bottomBar.append(namePill, mediaIcons);

  root.append(videoEl);
  if (relayImgEl) root.append(relayImgEl);
  root.append(avatarStage, nightOverlay, eliminatedOverlay, actionOverlay, topBar, bottomBar);

  return {
    id: player.id,
    isBot,
    root,
    videoEl,
    relayImgEl,
    activeRelayUrl: null,
    pendingRelayUrl: null,
    lastRelayUrl: null,
    hasRelayFrame: false,
    avatarCircle,
    elimStamp,
    actionOverlay,
    actionPill,
    currentAction: null,
    seatPill,
    hostPill,
    botPill,
    speakerPill,
    nominatedPill,
    rolePill,
    screenPill,
    readyPill,
    rtcPill,
    swapBtn,
    pinBtn,
    makeHostBtn,
    kickBtn,
    nameText,
    micBadge,
    camBadge,
    screenAudioWrap,
    screenMuteBtn,
    screenVolSlider,
    volControl,
    volBtn,
    volPopover,
    volSlider,
    volPctBtn,
    volPresetBtns,
  };
}

function resetPeerVolPopoverPosition(volPopover) {
  if (!volPopover) return;
  volPopover.style.position = '';
  volPopover.style.left = '';
  volPopover.style.top = '';
  volPopover.style.right = '';
  volPopover.style.bottom = '';
}

function positionPeerVolPopover(volBtn, volPopover) {
  if (!volBtn || !volPopover) return;
  resetPeerVolPopoverPosition(volPopover);
  const btnRect = volBtn.getBoundingClientRect();
  const popRect = volPopover.getBoundingClientRect();
  // Используем нетрансформированные offsetWidth/offsetHeight (защита от scale(0.96) в popoverFadeIn)
  const popW = volPopover.offsetWidth || popRect.width || 184;
  const popH = volPopover.offsetHeight || popRect.height || 112;
  const pad = 8;
  const vw = window.innerWidth || document.documentElement.clientWidth || 360;
  const vh = window.innerHeight || document.documentElement.clientHeight || 640;

  let left = btnRect.right - popW;
  left = Math.max(pad, Math.min(vw - popW - pad, left));

  let top = btnRect.top - popH - 7;
  if (top < pad) {
    top = btnRect.bottom + 7;
  }
  top = Math.max(pad, Math.min(vh - popH - pad, top));

  volPopover.style.position = 'fixed';
  volPopover.style.left = `${Math.round(left)}px`;
  volPopover.style.top = `${Math.round(top)}px`;
  volPopover.style.right = 'auto';
  volPopover.style.bottom = 'auto';
}

function closeAllCardVolPopovers(exceptPlayerId = null) {
  for (const [id, c] of cardsById.entries()) {
    if (id === exceptPlayerId) continue;
    if (c.volControl) c.volControl.classList.remove('is-vol-open');
    if (c.volPopover) resetPeerVolPopoverPosition(c.volPopover);
    c.root.classList.remove('has-vol-open');
  }
}

function syncCardVolumeUI(card, volFloat, { forceSlider = false } = {}) {
  if (!card || !card.volBtn || !card.volSlider) return;
  const pct = Math.max(0, Math.min(300, Math.round(clampPeerVolume(volFloat, 1) * 100)));
  const isMuted = pct === 0;
  const isMaxBoost = pct > 200;
  const isBoosted = pct > 100 && !isMaxBoost;

  if (isMuted) {
    card.volBtn.textContent = '🔇';
  } else if (pct === 100) {
    card.volBtn.textContent = '🔊';
  } else {
    card.volBtn.textContent = `${pct < 100 ? '🔉' : '🔊'} ${pct}%`;
  }
  card.volBtn.classList.toggle('is-muted-vol', isMuted);
  card.volBtn.classList.toggle('is-boosted', isBoosted);
  card.volBtn.classList.toggle('is-max-boost', isMaxBoost);

  if (card.volPctBtn) {
    card.volPctBtn.textContent = `${pct}%`;
    card.volPctBtn.classList.toggle('is-boosted', isBoosted);
    card.volPctBtn.classList.toggle('is-max-boost', isMaxBoost);
  }
  if (forceSlider || document.activeElement !== card.volSlider) {
    card.volSlider.value = String(pct);
  }
  card.volSlider.classList.toggle('is-boosted', isBoosted);
  card.volSlider.classList.toggle('is-max-boost', isMaxBoost);

  if (Array.isArray(card.volPresetBtns)) {
    for (const btn of card.volPresetBtns) {
      btn.classList.toggle('is-active', Number(btn.dataset.pct) === pct);
    }
  }
}

// Обновляет громкость одного игрока напрямую в Web Audio GainNode (0–300%) без перерисовки сетки!
function setPeerVolume(playerId, nextVolFloat, { fromSlider = false, immediate = true } = {}) {
  const playerObj = state.room?.players.find((p) => p.id === playerId);
  const clamped = savePeerVolumePref(playerId, playerObj?.name || '', nextVolFloat, { immediate });
  const peer = peers.get(playerId);
  if (peer) {
    peer.volume = clamped;
    peer.volumeManuallySet = true;
    if (playerObj?.name) peer.volumeResolvedName = playerObj.name;
    applyPeerVoiceVolume(peer);
  }
  const card = cardsById.get(playerId);
  if (card) {
    syncCardVolumeUI(card, clamped, { forceSlider: !fromSlider });
  }
}

function resetAllPeerVolumes() {
  savedPeerVolumes.byId = {};
  savedPeerVolumes.byName = {};
  persistSavedPeerVolumes({ immediate: true });
  for (const peer of peers.values()) {
    peer.volume = 1;
    peer.volumeManuallySet = false;
    applyPeerVoiceVolume(peer);
  }
  for (const card of cardsById.values()) {
    if (card.volBtn) syncCardVolumeUI(card, 1, { forceSlider: true });
  }
  showToast('Громкость всех игроков сброшена на 100%');
}

function renderRoom() {
  const room = state.room;
  if (!room) return;

  els.landingShell.classList.add('hidden');
  els.roomView.classList.remove('hidden');

  if (!isSecureForMedia()) {
    els.httpsWarningBanner.classList.remove('hidden');
  } else {
    els.httpsWarningBanner.classList.add('hidden');
  }

  els.roomCodeLabel.textContent = room.code;
  els.inviteUrlText.textContent = getInviteUrl(room.code);
  els.playersCountLabel.textContent = `${room.players.length} / ${room.maxPlayers}`;

  if (room.locked) {
    els.roomStatusBadge.textContent = 'Вход закрыт';
    els.roomStatusBadge.className = 'status-badge status-locked';
  } else {
    els.roomStatusBadge.textContent = 'Вход открыт';
    els.roomStatusBadge.className = 'status-badge status-open';
  }

  const amHost = room.hostId === state.playerId;
  els.hostPanel.classList.toggle('hidden', !amHost);
  if (amHost) {
    els.toggleLockBtn.textContent = room.locked ? '🔓 Открыть вход' : '🔒 Закрыть вход';
    els.hostMaxPlayersSelect.value = String(room.maxPlayers);
  }

  const game = room.game;
  const policy = game?.mediaPolicy || null;
  const gameRunning = Boolean(game && game.active && game.phase !== 'GAME_OVER');
  const reorderAllowed = canReorderSeats();
  const nominatedSeats = new Set(game?.nominatedSeats || []);

  const currentIds = new Set(room.players.map((p) => p.id));
  for (const [id, card] of cardsById.entries()) {
    if (!currentIds.has(id)) {
      revokeCardRelayUrls(card);
      if (card.videoEl) {
        card.videoEl.pause();
        card.videoEl.srcObject = null;
      }
      cardsById.delete(id);
      const leavingEl = card.root;
      if (els.stageViewport && typeof leavingEl.getBoundingClientRect === 'function') {
        const vpRect = els.stageViewport.getBoundingClientRect();
        const rect = leavingEl.getBoundingClientRect();
        if (rect.width > 0 && rect.height > 0) {
          leavingEl.style.position = 'absolute';
          leavingEl.style.left = `${rect.left - vpRect.left}px`;
          leavingEl.style.top = `${rect.top - vpRect.top}px`;
          leavingEl.style.width = `${rect.width}px`;
          leavingEl.style.height = `${rect.height}px`;
          leavingEl.style.margin = '0';
          leavingEl.style.zIndex = '1';
        }
      }
      // Выносим уходящую карточку в конец контейнера, чтобы не сдвигать :nth-child() и сетку на 180 мс
      if (leavingEl.nextSibling) {
        els.stageGrid.appendChild(leavingEl);
      }
      void leavingEl.offsetWidth;
      leavingEl.classList.add('is-leaving');
      setTimeout(() => {
        try { leavingEl.remove(); } catch {}
      }, 180);
    }
  }

  // Если игрок быстро перезашёл с тем же ID в пределах 180 мс — убираем его старую уходящую карточку без гонки
  for (const child of Array.from(els.stageGrid.children)) {
    if (child.classList.contains('is-leaving') && currentIds.has(child.dataset.playerId)) {
      try { child.remove(); } catch {}
    }
  }

  const mustExitFocus = Boolean(
    !currentIds.has(state.pinnedPlayerId) ||
      game?.nightPrompt ||
      game?.votingPrompt?.canVote ||
      game?.mediaPolicy?.nightMode ||
      (game?.phase === 'ROLE_REVEAL' && !game.roleAcceptProgress?.viewerAccepted)
  );
  if (state.pinnedPlayerId && mustExitFocus) {
    state.pinnedPlayerId = null;
  }
  if (!state.pinnedPlayerId && isTrueFullscreenActive()) {
    exitTrueFullscreen();
  }

  els.stageGrid.dataset.count = String(Math.min(20, Math.max(1, room.players.length)));
  els.stageGrid.classList.toggle('has-pinned', Boolean(state.pinnedPlayerId));

  if (els.focusModeBar) {
    const focusedPlayer = state.pinnedPlayerId
      ? room.players.find((p) => p.id === state.pinnedPlayerId)
      : null;
    els.focusModeBar.classList.toggle('hidden', !focusedPlayer);
    if (focusedPlayer && els.focusModeLabel) {
      const modePrefix = focusedPlayer.screenOn
        ? focusedPlayer.screenAudioOn
          ? '🖥️🔊 Экран'
          : '🖥️ Экран'
        : '📹 Видео';
      els.focusModeLabel.textContent = `${modePrefix} · №${focusedPlayer.seat} ${focusedPlayer.name}`;
    }
    syncFocusScreenAudioUI(focusedPlayer);
    syncFullscreenButtonUI();
  }

  const orderedPlayers = [...room.players].sort((a, b) => {
    if (a.id === state.pinnedPlayerId) return -1;
    if (b.id === state.pinnedPlayerId) return 1;
    return a.seat - b.seat;
  });

  // Создаём недостающие карточки и согласуем порядок в DOM с МИНИМУМОМ перемещений (LIS),
  // чтобы при входе/выходе/перестановке мест/сворачивании фокуса остальные <video> не моргали!
  const desiredCards = orderedPlayers.map((player) => {
    let card = cardsById.get(player.id);
    if (!card) {
      card = createCardElements(player);
      cardsById.set(player.id, card);
      if (card.volBtn) {
        const peerForCard = peers.get(player.id);
        const curVol = peerForCard ? peerForCard.volume : getSavedPeerVolume(player.id, player.name);
        syncCardVolumeUI(card, curVol);
      }
      card.root.classList.add('is-entering');
      setTimeout(() => card.root.classList.remove('is-entering'), 280);
    }
    return card;
  });

  const currentChildren = Array.from(els.stageGrid.children).filter(
    (el) => !el.classList.contains('is-leaving')
  );
  const posInCurrent = new Map();
  currentChildren.forEach((el, i) => posInCurrent.set(el, i));

  const existingIndices = [];
  const existingPosMap = [];
  for (let i = 0; i < desiredCards.length; i++) {
    const pos = posInCurrent.get(desiredCards[i].root);
    if (pos !== undefined) {
      existingIndices.push(pos);
      existingPosMap.push(i);
    }
  }

  // Находим наибольшую возрастающую подпоследовательность (LIS) — эти узлы вообще не трогаем
  const keepInPlace = new Set();
  if (existingIndices.length > 0) {
    const n = existingIndices.length;
    const dp = new Array(n).fill(1);
    const prev = new Array(n).fill(-1);
    let bestLen = 1;
    let bestEnd = 0;
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < i; j++) {
        if (existingIndices[j] < existingIndices[i] && dp[j] + 1 > dp[i]) {
          dp[i] = dp[j] + 1;
          prev[i] = j;
        }
      }
      if (dp[i] > bestLen) {
        bestLen = dp[i];
        bestEnd = i;
      }
    }
    for (let k = bestEnd; k !== -1; k = prev[k]) {
      keepInPlace.add(desiredCards[existingPosMap[k]].root);
    }
  }

  const firstLeaving =
    Array.from(els.stageGrid.children).find((el) => el.classList.contains('is-leaving')) || null;

  for (let i = desiredCards.length - 1; i >= 0; i--) {
    const card = desiredCards[i];
    if (keepInPlace.has(card.root)) continue;
    const nextNode = i + 1 < desiredCards.length ? desiredCards[i + 1].root : firstLeaving;
    els.stageGrid.insertBefore(card.root, nextNode);
    if (card.videoEl && card.videoEl.srcObject && card.videoEl.paused) {
      card.videoEl.play().catch(() => {});
    }
  }

  orderedPlayers.forEach((player, idx) => {
    const card = desiredCards[idx];

    const isMe = player.id === state.playerId;
    const isBot = Boolean(player.isBot);
    const elim = game?.active ? game.eliminatedInfo?.[player.id] : null;
    const isElimLocked = Boolean(gameRunning && elim && elim.fullyMuted);
    const isNightHidden = Boolean(gameRunning && policy?.nightMode && !isElimLocked);
    const isCurrentSpeaker = Boolean(gameRunning && game.currentSpeakerId === player.id);
    const isForcedMuted = Boolean(policy && policy.forcedMutedIds.includes(player.id));
    const isForcedCamHidden = Boolean(policy && policy.forcedCamHiddenIds.includes(player.id));
    const revealed = game?.revealedRoles?.[player.id] || null;

    card.root.draggable = reorderAllowed;
    card.root.classList.toggle('is-draggable', reorderAllowed);
    card.root.classList.toggle('is-swap-selected', state.swapSourceId === player.id);
    card.root.classList.toggle('is-offline', !player.connected && !isBot);
    const isFocused = state.pinnedPlayerId === player.id;
    card.root.classList.toggle('is-pinned', isFocused);
    if (card.pinBtn) {
      card.pinBtn.textContent = isFocused ? '✕' : '⛶';
      card.pinBtn.title = isFocused ? 'Вернуться к сетке' : 'Развернуть на весь экран';
    }
    card.root.classList.toggle('is-active-speaker', isCurrentSpeaker);
    card.root.classList.toggle('is-night-hidden', isNightHidden);
    card.root.classList.toggle('is-eliminated', isElimLocked);

    if (isElimLocked) {
      card.elimStamp.textContent = elim.reason === 'night' ? 'УБИТ' : 'ВЫБЫЛ';
    }

    // Прямые клик-действия на карточке (убить / вылечить / проверить / выставить / голосовать)
    const cardAction = getCardActionForPlayer(player, game, amHost);
    card.currentAction = cardAction;
    card.root.classList.remove(
      'is-actionable',
      'action-kill',
      'action-heal',
      'action-check',
      'action-nominate',
      'action-vote',
      'action-selected',
      'action-blocked'
    );
    if (cardAction) {
      card.root.classList.add(cardAction.cls);
      if (!cardAction.blocked) card.root.classList.add('is-actionable');
      if (cardAction.selected) card.root.classList.add('action-selected');
      card.actionPill.textContent = cardAction.label;
      card.actionOverlay.classList.remove('hidden');
    } else {
      card.actionOverlay.classList.add('hidden');
    }

    if (!player.connected || isForcedMuted || (isMe ? !media.micOn : !player.micOn)) {
      card.root.classList.remove('is-speaking');
    }

    card.seatPill.textContent = String(player.seat);
    card.hostPill.classList.toggle('hidden', !player.isHost);
    card.botPill.classList.toggle('hidden', !isBot);
    card.speakerPill.classList.toggle('hidden', !isCurrentSpeaker);
    card.nominatedPill.classList.toggle(
      'hidden',
      !(gameRunning && nominatedSeats.has(player.seat) && !isElimLocked)
    );
    if (revealed) {
      card.rolePill.textContent = revealed.label;
      card.rolePill.classList.remove('hidden');
    } else {
      card.rolePill.classList.add('hidden');
    }
    card.readyPill.classList.toggle('hidden', !player.ready || gameRunning);
    card.swapBtn.classList.toggle('hidden', !reorderAllowed);

    card.nameText.textContent = isMe ? `${player.name} (вы)` : player.name;
    card.avatarCircle.textContent = isBot ? '🤖' : (player.name[0] || '?').toUpperCase();

    if (!isMe) {
      if (card.makeHostBtn) card.makeHostBtn.classList.toggle('hidden', !amHost || isBot);
      if (card.kickBtn) card.kickBtn.classList.toggle('hidden', !amHost);

      if (!isBot) {
        const peer = peers.get(player.id);
        // Если WebRTC-сигнал пришёл раньше state-снимка с именем игрока — подтягиваем сохранённую громкость по имени (вкл. 0% и 300%)
        if (peer && !peer.volumeManuallySet && player.name && peer.volumeResolvedName !== player.name) {
          peer.volumeResolvedName = player.name;
          const resolvedVol = getSavedPeerVolume(player.id, player.name);
          if (resolvedVol !== peer.volume) {
            peer.volume = resolvedVol;
            applyPeerVoiceVolume(peer);
          }
          if (card.volBtn) syncCardVolumeUI(card, peer.volume);
        }
        const effScreen = Boolean(player.screenOn && !isForcedCamHidden);
        const effScreenAudio = Boolean(effScreen && player.screenAudioOn);
        card.root.classList.toggle('is-screen-sharing', effScreen);
        if (card.screenPill) {
          card.screenPill.classList.toggle('hidden', !effScreen);
          card.screenPill.textContent = effScreenAudio ? '🖥️🔊 Экран' : '🖥️ Экран';
        }
        if (card.screenAudioWrap) {
          card.screenAudioWrap.classList.toggle('hidden', !effScreenAudio);
          if (effScreenAudio && peer) {
            if (card.screenMuteBtn) {
              card.screenMuteBtn.textContent = peer.screenMuted || peer.screenVolume === 0 ? '🔇' : '🔊';
            }
            if (card.screenVolSlider && document.activeElement !== card.screenVolSlider) {
              card.screenVolSlider.value = String(Math.round((peer.screenVolume ?? 0.8) * 100));
            }
          }
        }
        syncRemoteCardVideo(player.id);
        const effMic = Boolean(player.micOn && !isForcedMuted);
        const effCam = Boolean((player.camOn || player.screenOn) && !isForcedCamHidden);
        setCardMicBadgeState(card, effMic);
        card.camBadge.textContent = effScreen ? '🖥️' : effCam ? '📹' : '📷✕';
        card.camBadge.classList.toggle('is-muted', !effCam);
        if (peer) updatePeerCardRtcBadge(player.id, peer.rtcState, peer.iceRestartCount, peer.relayActive);
      }
    }
  });

  renderGameUI(room);
  updateDockControls();
  syncPeersWithRoom(room);

  // Пересчитываем координаты открытого поповера громкости (или закрываем, если карточка скрыта в Focus Mode)
  for (const [id, c] of cardsById.entries()) {
    if (c.volControl && c.volControl.classList.contains('is-vol-open')) {
      if (state.pinnedPlayerId && state.pinnedPlayerId !== id) {
        c.volControl.classList.remove('is-vol-open');
        if (c.volPopover) resetPeerVolPopoverPosition(c.volPopover);
        c.root.classList.remove('has-vol-open');
      } else {
        positionPeerVolPopover(c.volBtn, c.volPopover);
      }
    }
  }

  const lastMsg = room.messages[room.messages.length - 1];
  const chatKey = `${room.messages.length}:${lastMsg ? lastMsg.id : ''}`;
  if (chatKey !== state.lastChatKey) {
    state.lastChatKey = chatKey;
    const shouldStickBottom =
      els.chatMessages.scrollHeight - els.chatMessages.scrollTop - els.chatMessages.clientHeight < 44;
    els.chatMessages.innerHTML = '';
    for (const msg of room.messages) {
      const item = document.createElement('div');
      item.className = `msg-item${msg.type === 'system' ? ' msg-system' : ''}`;

      if (msg.ts) {
        const timeSpan = document.createElement('span');
        timeSpan.className = 'msg-time';
        const d = new Date(msg.ts);
        timeSpan.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        item.appendChild(timeSpan);
      }

      if (msg.type === 'system') {
        const span = document.createElement('span');
        span.textContent = msg.text;
        item.appendChild(span);
      } else {
        const author = document.createElement('span');
        author.className = 'msg-author';
        author.textContent = `${msg.isHost ? '👑 ' : ''}${msg.author}:`;
        const body = document.createElement('span');
        body.textContent = msg.text;
        item.append(author, body);
      }
      els.chatMessages.appendChild(item);
    }
    if (shouldStickBottom) {
      els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
    }
  }

  const msgCount = room.messages.length;
  if (state.mobileTab === 'chat' || window.innerWidth > 960) {
    state.unreadChatCount = 0;
    state.lastSeenMsgCount = msgCount;
  } else if (msgCount > state.lastSeenMsgCount) {
    const diff = msgCount - state.lastSeenMsgCount;
    state.unreadChatCount += diff;
    state.lastSeenMsgCount = msgCount;
  }
  if (state.unreadChatCount > 0) {
    els.chatUnreadBadge.textContent = state.unreadChatCount > 9 ? '9+' : String(state.unreadChatCount);
    els.chatUnreadBadge.classList.remove('hidden');
  } else {
    els.chatUnreadBadge.classList.add('hidden');
  }
}

// Быстрый патч состояния микрофона — обновляет ТОЛЬКО иконку одного игрока без перерисовки сетки и <video>!
function applyMediaPatch(msg) {
  if (!state.room || !msg || !msg.playerId) return;
  const ver = Number(msg.version || 0);
  if (ver && state.roomVersion && ver < state.roomVersion) return;
  if (ver) state.roomVersion = ver;

  const player = state.room.players.find((p) => p.id === msg.playerId);
  if (!player) return;
  if (typeof msg.micOn === 'boolean') player.micOn = msg.micOn;
  if (typeof msg.camOn === 'boolean') player.camOn = msg.camOn;
  if (typeof msg.screenOn === 'boolean') player.screenOn = msg.screenOn;
  if (typeof msg.screenAudioOn === 'boolean') player.screenAudioOn = msg.screenAudioOn;

  const card = cardsById.get(player.id);
  if (!card || player.isBot) return;

  const policy = state.room.game?.mediaPolicy || null;
  const isForcedMuted = Boolean(policy && Array.isArray(policy.forcedMutedIds) && policy.forcedMutedIds.includes(player.id));
  const isMe = player.id === state.playerId;
  const effMic = Boolean((isMe ? media.micOn : player.micOn) && !isForcedMuted);

  setCardMicBadgeState(card, effMic);
  if (!effMic) {
    card.root.classList.remove('is-speaking');
  }
}

function applyRoomSnapshot(nextRoom, nextVersion = null) {
  if (!nextRoom) return;
  const ver = Number(nextVersion ?? nextRoom.version ?? 0);
  if (ver && state.roomVersion && ver < state.roomVersion) return;
  if (ver) state.roomVersion = ver;

  // Звуковое оповещение в стиле Discord, когда кто-то входит или выходит из комнаты
  const nextPlayerIds = new Set((nextRoom.players || []).map((p) => p.id));
  if (state.knownPlayerIds instanceof Set) {
    let someoneJoined = false;
    let someoneLeft = false;
    for (const pid of nextPlayerIds) {
      if (pid !== state.playerId && !state.knownPlayerIds.has(pid)) {
        someoneJoined = true;
        break;
      }
    }
    if (!someoneJoined) {
      for (const pid of state.knownPlayerIds) {
        if (pid !== state.playerId && !nextPlayerIds.has(pid)) {
          someoneLeft = true;
          break;
        }
      }
    }
    if (someoneJoined) {
      playPresenceSound('join');
    } else if (someoneLeft) {
      playPresenceSound('leave');
    }
  }
  state.knownPlayerIds = nextPlayerIds;

  state.room = nextRoom;

  // Fallback TTS if a bot-speech WS event was missed during HTTP sync poll
  const g = nextRoom.game;
  if (g && g.active && g.lastBotSpeechId && g.lastBotSpeechId > state.lastSpokenSpeechId && !g.paused) {
    handleBotSpeechEvent({
      speechId: g.lastBotSpeechId,
      text: g.lastBotText,
      audioUrl: g.lastBotAudioUrl || null,
      sound: 'phase',
    });
  }

  renderRoom();
}

function disconnectRealtime() {
  if (state.wsPingTimer) {
    clearInterval(state.wsPingTimer);
    state.wsPingTimer = null;
  }
  if (state.wsReconnectTimer) {
    clearTimeout(state.wsReconnectTimer);
    state.wsReconnectTimer = null;
  }
  if (state.wsFallbackTimer) {
    clearTimeout(state.wsFallbackTimer);
    state.wsFallbackTimer = null;
  }
  if (state.syncPollTimer) {
    clearInterval(state.syncPollTimer);
    state.syncPollTimer = null;
  }
  state.syncPollSkipCount = 0;
  if (state.ws) {
    try {
      state.ws.onopen = null;
      state.ws.onmessage = null;
      state.ws.onclose = null;
      state.ws.onerror = null;
      state.ws.close();
    } catch {}
    state.ws = null;
  }
  if (state.eventSource) {
    state.eventSource.close();
    state.eventSource = null;
  }
  state.relayDemandCount = 0;
  state.lastRelaySubKey = '';
  stopRelayAudioSender();
  stopRelayScreenAudioSender();
  stopRelayVideoSender();
}

function startSyncPollLoop() {
  if (state.syncPollTimer) return;
  state.syncPollSkipCount = 0;
  state.syncPollTimer = setInterval(async () => {
    if (!state.code || !state.playerId || !state.token) return;
    // При живом WebSocket делаем страховочный HTTP-опрос раз в 10с вместо 2.5с (в 4 раза меньше нагрузки при 12 игроках)
    const wsHealthy = Boolean(
      state.ws && state.ws.readyState === WebSocket.OPEN && Date.now() - state.lastWsActivity < 15_000
    );
    if (wsHealthy) {
      state.syncPollSkipCount = (state.syncPollSkipCount + 1) % 4;
      if (state.syncPollSkipCount !== 0) return;
    } else {
      state.syncPollSkipCount = 0;
    }
    try {
      const res = await api(
        `/api/rooms/${encodeURIComponent(state.code)}?sinceVersion=${encodeURIComponent(state.roomVersion)}&playerId=${encodeURIComponent(state.playerId)}&token=${encodeURIComponent(state.token)}`
      );
      if (res && !res.unchanged && res.room) {
        applyRoomSnapshot(res.room, res.version);
      }
    } catch {
      // ignore transient poll failure
    }
  }, 2500);
}

function connectEvents() {
  if (state.eventSource) {
    state.eventSource.close();
  }
  const url = `/api/rooms/${encodeURIComponent(state.code)}/events?playerId=${encodeURIComponent(state.playerId)}&token=${encodeURIComponent(state.token)}`;
  const es = new EventSource(url);
  state.eventSource = es;

  es.onopen = () => {
    els.connectionBadge.textContent = '● Подключено';
  };

  es.addEventListener('state', (ev) => {
    const parsed = JSON.parse(ev.data);
    applyRoomSnapshot(parsed, parsed.version);
  });

  es.addEventListener('media-patch', (ev) => {
    const parsed = JSON.parse(ev.data || '{}');
    applyMediaPatch(parsed);
  });

  es.addEventListener('signal', (ev) => {
    const payload = JSON.parse(ev.data || '{}');
    handleIncomingSignal(payload);
  });

  es.addEventListener('bot-speech', (ev) => {
    const payload = JSON.parse(ev.data || '{}');
    handleBotSpeechEvent(payload);
  });

  es.addEventListener('kicked', (ev) => {
    const data = JSON.parse(ev.data || '{}');
    exitRoomLocal();
    showLandingError(`Вы были отключены от комнаты (${data.reason || 'выход'}).`);
  });

  es.onerror = () => {
    if (!state.ws || state.ws.readyState !== WebSocket.OPEN) {
      els.connectionBadge.textContent = '◌ Переподключение...';
    }
  };
}

function connectWebSocket() {
  if (!state.code || !state.playerId || !state.token) return Promise.resolve();

  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  const wsUrl = `${proto}//${window.location.host}/ws?code=${encodeURIComponent(state.code)}&playerId=${encodeURIComponent(state.playerId)}&token=${encodeURIComponent(state.token)}`;

  if (state.ws) {
    try {
      state.ws.onopen = null;
      state.ws.onmessage = null;
      state.ws.onclose = null;
      state.ws.onerror = null;
      state.ws.close();
    } catch {}
    state.ws = null;
  }
  if (state.wsFallbackTimer) {
    clearTimeout(state.wsFallbackTimer);
    state.wsFallbackTimer = null;
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };

    const ws = new WebSocket(wsUrl);
    ws.binaryType = 'arraybuffer';
    state.ws = ws;
    state.lastWsActivity = Date.now();
    let openedOnce = false;

    const clearFallback = () => {
      if (state.wsFallbackTimer) {
        clearTimeout(state.wsFallbackTimer);
        state.wsFallbackTimer = null;
      }
    };

    state.wsFallbackTimer = setTimeout(() => {
      state.wsFallbackTimer = null;
      if (state.ws !== ws || !state.code) {
        finish();
        return;
      }
      if (!state.eventSource) connectEvents();
      finish();
    }, 1800);

    ws.onopen = () => {
      if (state.ws !== ws || !state.code) return;
      openedOnce = true;
      state.lastWsActivity = Date.now();
      state.lastRelaySubKey = '';
      // Если SSE-фолбэк успел открыться до WS — закрываем его, чтобы сигналы не дублировались
      if (state.eventSource) {
        try { state.eventSource.close(); } catch {}
        state.eventSource = null;
      }
      els.connectionBadge.textContent = '● Подключено';
      updateRelaySubscriptions();
      syncRelaySenders();
    };

    ws.onmessage = (ev) => {
      if (state.ws !== ws || !state.code) return;
      state.lastWsActivity = Date.now();
      if (typeof ev.data !== 'string') {
        handleRelayBinaryFrame(ev.data);
        return;
      }

      let msg;
      try {
        msg = JSON.parse(ev.data);
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'state') {
        clearFallback();
        applyRoomSnapshot(msg.room, msg.version);
        finish();
      } else if (msg.type === 'media-patch') {
        applyMediaPatch(msg);
      } else if (msg.type === 'signal') {
        handleIncomingSignal(msg);
      } else if (msg.type === 'bot-speech') {
        handleBotSpeechEvent(msg);
      } else if (msg.type === 'relay-demand') {
        state.relayDemandCount = Number(msg.count || 0);
        syncRelaySenders();
      } else if (msg.type === 'kicked') {
        clearFallback();
        finish();
        exitRoomLocal();
        showLandingError(`Вы были отключены от комнаты (${msg.reason || 'выход'}).`);
      }
    };

    const scheduleReconnect = () => {
      if (state.ws !== ws || !state.code) return;
      els.connectionBadge.textContent = '◌ Переподключение...';
      stopRelayAudioSender();
      stopRelayScreenAudioSender();
      stopRelayVideoSender();
      if (!openedOnce && !state.eventSource) {
        connectEvents();
      }
      clearFallback();
      finish();
      if (!state.wsReconnectTimer) {
        state.wsReconnectTimer = setTimeout(() => {
          state.wsReconnectTimer = null;
          if (state.code) connectWebSocket();
        }, 1200);
      }
    };

    ws.onclose = scheduleReconnect;
    ws.onerror = () => {
      try { ws.close(); } catch {}
    };

    if (!state.wsPingTimer) {
      state.wsPingTimer = setInterval(() => {
        if (!state.ws || !state.code) return;
        if (state.ws.readyState === WebSocket.OPEN) {
          if (Date.now() - state.lastWsActivity > 24000) {
            try { state.ws.close(); } catch {}
            return;
          }
          try { state.ws.send(JSON.stringify({ type: 'ping' })); } catch {}
        }
      }, 10000);
    }
  });
}

async function enterRoom(data, { autoEnableMic = false } = {}) {
  state.code = data.code;
  state.playerId = data.playerId;
  state.token = data.token;
  state.roomVersion = Number(data.room?.version || 0);
  state.room = data.room;
  state.knownPlayerIds = new Set((data.room?.players || []).map((p) => p.id));
  media.lastHandledSoftMuteSeq = Number(data.room?.game?.mediaPolicy?.softMuteEvent?.seq || 0);
  state.lastSpokenSpeechId = Number(data.room?.game?.lastBotSpeechId || 0);
  state.lastSheriffCheckCount = Array.isArray(data.room?.game?.sheriffChecks)
    ? data.room.game.sheriffChecks.length
    : 0;
  state.lastChatKey = '';
  state.lastSplashKey = '';
  state.dismissedVoteBreakdownId = null;
  state.lastRenderedVoteBreakdownId = null;
  state.roleBlurred = false;
  state.swapSourceId = null;
  state.dragSourceId = null;
  state.lastActionBarSig = '';
  saveSession();

  await loadIceConfig();

  const nextUrl = `/?room=${encodeURIComponent(data.code)}`;
  if (window.location.search !== nextUrl) {
    window.history.replaceState(null, '', nextUrl);
  }

  await connectWebSocket();
  startSyncPollLoop();
  startPhaseTimerLoop();
  renderRoom();
  playPresenceSound('join');
  startVadLoop();
  startMeshWatchdog();
  refreshDeviceLists();

  if (autoEnableMic && !media.forcedMuted) {
    await enableMic({ silentIfDenied: true });
  }
}

function exitRoomLocal() {
  disconnectRealtime();
  stopPhaseTimerLoop();
  stopMeshWatchdog();
  stopVadLoop();
  closeAllPeers();
  stopLocalMedia();
  stopBotVoicePlayback();
  if (typeof navigator !== 'undefined' && 'audioSession' in navigator && navigator.audioSession) {
    try {
      navigator.audioSession.type = 'auto';
    } catch {}
  }

  for (const card of cardsById.values()) {
    revokeCardRelayUrls(card);
    if (card.videoEl) {
      card.videoEl.pause();
      card.videoEl.srcObject = null;
    }
    card.root.remove();
  }
  cardsById.clear();
  if (els.stageGrid) els.stageGrid.innerHTML = '';

  clearTimeout(state.splashTimer);
  state.splashTimer = null;
  exitTrueFullscreen();
  state.code = null;
  state.playerId = null;
  state.token = null;
  state.room = null;
  state.roomVersion = 0;
  state.knownPlayerIds = null;
  state.pinnedPlayerId = null;
  state.lastSeenMsgCount = 0;
  state.unreadChatCount = 0;
  state.lastSpokenSpeechId = 0;
  state.lastSheriffCheckCount = 0;
  state.lastChatKey = '';
  state.lastSplashKey = '';
  state.dismissedVoteBreakdownId = null;
  state.lastRenderedVoteBreakdownId = null;
  hideSheriffResultModal();
  state.roleBlurred = false;
  state.swapSourceId = null;
  state.dragSourceId = null;
  state.lastActionBarSig = '';
  setMobileTab('stage');
  saveSession();

  els.botBanner.classList.add('hidden');
  if (els.focusModeBar) els.focusModeBar.classList.add('hidden');
  els.gameActionBar.classList.add('hidden');
  els.voteResultsPanel.classList.add('hidden');
  els.phaseSplash.classList.add('hidden');
  els.roleSecretCard.classList.add('hidden');
  els.cornerRoleWidget.classList.add('hidden');
  els.roleRevealModal.classList.add('hidden');
  els.myRolePillBtn.classList.add('hidden');
  els.devicePopover.classList.add('hidden');
  els.audioUnlockBanner.classList.add('hidden');
  els.roomView.classList.add('hidden');
  els.landingShell.classList.remove('hidden');
  setInviteLandingMode('');
  window.history.replaceState(null, '', '/');
}

function setMobileTab(tabName) {
  state.mobileTab = tabName === 'chat' ? 'chat' : 'stage';
  els.roomView.dataset.mobileTab = state.mobileTab;
  els.mobileTabStageBtn.classList.toggle('is-active', state.mobileTab === 'stage');
  els.mobileTabChatBtn.classList.toggle('is-active', state.mobileTab === 'chat');
  if (state.mobileTab === 'chat') {
    state.unreadChatCount = 0;
    state.lastSeenMsgCount = state.room ? state.room.messages.length : 0;
    els.chatUnreadBadge.classList.add('hidden');
    els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
  }
}

function setInviteLandingMode(roomCode) {
  const cleanCode = String(roomCode || '').trim().toUpperCase();
  state.isInviteMode = Boolean(cleanCode);
  els.landingView.classList.toggle('is-invite-mode', state.isInviteMode);
  if (state.isInviteMode) {
    els.roomCodeInput.value = cleanCode;
    els.inviteCodeBadge.textContent = cleanCode;
    els.inviteBanner.classList.remove('hidden');
    els.joinRoomBtn.className = 'btn btn-primary btn-lg';
    els.joinRoomBtn.textContent = '🎙️ Войти в комнату';
  } else {
    els.roomCodeInput.value = '';
    els.inviteBanner.classList.add('hidden');
    els.joinRoomBtn.className = 'btn btn-secondary';
    els.joinRoomBtn.textContent = 'Войти';
  }
}

async function runHostAction(type, extra = {}) {
  try {
    await api(`/api/rooms/${encodeURIComponent(state.code)}/host-action`, {
      method: 'POST',
      body: JSON.stringify({
        playerId: state.playerId,
        token: state.token,
        type,
        ...extra,
      }),
    });
  } catch (err) {
    showToast(err.message);
  }
}

// ---------- Settings Panel Navigation ----------
function setSettingsTab(tabName) {
  state.activeSettingsTab = tabName;
  for (const btn of els.settingsTabs) {
    btn.classList.toggle('is-active', btn.dataset.tab === tabName);
  }
  for (const pane of els.settingsPanes) {
    pane.classList.toggle('hidden', pane.dataset.pane !== tabName);
  }
}

function openSettingsPopover(tabName = null) {
  const wasHidden = els.devicePopover.classList.contains('hidden');
  if (tabName) {
    if (!wasHidden && state.activeSettingsTab === tabName) {
      closeSettingsPopover();
      return;
    }
    setSettingsTab(tabName);
  } else if (!wasHidden) {
    closeSettingsPopover();
    return;
  }
  els.devicePopover.classList.remove('hidden');
  refreshDeviceLists();
  syncCameraPreviewUI();
}

function closeSettingsPopover() {
  els.devicePopover.classList.add('hidden');
  stopMicLoopback();
  stopCameraPreview();
}

// ---------- UI Event Bindings ----------
els.createRoomBtn.addEventListener('click', async () => {
  showLandingError('');
  const name = els.playerNameInput.value.trim();
  if (!name) {
    showLandingError('Сначала введите ваше имя.');
    els.playerNameInput.focus();
    return;
  }
  ensureAudioContext();
  els.createRoomBtn.disabled = true;
  try {
    const data = await api('/api/rooms', {
      method: 'POST',
      body: JSON.stringify({
        name,
        maxPlayers: Number(els.maxPlayersSelect.value),
      }),
    });
    await enterRoom(data, { autoEnableMic: true });
    showToast(`Комната ${data.code} создана! Вы — хост.`);
  } catch (err) {
    showLandingError(err.message);
  } finally {
    els.createRoomBtn.disabled = false;
  }
});

els.joinRoomBtn.addEventListener('click', async () => {
  showLandingError('');
  const name = els.playerNameInput.value.trim();
  const code = els.roomCodeInput.value.trim().toUpperCase();
  if (!name) {
    showLandingError('Сначала введите ваше имя.');
    els.playerNameInput.focus();
    return;
  }
  if (!code) {
    showLandingError('Введите код комнаты.');
    els.roomCodeInput.focus();
    return;
  }
  ensureAudioContext();
  els.joinRoomBtn.disabled = true;
  try {
    const data = await api(`/api/rooms/${encodeURIComponent(code)}/join`, {
      method: 'POST',
      body: JSON.stringify({ name }),
    });
    await enterRoom(data, { autoEnableMic: true });
    showToast(`Вы вошли в комнату ${data.code}`);
  } catch (err) {
    showLandingError(err.message);
  } finally {
    els.joinRoomBtn.disabled = false;
  }
});

els.playerNameInput.addEventListener('keydown', (ev) => {
  if (ev.key !== 'Enter') return;
  ev.preventDefault();
  if (state.isInviteMode) {
    els.joinRoomBtn.click();
  } else if (els.roomCodeInput.value.trim()) {
    els.joinRoomBtn.click();
  } else {
    els.createRoomBtn.click();
  }
});

els.roomCodeInput.addEventListener('keydown', (ev) => {
  if (ev.key === 'Enter') {
    ev.preventDefault();
    els.joinRoomBtn.click();
  }
});

async function copyInviteLink() {
  if (!state.code) return;
  const url = getInviteUrl(state.code);
  try {
    await navigator.clipboard.writeText(url);
    showToast('Ссылка-приглашение скопирована!');
  } catch {
    prompt('Скопируйте ссылку для друзей:', url);
  }
}

els.copyLinkBtn.addEventListener('click', copyInviteLink);
els.sidebarCopyBtn.addEventListener('click', copyInviteLink);

els.leaveRoomBtn.addEventListener('click', async () => {
  if (state.code && state.playerId && state.token) {
    try {
      await api(`/api/rooms/${encodeURIComponent(state.code)}/leave`, {
        method: 'POST',
        body: JSON.stringify({ playerId: state.playerId, token: state.token }),
      });
    } catch {
      // ignore on leave
    }
  }
  exitRoomLocal();
});

els.micToggleBtn.addEventListener('click', toggleMic);
els.camToggleBtn.addEventListener('click', toggleCamera);
if (els.screenToggleBtn) els.screenToggleBtn.addEventListener('click', toggleScreenShare);
els.deafenToggleBtn.addEventListener('click', toggleDeafen);

els.readyToggleBtn.addEventListener('click', async () => {
  try {
    await api(`/api/rooms/${encodeURIComponent(state.code)}/ready`, {
      method: 'POST',
      body: JSON.stringify({ playerId: state.playerId, token: state.token }),
    });
  } catch (err) {
    showToast(err.message);
  }
});

els.dockSettingsBtn.addEventListener('click', () => openSettingsPopover());
els.mobileTabStageBtn.addEventListener('click', () => setMobileTab('stage'));
els.mobileTabChatBtn.addEventListener('click', () => setMobileTab('chat'));
els.micMenuBtn.addEventListener('click', () => openSettingsPopover('mic'));
els.speakerMenuBtn.addEventListener('click', () => openSettingsPopover('speaker'));
els.camMenuBtn.addEventListener('click', () => openSettingsPopover('cam'));
if (els.screenMenuBtn) els.screenMenuBtn.addEventListener('click', () => openSettingsPopover('cam'));
els.closeDevicePopoverBtn.addEventListener('click', closeSettingsPopover);

for (const tabBtn of els.settingsTabs) {
  tabBtn.addEventListener('click', () => setSettingsTab(tabBtn.dataset.tab));
}

els.refreshDevicesBtn.addEventListener('click', refreshDeviceLists);
els.refreshSpeakersBtn.addEventListener('click', refreshDeviceLists);
els.refreshCamsBtn.addEventListener('click', refreshDeviceLists);

els.grantMediaPermBtn.addEventListener('click', async () => {
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return;
  try {
    const tmp = await navigator.mediaDevices.getUserMedia({ audio: true, video: true }).catch(
      () => navigator.mediaDevices.getUserMedia({ audio: true, video: false })
    );
    tmp.getTracks().forEach((t) => t.stop());
    await refreshDeviceLists();
    showToast('Список устройств обновлён');
  } catch {
    showToast('Разрешите доступ к микрофону или камере в браузере.');
  }
});

async function applyMicSettingsChange({ showSwitchToast = false } = {}) {
  if (media.micOn) {
    await enableMic({ silentIfDenied: !showSwitchToast, forceNewTrack: true });
    if (showSwitchToast) showToast('Микрофон переключён');
    return;
  }
  // Если микрофон выключен — НЕ включаем его в эфир, а сбрасываем кэш-трек, чтобы при следующем вкл. взялись новые настройки
  if (media.audioTrack) {
    media.audioTrack.onended = null;
    try { media.audioTrack.stop(); } catch {}
    media.audioTrack = null;
    await applyTrackToAllPeers('audio', null);
    if (!media.loopbackActive) disconnectLocalAnalyser();
  }
  if (media.loopbackActive) {
    await stopMicLoopback();
    await toggleMicLoopback();
  }
  if (showSwitchToast) showToast('Микрофон выбран (применится при включении)');
}

els.micDeviceSelect.addEventListener('change', async () => {
  media.selectedMicId = els.micDeviceSelect.value;
  saveMediaPrefs();
  await applyMicSettingsChange({ showSwitchToast: true });
});

async function handleAudioProcessingToggle() {
  media.echoCancellation = els.echoCancelToggle.checked;
  media.noiseSuppression = els.noiseSuppressToggle.checked;
  media.autoGainControl = els.autoGainToggle.checked;
  saveMediaPrefs();
  await applyMicSettingsChange({ showSwitchToast: false });
}

els.echoCancelToggle.addEventListener('change', handleAudioProcessingToggle);
els.noiseSuppressToggle.addEventListener('change', handleAudioProcessingToggle);
els.autoGainToggle.addEventListener('change', handleAudioProcessingToggle);
els.micLoopbackBtn.addEventListener('click', toggleMicLoopback);

els.speakerDeviceSelect.addEventListener('change', async () => {
  media.selectedSpeakerId = els.speakerDeviceSelect.value;
  saveMediaPrefs();
  await applySpeakerSettingsToAll();
  showToast('Устройство вывода звука изменено');
});

function applyMasterVolumeSliderChange({ immediateSave = false } = {}) {
  media.masterVolume = clampMasterVolume(els.masterVolumeRange.value, 100);
  els.masterVolumeValue.textContent = `${media.masterVolume}%`;
  els.masterVolumeValue.classList.toggle('is-boosted', media.masterVolume > 100);
  if (immediateSave) saveMediaPrefs();
  else scheduleSaveMediaPrefs();
  // Мгновенно меняем усиление в Web Audio без перерисовки сетки
  syncMasterBusParams();
  for (const peer of peers.values()) {
    if (!peer.webAudioActive) applyPeerVoiceVolume(peer);
    if (!peer.screenWebAudioActive) applyPeerScreenAudioVolume(peer);
  }
  const linearVol = Math.max(0, Math.min(1, getEffectiveMasterFactor()));
  if (media.loopbackAudioEl) {
    media.loopbackAudioEl.volume = linearVol;
    media.loopbackAudioEl.muted = media.deafened || linearVol === 0;
  }
  if (botAudioEl) {
    botAudioEl.volume = linearVol;
    botAudioEl.muted = media.deafened || !state.botVoiceEnabled || linearVol === 0;
  }
}

els.masterVolumeRange.addEventListener('input', () => applyMasterVolumeSliderChange({ immediateSave: false }));
els.masterVolumeRange.addEventListener('change', () => applyMasterVolumeSliderChange({ immediateSave: true }));

if (els.voiceCompressorToggle) {
  els.voiceCompressorToggle.addEventListener('change', () => {
    media.voiceCompressor = els.voiceCompressorToggle.checked;
    saveMediaPrefs();
    applySpeakerSettingsToAll();
    showToast(
      media.voiceCompressor
        ? 'Защита от перегруза и мягкое усиление включены'
        : 'Компрессор отключён (прямой звук)'
    );
  });
}

if (els.resetPeerVolumesBtn) {
  els.resetPeerVolumesBtn.addEventListener('click', resetAllPeerVolumes);
}

els.testSpeakerBtn.addEventListener('click', playSpeakerTestChime);

els.camDeviceSelect.addEventListener('change', async () => {
  media.selectedCamId = els.camDeviceSelect.value;
  saveMediaPrefs();
  if (media.camOn) {
    await enableCamera({ forceNewTrack: true });
    showToast('Камера переключена');
  } else if (media.previewStream) {
    await startCameraPreview();
  }
});

async function handleVideoQualityChange() {
  media.videoQuality = els.videoQualitySelect.value;
  media.videoFps = els.videoFpsSelect.value;
  saveMediaPrefs();
  if (media.camOn) {
    await enableCamera({ forceNewTrack: true });
    showToast('Параметры видео применены');
  } else if (media.previewStream) {
    await startCameraPreview();
  }
}

els.videoQualitySelect.addEventListener('change', handleVideoQualityChange);
els.videoFpsSelect.addEventListener('change', handleVideoQualityChange);

async function handleScreenQualityChange() {
  media.screenQuality = els.screenQualitySelect ? els.screenQualitySelect.value : '1440';
  media.screenFps = els.screenFpsSelect ? els.screenFpsSelect.value : '30';
  saveMediaPrefs();
  if (media.screenOn && media.screenTrack) {
    const sq = SCREEN_QUALITY_MAP[media.screenQuality] || SCREEN_QUALITY_MAP['1440'];
    const sfps = Number(media.screenFps) || 30;
    try {
      await media.screenTrack.applyConstraints({
        width: { ideal: sq.width, max: sq.width },
        height: { ideal: sq.height, max: sq.height },
        frameRate: { ideal: sfps, max: sfps },
      });
      if ('contentHint' in media.screenTrack) {
        media.screenTrack.contentHint = sfps >= 45 ? 'motion' : 'detail';
      }
    } catch {}
    await applyAllVideoSenderParams();
    showToast(`Качество экрана обновлено: ${sq.label}, ${sfps} FPS`);
  }
}

if (els.screenQualitySelect) els.screenQualitySelect.addEventListener('change', handleScreenQualityChange);
if (els.screenFpsSelect) els.screenFpsSelect.addEventListener('change', handleScreenQualityChange);

els.mirrorSelfToggle.addEventListener('change', () => {
  media.mirrorSelf = els.mirrorSelfToggle.checked;
  saveMediaPrefs();
  updateDockControls();
});

if (els.videoCoverToggle) {
  els.videoCoverToggle.addEventListener('change', () => {
    media.videoCover = els.videoCoverToggle.checked;
    saveMediaPrefs();
    if (els.stageGrid) els.stageGrid.classList.toggle('video-fit-cover', media.videoCover);
  });
}

els.previewCamBtn.addEventListener('click', () => {
  if (media.previewStream) {
    stopCameraPreview();
  } else {
    startCameraPreview();
  }
});

if (els.bgPickerGrid) {
  els.bgPickerGrid.addEventListener('click', (ev) => {
    const tile = ev.target && ev.target.closest('.bg-tile');
    if (!tile) return;
    const mode = tile.dataset.bg;
    if (!mode) return;
    if (mode === 'custom' && media.bgMode === 'custom') {
      // Повторный клик по «Своё фото» позволяет выбрать другую картинку
      if (els.customBgInput) els.customBgInput.click();
      return;
    }
    applyVirtualBgSelection(mode);
  });
}

if (els.customBgInput) {
  els.customBgInput.addEventListener('change', () => {
    const file = els.customBgInput.files && els.customBgInput.files[0];
    els.customBgInput.value = '';
    if (file) loadCustomBackgroundFile(file);
  });
}

els.audioUnlockBtn.addEventListener('click', () => {
  unlockAllRemoteAudio();
});

function needsAudioUnlockOnGesture() {
  if (!state.room) return false;
  if (!els.audioUnlockBanner.classList.contains('hidden')) return true;
  if (media.audioCtx && isAudioCtxBlocked(media.audioCtx)) return true;
  if (media.masterOutputEl && media.masterRoutingMode === 'stream' && media.masterOutputEl.paused) return true;
  for (const peer of peers.values()) {
    if (peer.audioEl && peer.audioEl.srcObject && peer.audioEl.paused) return true;
    if (peer.screenAudioEl && peer.screenAudioEl.srcObject && peer.screenAudioEl.paused) return true;
  }
  return false;
}

function handleUserAudioGesture() {
  if (!needsAudioUnlockOnGesture()) return;
  unlockAllRemoteAudio();
}

document.addEventListener('pointerdown', (ev) => {
  if (ev && ev.target && !ev.target.closest('.peer-vol-control')) {
    closeAllCardVolPopovers();
  }
  handleUserAudioGesture();
});
if (els.stageGrid) {
  els.stageGrid.addEventListener('scroll', () => closeAllCardVolPopovers(), { passive: true });
}
window.addEventListener('resize', () => closeAllCardVolPopovers());
document.addEventListener('touchend', handleUserAudioGesture, { passive: true });
document.addEventListener('click', handleUserAudioGesture);
document.addEventListener('keydown', handleUserAudioGesture);
window.addEventListener('pagehide', () => {
  if (persistPeerVolumesTimer) flushSavedPeerVolumes();
  if (saveMediaPrefsTimer) saveMediaPrefs();
});

els.toggleLockBtn.addEventListener('click', () => runHostAction('toggle-lock'));
els.hostMaxPlayersSelect.addEventListener('change', () => {
  runHostAction('set-max-players', { maxPlayers: Number(els.hostMaxPlayersSelect.value) });
});

function pushHostGameSettings() {
  const mafiaVal = els.hostMafiaCountSelect.value === 'auto' ? 'auto' : Number(els.hostMafiaCountSelect.value);
  runGameAction('settings', {
    settings: {
      mafiaCount: mafiaVal,
      enableSheriff: els.hostSheriffToggle.checked,
      enableDoctor: els.hostDoctorToggle.checked,
    },
  });
}

els.hostMafiaCountSelect.addEventListener('change', pushHostGameSettings);
els.hostSheriffToggle.addEventListener('change', pushHostGameSettings);
els.hostDoctorToggle.addEventListener('change', pushHostGameSettings);

els.addBotBtn.addEventListener('click', () => runHostAction('add-bot'));
els.removeBotBtn.addEventListener('click', () => runHostAction('remove-bot'));

els.startGameBtn.addEventListener('click', () => {
  ensureAudioContext();
  runGameAction('start');
});
els.pauseGameBtn.addEventListener('click', () => runGameAction('pause'));
els.skipPhaseBtn.addEventListener('click', () => runGameAction('skip'));
els.stopGameBtn.addEventListener('click', () => runGameAction('stop'));
els.toggleBotModeBtn.addEventListener('click', () => runGameAction('toggle-bot-control'));
els.acceptRoleBtn.addEventListener('click', () => runGameAction('accept-role'));
els.closeVoteResultsBtn.addEventListener('click', () => {
  const vb = state.room?.game?.lastVoteBreakdown;
  if (vb) state.dismissedVoteBreakdownId = vb.id;
  els.voteResultsPanel.classList.add('hidden');
});
els.closeSheriffResultBtn.addEventListener('click', hideSheriffResultModal);
if (els.exitFocusBtn) els.exitFocusBtn.addEventListener('click', exitFocusMode);
if (els.nativeFullscreenBtn) els.nativeFullscreenBtn.addEventListener('click', toggleTrueFullscreen);

if (els.focusScreenMuteBtn) {
  els.focusScreenMuteBtn.addEventListener('click', () => {
    if (!state.pinnedPlayerId) return;
    const peer = peers.get(state.pinnedPlayerId);
    if (!peer) return;
    peer.screenMuted = !peer.screenMuted;
    applyPeerScreenAudioVolume(peer);
    const fp = state.room?.players.find((p) => p.id === state.pinnedPlayerId);
    syncFocusScreenAudioUI(fp);
    const card = cardsById.get(state.pinnedPlayerId);
    if (card?.screenMuteBtn) {
      card.screenMuteBtn.textContent = peer.screenMuted || peer.screenVolume === 0 ? '🔇' : '🔊';
    }
  });
}

if (els.focusScreenVolRange) {
  els.focusScreenVolRange.addEventListener('input', () => {
    if (!state.pinnedPlayerId) return;
    const peer = peers.get(state.pinnedPlayerId);
    if (!peer) return;
    peer.screenVolume = Number(els.focusScreenVolRange.value) / 100;
    if (peer.screenVolume > 0 && peer.screenMuted) peer.screenMuted = false;
    applyPeerScreenAudioVolume(peer);
    const fp = state.room?.players.find((p) => p.id === state.pinnedPlayerId);
    syncFocusScreenAudioUI(fp);
    const card = cardsById.get(state.pinnedPlayerId);
    if (card?.screenVolSlider) card.screenVolSlider.value = els.focusScreenVolRange.value;
    if (card?.screenMuteBtn) {
      card.screenMuteBtn.textContent = peer.screenMuted || peer.screenVolume === 0 ? '🔇' : '🔊';
    }
  });
}

if (els.themeToggleBtn) {
  els.themeToggleBtn.addEventListener('click', () => {
    state.modernTheme = !state.modernTheme;
    saveMediaPrefs();
    applyThemeUI();
    showToast(state.modernTheme ? '✨ Включён современный дизайн' : '🎨 Включён классический дизайн');
  });
}

function handleNativeFullscreenChange() {
  state.pseudoFullscreen = false;
  syncFullscreenButtonUI();
  resumeVisibleVideos();
}

document.addEventListener('fullscreenchange', handleNativeFullscreenChange);
document.addEventListener('webkitfullscreenchange', handleNativeFullscreenChange);

document.addEventListener('keydown', (ev) => {
  if (ev.key === 'Escape' && (state.pinnedPlayerId || state.pseudoFullscreen)) {
    exitFocusMode();
  }
});

els.botVoiceToggleBtn.addEventListener('click', () => {
  state.botVoiceEnabled = !state.botVoiceEnabled;
  saveMediaPrefs();
  updateBotVoiceButtonUI();
  if (!state.botVoiceEnabled) {
    stopBotVoicePlayback();
  }
  showToast(state.botVoiceEnabled ? 'Озвучка бота-ведущего включена' : 'Озвучка бота-ведущего отключена');
});

function toggleRoleVisibility() {
  state.roleBlurred = !state.roleBlurred;
  renderRoleSecretCard(state.room?.game);
  renderCornerRoleWidget(state.room?.game);
}

els.myRolePillBtn.addEventListener('click', toggleRoleVisibility);
els.toggleRoleBlurBtn.addEventListener('click', toggleRoleVisibility);
els.cornerRoleToggleBtn.addEventListener('click', toggleRoleVisibility);

els.mafiaChatForm.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const text = els.mafiaChatInput.value.trim();
  if (!text) return;
  els.mafiaChatInput.value = '';
  try {
    await api(`/api/rooms/${encodeURIComponent(state.code)}/mafia-chat`, {
      method: 'POST',
      body: JSON.stringify({
        playerId: state.playerId,
        token: state.token,
        text,
      }),
    });
  } catch (err) {
    showToast(err.message);
  }
});

els.chatForm.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const text = els.chatInput.value.trim();
  if (!text) return;
  els.chatInput.value = '';
  try {
    await api(`/api/rooms/${encodeURIComponent(state.code)}/chat`, {
      method: 'POST',
      body: JSON.stringify({
        playerId: state.playerId,
        token: state.token,
        text,
      }),
    });
  } catch (err) {
    showToast(err.message);
  }
});

if (navigator.mediaDevices && navigator.mediaDevices.addEventListener) {
  navigator.mediaDevices.addEventListener('devicechange', refreshDeviceLists);
}

// Boot: apply saved prefs, check explicit ?room=CODE invite and saved session
(async function init() {
  applyPrefsToSettingsUI();

  const params = new URLSearchParams(window.location.search);
  const queryRoom = (params.get('room') || window.__AUTO_INVITE_ROOM__ || '').trim().toUpperCase();

  if (queryRoom) {
    setInviteLandingMode(queryRoom);
    els.playerNameInput.focus();
  } else {
    setInviteLandingMode('');
  }

  const saved = loadSession();
  if (saved && saved.code && (!queryRoom || queryRoom === saved.code)) {
    try {
      const data = await api(`/api/rooms/${encodeURIComponent(saved.code)}/join`, {
        method: 'POST',
        body: JSON.stringify({
          playerId: saved.playerId,
          token: saved.token,
        }),
      });
      await enterRoom(data, { autoEnableMic: false });
      return;
    } catch {
      saveSession();
    }
  }
})();

// Автовосстановление видео и звука при возвращении на вкладку (особенно на телефонах и iOS после 'interrupted')
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || !state.room) return;
  if (hasActiveRemoteAudio() || (media.audioCtx && isAudioCtxBlocked(media.audioCtx))) {
    unlockAllRemoteAudio();
  }
  const myCard = cardsById.get(state.playerId);
  if (myCard && myCard.videoEl && myCard.videoEl.srcObject && myCard.videoEl.paused) {
    myCard.videoEl.play().catch(() => {});
  }
  for (const p of state.room.players) {
    if (p.id === state.playerId || p.isBot) continue;
    const card = cardsById.get(p.id);
    if (card && card.videoEl && card.videoEl.srcObject && card.videoEl.paused) {
      card.videoEl.play().catch(() => {});
    }
    syncRemoteCardVideo(p.id);
  }
});
