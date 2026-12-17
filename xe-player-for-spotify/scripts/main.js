/**
 * Spotify - Spotify Controller for Xeneon Edge
 * 
 * Communicates directly with the Spotify Web API (no companion server needed).
 * Uses PKCE OAuth tokens stored in iCUE settings.
 */

// ── State ─────────────────────────────────────────────────────────
const state = {
  clientId: '',
  refreshToken: '',
  pollingInterval: 1000,
  splitView: false,
  showPcMedia: false,
  albumColors: false,
  textColor: '#ffffff',
  accentColor: '#1DB954',
  backgroundColor: '#121212',
  bgTransparency: 0,
  songInfoColor: '#ffffff',
  playBtnColor: '#1DB954',
  prevNextColor: '#ffffff',
  activeBtnColor: '#1DB954',
  barFillColor: '#1DB954',
};

let pollTimer = null;
let isSeeking = false;
let isDraggingVolume = false;
let currentPlayback = null;
let displaySource = 'spotify';
let spotifyStatus = 'unknown';
let spotifyError = '';
let mediaProvider = null;
let connectedMediaProvider = null;
let mediaProviderProblem = '';
let mediaProviderRetryTimer = null;
let mediaProviderRetryAttempts = 0;
let pcMediaSelected = false;
let spotifyResumePending = false;
let scrollMeasureFrame = null;
let lastError = '';
let idleDeviceId = null;
let currentArt = null;
let backgroundArtGeneration = 0;
let cachedColorArt = null;
let cachedArtColors = null;
let lastQueueFetch = 0;
let lastQueueTrackId = null;
// Five rows are visible (sized in CSS); the rest is reachable by scrolling
const QUEUE_SIZE = 20;
const QUEUE_REFRESH_MS = 15000;
let rateLimitedUntil = 0;
let rateLimitHits = 0;
let lastRateLimitAt = 0;
const RATE_LIMIT_DECAY_MS = 10 * 60 * 1000;   // 429 streak is forgotten after this long without one
let rateLimitInfo = '';
const requestLog = [];
let totalRequests = 0;
let progressBase = null;
let cachedAccessToken = null;
let tokenExpiresAt = 0;
let cachedTokenClientId = '';

// ── Adaptive Polling ────────────────────────────────────────────────
let currentInterval = 0;          // actual interval used right now (set when polling starts)
let consecutiveErrors = 0;        // 429 or network errors
let isPaused = false;             // whether we know playback is paused
let isSessionAlive = false;       // whether we have a known active device
let pollTimeout = null;           // setTimeout handle for adaptive polling
let lastActiveAt = Date.now();    // last time playback was seen or a control was used
let lastDeviceCheck = 0;          // last successful /me/player/devices lookup
let cachedDevice = null;
const DEVICE_CHECK_MS = 60000;

// ── DOM References ────────────────────────────────────────────────
const dom = {
  loading: document.getElementById('state-loading'),
  offline: document.getElementById('state-offline'),
  nodevice: document.getElementById('state-nodevice'),
  noauth: document.getElementById('state-noauth'),
  offlineDetail: document.getElementById('offline-detail'),
  spotifyError: document.getElementById('spotify-error-notice'),
  pcMediaError: document.getElementById('pc-media-error'),
  pcSpotifyPanel: document.getElementById('pc-spotify-panel'),
  pcSpotifyStatus: document.getElementById('pc-spotify-status'),
  btnPcSpotify: document.getElementById('btn-pc-spotify'),
  player: document.getElementById('player'),
  queue: document.getElementById('queue'),
  queueList: document.getElementById('queue-list'),
  queueEmpty: document.getElementById('queue-empty'),
  albumCover: document.getElementById('album-cover'),
  trackName: document.getElementById('track-name'),
  trackArtist: document.getElementById('track-artist'),
  trackAlbum: document.getElementById('track-album'),
  mediaSource: document.getElementById('media-source'),
  progressBar: document.getElementById('progress-bar'),
  progressFill: document.getElementById('progress-fill'),
  progressThumb: document.getElementById('progress-thumb'),
  timeCurrent: document.getElementById('time-current'),
  timeTotal: document.getElementById('time-total'),
  playIcon: document.getElementById('play-icon'),
  pauseIcon: document.getElementById('pause-icon'),
  btnPlay: document.getElementById('btn-play'),
  btnPrev: document.getElementById('btn-prev'),
  btnNext: document.getElementById('btn-next'),
  btnShuffle: document.getElementById('btn-shuffle'),
  btnRepeat: document.getElementById('btn-repeat'),
  repeatIndicator: document.getElementById('repeat-indicator'),
  volumeBar: document.getElementById('volume-bar'),
  volumeFill: document.getElementById('volume-fill'),
  volumeThumb: document.getElementById('volume-thumb'),
};

// ── Settings (from iCUE) ──────────────────────────────────────────
function getIcueProperty(name, defaultValue) {
  try {
    if (typeof window !== 'undefined' && name in window) {
      const val = window[name];
      if (val !== undefined && val !== null && val !== '') return val;
    }
  } catch (e) { /* ignore */ }
  return defaultValue;
}

function applySettings(settings = {}) {
  const previousAlbumColors = state.albumColors;
  Object.assign(state, settings);
  state.backgroundColor = getIcueProperty('backgroundColor', state.backgroundColor);
  state.bgTransparency = getIcueProperty('bgTransparency', state.bgTransparency);
  state.clientId = String(getIcueProperty('clientId', state.clientId)).trim();
  state.refreshToken = String(getIcueProperty('refreshToken', state.refreshToken)).trim();
  state.pollingInterval = getIcueProperty('pollingInterval', state.pollingInterval);
  lastQueueFetch = 0;
  state.splitView = getIcueProperty('splitView', state.splitView) === true;
  state.showPcMedia = getIcueProperty('showPcMedia', state.showPcMedia) === true;
  state.albumColors = getIcueProperty('albumColors', state.albumColors) === true;
  state.songInfoColor = getIcueProperty('songInfoColor', state.songInfoColor);
  state.playBtnColor = getIcueProperty('playBtnColor', state.playBtnColor);
  state.prevNextColor = getIcueProperty('prevNextColor', state.prevNextColor);
  state.activeBtnColor = getIcueProperty('activeBtnColor', state.activeBtnColor);
  state.barFillColor = getIcueProperty('barFillColor', state.barFillColor);

  applyStyle();
  if (state.albumColors !== previousAlbumColors) updateAlbumGradient();
  discoverPcMedia();
  updatePcMediaAvailability();
  reconcilePcMedia();
  showState(shownState);
  saveSnapshot();   // keep the latest look for the next page switch

  // Restart polling with new interval if changed
  if (pollTimeout) {
    clearTimeout(pollTimeout);
    pollTimeout = null;
  }
  pollTimer = null;
  startPolling();
}

// Split view: on the Medium size, Now Playing fills the top half and the queue the bottom half
function isSplit() {
  const w = window.innerWidth, h = window.innerHeight;
  return state.splitView && w >= 700 && w <= 999 && h > 500
    && !document.documentElement.classList.contains('preview-mode');
}

function updateSplitLayout() {
  const split = isSplit() && !dom.player.classList.contains('idle-empty') && displaySource !== 'pc';
  document.documentElement.classList.toggle('split', split);
  return split;
}

// The queue is only shown in split view while displaying Spotify.
function queueVisible() {
  return isSplit() && displaySource !== 'pc';
}

// Visual settings -> CSS (also used to restore the last look before iCUE delivers the settings)
function applyStyle() {
  updateSplitLayout();

  // Apply CSS variables
  document.documentElement.style.setProperty('--text-color', state.textColor);
  document.documentElement.style.setProperty('--accent-color', state.accentColor);
  document.documentElement.style.setProperty('--background-color', state.backgroundColor);
  document.documentElement.style.setProperty('--bg-transparency', state.bgTransparency + '%');
  document.documentElement.style.setProperty('--song-info-color', state.songInfoColor);
  document.documentElement.style.setProperty('--play-btn-color', state.playBtnColor);
  document.documentElement.style.setProperty('--prev-next-color', state.prevNextColor);
  document.documentElement.style.setProperty('--active-btn-color', state.activeBtnColor);
  document.documentElement.style.setProperty('--bar-fill-color', state.barFillColor);

  // Dynamic play button icon color (black on bright bg, white on dark bg)
  const hex = state.playBtnColor.replace('#', '');
  const r = parseInt(hex.substring(0, 2), 16);
  const g = parseInt(hex.substring(2, 4), 16);
  const b = parseInt(hex.substring(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const iconColor = luminance > 0.5 ? '#000000' : '#ffffff';
  document.documentElement.style.setProperty('--play-btn-icon-color', iconColor);
}

// ── State that survives page-switch reloads ───────────────────────
// iCUE reloads the widget on every page switch, which would reset the rate-limit
// backoff and token cache and send a fresh burst of requests each time.
const NET_KEY = 'spotify:net';
const MIN_REQUEST_GAP_MS = 5000;   // after a reload, wait until this long since the last request
const SETTLE_MS = 1500;            // a restored snapshot is shown this long before the first poll
let lastRequestAt = 0;
let snapshotShown = false;
let lastNetSave = 0;

function loadNet() {
  try { return JSON.parse(localStorage.getItem(NET_KEY)) || {}; } catch (e) { return {}; }
}

function saveNet() {
  try {
    localStorage.setItem(NET_KEY, JSON.stringify({
      rateLimitedUntil, rateLimitHits, rateLimitInfo, lastRateLimitAt, lastRequestAt,
      token: cachedAccessToken, tokenExpiresAt, tokenClientId: state.clientId,
    }));
  } catch (e) { /* storage unavailable */ }
}

(function restoreNet() {
  const n = loadNet();
  if (n.rateLimitedUntil > Date.now()) {
    rateLimitedUntil = n.rateLimitedUntil;
    rateLimitInfo = n.rateLimitInfo || '';
  }
  if (n.lastRateLimitAt && Date.now() - n.lastRateLimitAt < RATE_LIMIT_DECAY_MS) {
    lastRateLimitAt = n.lastRateLimitAt;
    rateLimitHits = n.rateLimitHits || 0;
  }
  lastRequestAt = n.lastRequestAt || 0;
  if (n.token && n.tokenExpiresAt > Date.now()) {
    cachedAccessToken = n.token;
    tokenExpiresAt = n.tokenExpiresAt;
    cachedTokenClientId = n.tokenClientId || '';
  }
})();

// Delay before the next poll may start
function initialPollDelay() {
  const gap = Math.max(0, lastRequestAt + MIN_REQUEST_GAP_MS - Date.now());
  const settle = snapshotShown && !liveData ? SETTLE_MS : 300;
  return Math.max(settle, gap);
}

// ── Spotify Token Management ──────────────────────────────────────
// A request that never completes (for example while iCUE waits on a network
// permission) would otherwise stop polling for good, leaving "Connecting..."
const FETCH_TIMEOUT_MS = 15000;
function fetchWithTimeout(url, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
  return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
}

// Concurrent callers share one token request instead of each sending their own
let tokenRequest = null;
function refreshAccessToken() {
  if (!tokenRequest) {
    tokenRequest = requestAccessToken().finally(() => { tokenRequest = null; });
  }
  return tokenRequest;
}

async function requestAccessToken() {
  if (!state.clientId || !state.refreshToken) {
    console.log('[Spotify] No client ID or refresh token configured');
    return null;
  }

  try {
    const response = await fetchWithTimeout('https://accounts.spotify.com/api/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: state.refreshToken,
        client_id: state.clientId,
      }),
    });

    if (!response.ok) {
      const err = await response.text();
      console.warn('[Spotify] Token refresh failed:', response.status, err);
      lastError = 'Token refresh failed (' + response.status + '): ' + err.slice(0, 120);
      return null;
    }

    const data = await response.json();
    if (!data.access_token) {
      lastError = 'Token response had no access token';
      return null;
    }
    cachedAccessToken = data.access_token;
    tokenExpiresAt = Date.now() + (data.expires_in || 3600) * 1000;
    cachedTokenClientId = state.clientId;
    saveNet();
    return cachedAccessToken;
  } catch (e) {
    console.warn('[Spotify] Token refresh error:', e.message);
    lastError = 'Token request error: ' + e.message;
    return null;
  }
}

async function getValidToken() {
  // If we have a cached token that's still valid, use it
  if (cachedAccessToken && cachedTokenClientId === state.clientId && Date.now() < tokenExpiresAt - 60000) {
    return cachedAccessToken;
  }
  // Otherwise refresh
  return await refreshAccessToken();
}

// ── Spotify API Calls ─────────────────────────────────────────────
function requestStats() {
  const cutoff = Date.now() - 60000;
  while (requestLog.length && requestLog[0] < cutoff) requestLog.shift();
  return 'This widget sent ' + requestLog.length + ' requests in the last 60s (' + totalRequests + ' since load)';
}

async function spotifyApi(endpoint, method = 'GET', body = null) {
  lastRequestAt = Date.now();
  requestLog.push(lastRequestAt);
  totalRequests++;
  if (lastRequestAt - lastNetSave > 1000) { lastNetSave = lastRequestAt; saveNet(); }
  const token = await getValidToken();
  if (!token) {
    return null;
  }

  const options = {
    method,
    headers: {
      'Authorization': `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  };
  if (body) options.body = JSON.stringify(body);

  try {
    const response = await fetchWithTimeout(`https://api.spotify.com/v1${endpoint}`, options);

    if (response.status === 401) {
      // Token expired, try refreshing once
      const newToken = await refreshAccessToken();
      if (newToken) {
        options.headers['Authorization'] = `Bearer ${newToken}`;
        const retry = await fetchWithTimeout(`https://api.spotify.com/v1${endpoint}`, options);
        if (retry.status === 429) return onRateLimited(retry, endpoint);
        return retry;
      }
      lastError = 'Spotify rejected the access token (401)';
      return null;
    }

    if (response.status === 429) return onRateLimited(response, endpoint);

    return response;
  } catch (e) {
    console.warn('[Spotify] API error:', e.message);
    lastError = 'API request error: ' + e.message;
    consecutiveErrors++;
    return null;
  }
}

function onRateLimited(response, endpoint) {
  const rawRetry = response.headers.get('Retry-After');
  const retryAfter = parseInt(rawRetry || '0', 10) || 0;
  handleRateLimit(retryAfter);
  rateLimitInfo = 'on ' + endpoint.split('?')[0] + ', Retry-After: ' + (rawRetry === null ? 'not provided' : rawRetry + 's')
    + ', waiting ' + formatWait(rateLimitedUntil - Date.now()) + ' (attempt ' + rateLimitHits + ')';
  lastError = 'Rate limited by Spotify (429) ' + rateLimitInfo + '. ' + requestStats();
  saveNet();
  return null;
}

async function fetchStatus() {
  const response = await spotifyApi('/me/player');
  // response === null means API unavailable (network error, rate limit, etc.)
  if (!response) return { active: false, auth: null, data: null };
  
  if (response.status === 204) {
    return { active: false, auth: true, data: null };
  }
  if (!response.ok) {
    lastError = 'Spotify playback request failed (' + response.status + ')';
    return { active: false, auth: null, data: null };
  }

  try {
    const data = await response.json();
    return {
      active: true,
      auth: true,
      data: {
        is_playing: data.is_playing,
        progress_ms: data.progress_ms,
        item: data.item ? {
          id: data.item.id,
          name: data.item.name,
          artists: data.item.artists.map(a => a.name),
          duration_ms: data.item.duration_ms,
          album_art: data.item.album?.images?.[0]?.url || null,
          album_name: data.item.album?.name || '',
          album_release_date: data.item.album?.release_date || '',
        } : null,
        device: data.device ? {
          volume_percent: data.device.volume_percent,
        } : null,
        shuffle_state: data.shuffle_state,
        repeat_state: data.repeat_state,
      },
    };
  } catch (e) {
    console.warn('[Spotify] Invalid playback response:', e.message);
    lastError = 'Invalid Spotify playback response: ' + e.message;
    return { active: false, auth: null, data: null };
  }
}

async function fetchQueue() {
  const response = await spotifyApi('/me/player/queue');
  if (!response || !response.ok) return null;
  try {
    const data = await response.json();
    return (data.queue || []).slice(0, QUEUE_SIZE).map(t => ({
      name: t.name,
      art: (t.album?.images || t.images || []).slice(-2)[0]?.url || null,
      artists: t.artists ? t.artists.map(a => a.name) : (t.show?.publisher ? [t.show.publisher] : []),
    }));
  } catch (e) {
    return null;
  }
}

async function sendControl(endpoint, method = 'PUT', body = null) {
  lastActiveAt = Date.now();
  lastDeviceCheck = 0;
  const response = await spotifyApi(endpoint, method, body);
  // Show the result soon even if polling had slowed down
  if (pollTimer && Date.now() >= rateLimitedUntil) scheduleNextPoll(jitter(1500));
  return response;
}

function updatePcMediaAvailability() {
  const message = state.showPcMedia && !mediaProvider
    ? (mediaProviderRetryTimer ? '' : 'PC media provider unavailable.')
    : state.showPcMedia ? mediaProviderProblem : '';
  dom.pcMediaError.textContent = message;
  dom.pcMediaError.hidden = !message;
}

function discoverPcMedia() {
  if (!state.showPcMedia) {
    clearTimeout(mediaProviderRetryTimer);
    mediaProviderRetryTimer = null;
    mediaProviderRetryAttempts = 0;
  } else if (!mediaProvider && !mediaProviderRetryTimer && mediaProviderRetryAttempts < 20) {
    if (window.plugins?.Mediadataprovider) {
      initPcMedia();
      return;
    }
    mediaProviderRetryAttempts++;
    mediaProviderRetryTimer = setTimeout(() => {
      mediaProviderRetryTimer = null;
      discoverPcMedia();
    }, 250);
  }
  updatePcMediaAvailability();
}

function initPcMedia() {
  const provider = window.plugins?.Mediadataprovider;
  if (!provider) {
    console.warn('[PC media] iCUE media provider is unavailable.');
    mediaProvider = null;
    updatePcMediaAvailability();
    reconcilePcMedia();
    return;
  }
  if (typeof provider.triggerPlayPause !== 'function') {
    console.warn('[PC media] Provider does not support play/pause.');
    mediaProvider = null;
    updatePcMediaAvailability();
    reconcilePcMedia();
    return;
  }
  clearTimeout(mediaProviderRetryTimer);
  mediaProviderRetryTimer = null;
  mediaProviderRetryAttempts = 0;
  mediaProvider = provider;
  if (connectedMediaProvider !== provider) {
    mediaProviderProblem = '';
    ['songNameChanged', 'artistChanged', 'albumChanged', 'thumbnailChanged', 'isPlayingChanged'].forEach(name => {
      if (!provider[name] || typeof provider[name].connect !== 'function') {
        console.warn('[PC media] Missing provider signal:', name);
        mediaProviderProblem = 'PC media updates unavailable.';
        return;
      }
      try {
        provider[name].connect(reconcilePcMedia);
      } catch (e) {
        console.warn('[PC media] Could not connect signal ' + name + ':', e.message);
        mediaProviderProblem = 'PC media updates unavailable.';
      }
    });
    connectedMediaProvider = provider;
  }
  updatePcMediaAvailability();
  reconcilePcMedia();
}

function setSpotifyErrorNotice(message) {
  dom.spotifyError.textContent = message;
  dom.spotifyError.hidden = !message;
}

function showPcMediaIfAvailable() {
  if (!state.showPcMedia || !mediaProvider || spotifyStatus === 'playing') return false;
  if (!mediaProvider.isPlaying && !(pcMediaSelected && mediaProvider.songName)) return false;

  pcMediaSelected = true;
  displaySource = 'pc';
  dom.player.classList.remove('idle-empty');
  dom.player.classList.add('pc-media');
  dom.mediaSource.hidden = false;
  renderTrackInfo({
    name: mediaProvider.songName || 'Unknown track',
    artists: mediaProvider.artist ? [mediaProvider.artist] : [],
    album_name: mediaProvider.album || '',
    album_art: mediaProvider.thumbnail || null,
  });
  dom.playIcon.classList.toggle('state-hidden', !!mediaProvider.isPlaying);
  dom.pauseIcon.classList.toggle('state-hidden', !mediaProvider.isPlaying);
  setSpotifyErrorNotice(spotifyStatus === 'error' || spotifyStatus === 'noauth' ? spotifyError : '');
  updatePcSpotifyStatus();
  showState('player');
  return true;
}

function updatePcSpotifyStatus() {
  if (spotifyResumePending) {
    dom.btnPcSpotify.disabled = true;
    return;
  }
  if (spotifyStatus === 'no-device') {
    dom.pcSpotifyStatus.textContent = 'Open Spotify on a device, then press play';
  } else if (spotifyStatus === 'noauth') {
    dom.pcSpotifyStatus.textContent = 'Configure Spotify in widget settings';
  } else if (spotifyStatus === 'error') {
    dom.pcSpotifyStatus.textContent = 'Spotify is unavailable';
  } else {
    dom.pcSpotifyStatus.textContent = 'Ready when you are';
  }
  dom.btnPcSpotify.disabled = spotifyResumePending || spotifyStatus === 'noauth' || spotifyStatus === 'error';
}

async function resumeSpotifyFromPc() {
  if (spotifyResumePending) return;
  if (Date.now() < rateLimitedUntil) {
    dom.pcSpotifyStatus.textContent = 'Spotify is rate limited; try again later';
    return;
  }
  spotifyResumePending = true;
  dom.btnPcSpotify.disabled = true;
  try {
    if (spotifyStatus === 'no-device' || spotifyStatus === 'inactive' || spotifyStatus === 'unknown') {
      dom.pcSpotifyStatus.textContent = 'Looking for a Spotify device...';
      const device = await findDevice();
      if (displaySource !== 'pc' || spotifyStatus === 'playing') return;
      if (!device) {
        dom.pcSpotifyStatus.textContent = device === null
          ? 'Open Spotify on a device, then press play'
          : (lastError || 'Spotify device lookup failed');
        return;
      }
      idleDeviceId = device.id;
      spotifyStatus = 'inactive-device';
    }
    dom.pcSpotifyStatus.textContent = 'Starting Spotify...';
    const query = idleDeviceId ? '?device_id=' + encodeURIComponent(idleDeviceId) : '';
    const response = await sendControl('/me/player/play' + query);
    if (!response || !response.ok) {
      dom.pcSpotifyStatus.textContent = response
        ? 'Spotify could not start playback (' + response.status + ')'
        : (lastError || 'Spotify could not start playback');
    }
  } finally {
    spotifyResumePending = false;
    dom.btnPcSpotify.disabled = spotifyStatus === 'noauth' || spotifyStatus === 'error';
  }
}

function restoreSpotifyView() {
  displaySource = 'spotify';
  dom.player.classList.remove('pc-media');
  dom.mediaSource.hidden = true;
  setSpotifyErrorNotice('');
  if (spotifyStatus === 'error') {
    dom.offlineDetail.textContent = spotifyError;
    showState('offline');
  } else if (spotifyStatus === 'noauth') {
    showState('noauth');
  } else if (spotifyStatus === 'no-device') {
    showState('nodevice');
  } else if (spotifyStatus === 'inactive-device') {
    showIdle();
  } else if (currentPlayback?.item) {
    updatePlayback(currentPlayback);
    showState('player');
  } else {
    showState('loading');
  }
}

function reconcilePcMedia() {
  if (!state.showPcMedia || !mediaProvider?.songName) pcMediaSelected = false;
  if (showPcMediaIfAvailable()) return;
  if (displaySource === 'pc') restoreSpotifyView();
}

function showSpotifyFailure(message) {
  spotifyStatus = 'error';
  spotifyError = message;
  if (!showPcMediaIfAvailable()) restoreSpotifyView();
}

// ── Polling ───────────────────────────────────────────────────────
function startPolling() {
  if (pollTimer) return;
  pollTimer = true;
  currentInterval = state.pollingInterval;
  scheduleNextPoll(initialPollDelay());
}

function scheduleNextPoll(delay) {
  if (pollTimeout) clearTimeout(pollTimeout);
  pollTimeout = setTimeout(runPoll, delay);
}

// Compute the current adaptive interval based on state
function getAdaptiveInterval() {
  const base = Math.max(state.pollingInterval, 1000);

  // If we're in error backoff, keep the current (already increased) interval
  if (consecutiveErrors > 0) {
    return currentInterval;
  }

  // Playing → base interval
  if (isSessionAlive && !isPaused) return base;

  // Paused or no session: the longer nothing plays, the slower we poll.
  // A click, a page coming into view or playback starting resets the ramp.
  // Capped at 5 s so playback started elsewhere is detected within about 5 s
  return Math.max(base * 5, 5000);
}

// Jitter to avoid thundering-herd sync with other clients
function jitter(ms) {
  return ms + Math.floor(Math.random() * 500);
}

async function runPoll() {
  try {
    await runPollInner();
  } catch (e) {
    console.warn('[Spotify] Poll error:', e);
    lastError = 'Unexpected error: ' + e.message;
    showSpotifyFailure(lastError);
    scheduleNextPoll(jitter(Math.max(currentInterval, 5000)));
  }
}

async function runPollInner() {
  const waitLeft = rateLimitedUntil - Date.now();
  if (waitLeft > 0) {
    showSpotifyFailure('Rate limited by Spotify ' + rateLimitInfo + '. Next attempt in ' + formatWait(waitLeft) + '. ' + requestStats());
    scheduleNextPoll(Math.min(waitLeft + 500, 30000));
    return;
  }

  // Check if credentials are configured
  if (!state.clientId || !state.refreshToken) {
    spotifyStatus = 'noauth';
    spotifyError = 'Spotify is not configured.';
    if (!showPcMediaIfAvailable()) restoreSpotifyView();
    scheduleNextPoll(jitter(currentInterval));
    return;
  }

  const result = await fetchStatus();

  // result.auth === null means API unavailable (network / rate limit)
  if (result.auth === null) {
    consecutiveErrors++;
    if (consecutiveErrors >= 3) {
      // Back off aggressively
      currentInterval = Math.min(currentInterval * 2, 60000);
    }
    showSpotifyFailure(lastError || 'No response from Spotify (no details available)');
    scheduleNextPoll(jitter(currentInterval));
    return;
  }

  // Successful request — reset error counters
  consecutiveErrors = 0;
  spotifyError = '';
  setSpotifyErrorNotice('');
  if (rateLimitHits && Date.now() - lastRateLimitAt > RATE_LIMIT_DECAY_MS) { rateLimitHits = 0; saveNet(); }

  if (!result.active || !result.data) {
    spotifyStatus = 'inactive';
    showPcMediaIfAvailable();
    // No active playback. Spotify drops the active session after a while
    // even when the app is open, so look for any available device.
    // The device list is cached so an idle widget sends one request per poll, not two
    if (Date.now() - lastDeviceCheck >= DEVICE_CHECK_MS) {
      const found = await findDevice();
      if (found === undefined) {
        showSpotifyFailure(lastError || 'Spotify device lookup failed.');
        scheduleNextPoll(jitter(currentInterval));
        return;
      }
      lastDeviceCheck = Date.now();
      cachedDevice = found;
    }
    const device = cachedDevice;
    if (device) {
      idleDeviceId = device.id;
      isSessionAlive = true;
      isPaused = true;
      spotifyStatus = 'inactive-device';
    } else {
      idleDeviceId = null;
      isSessionAlive = false;
      isPaused = false;
      spotifyStatus = 'no-device';
    }
    if (!showPcMediaIfAvailable()) restoreSpotifyView();
    currentInterval = getAdaptiveInterval();
    scheduleNextPoll(jitter(currentInterval));
    return;
  }

  // Active playback
  idleDeviceId = null;
  isSessionAlive = true;
  isPaused = !result.data.is_playing;
  if (!isPaused) lastActiveAt = Date.now();
  lastDeviceCheck = 0;   // re-check devices the next time playback stops

  liveData = true;
  spotifyStatus = result.data.is_playing ? 'playing' : 'paused';
  if (spotifyStatus === 'playing') pcMediaSelected = false;
  updatePlayback(result.data);
  if (!showPcMediaIfAvailable()) {
    showState('player');
    if (queueVisible()) await refreshQueue(result.data.item?.id);
  }

  // Use adaptive interval
  currentInterval = getAdaptiveInterval();
  scheduleNextPoll(jitter(currentInterval));
}

// Find a device that can be started, preferring the active one
async function findDevice() {
  try {
    const response = await spotifyApi('/me/player/devices');
    if (response && response.ok) {
      const data = await response.json();
      const devices = data.devices || [];
      return devices.find(d => d.is_active) || devices.find(d => d.type === 'Computer') || devices[0] || null;
    }
    if (response) lastError = 'Spotify device lookup failed (' + response.status + ')';
  } catch (e) {
    console.warn('[Spotify] Device lookup failed:', e.message);
    lastError = 'Spotify device lookup failed: ' + e.message;
  }
  return undefined;
}

// A device exists but nothing is playing: show the last track as paused
function showIdle() {
  const hasTrack = !!currentPlayback?.item;
  dom.player.classList.toggle('idle-empty', !hasTrack);
  if (hasTrack) {
    updatePlayback({ ...currentPlayback, is_playing: false });
  } else {
    setTrackText(dom.trackName, 'Nothing playing');
    setTrackText(dom.trackArtist, 'Start something on Spotify');
    setTrackText(dom.trackAlbum, '');
    dom.trackAlbum.hidden = true;
    dom.playIcon.classList.remove('state-hidden');
    dom.pauseIcon.classList.add('state-hidden');
  }
  showState('player');
  if (queueVisible() && !hasTrack) renderQueue([]);
}

// Handle 429 rate-limit responses with exponential backoff
function handleRateLimit(retryAfterSec) {
  consecutiveErrors++;
  rateLimitHits++;
  // Retry-After may be unreadable from the widget, so escalate when it is missing
  // Escalation: 30s, 60s, 2m, 4m ... capped at 1h. Used on its own when Spotify gives no
  // Retry-After, and as a floor for repeat 429s so a short Retry-After cannot keep us hammering.
  const escalated = Math.min(30 * Math.pow(2, rateLimitHits - 1), 3600);
  const waitSec = retryAfterSec > 0 ? (rateLimitHits > 1 ? Math.max(retryAfterSec, escalated) : retryAfterSec) : escalated;
  const waitMs = waitSec * 1000;
  lastRateLimitAt = Date.now();
  rateLimitedUntil = lastRateLimitAt + waitMs;
  saveNet();
  console.warn('[Spotify] Rate limited. Pausing requests for', waitMs, 'ms');
}

// ── UI State Management ───────────────────────────────────────────
let shownState = 'loading';
function showState(name) {
  shownState = name;
  const states = ['loading', 'offline', 'nodevice', 'noauth', 'player', 'queue'];
  const playerOrQueue = name === 'player' || name === 'queue';
  const split = updateSplitLayout() && playerOrQueue;
  const pcSplit = name === 'player' && displaySource === 'pc'
    && window.innerWidth >= 700 && window.innerWidth <= 999 && window.innerHeight > 500
    && !document.documentElement.classList.contains('preview-mode');
  document.documentElement.classList.toggle('pc-split', pcSplit);
  dom.pcSpotifyPanel.hidden = !pcSplit;
  const fullIdle = isSplit() && !split && playerOrQueue;
  const visibleState = fullIdle ? 'player' : name;
  states.forEach(s => {
    const el = dom[s];
    if (el) {
      if (s === visibleState || (split && (s === 'player' || s === 'queue'))) {
        el.classList.remove('state-hidden');
        el.removeAttribute('hidden');
      } else {
        el.classList.add('state-hidden');
        el.setAttribute('hidden', '');
      }
    }
  });
  if (visibleState === 'player') scheduleScrollMeasurement();
}

// ── Playback Update ───────────────────────────────────────────────
function setTrackText(field, text) {
  const content = field.firstElementChild;
  if (content.textContent === text) return;
  field.classList.remove('is-scrolling');
  content.textContent = text;
  scheduleScrollMeasurement();
}

function scheduleScrollMeasurement() {
  if (scrollMeasureFrame !== null) return;
  scrollMeasureFrame = requestAnimationFrame(() => {
    scrollMeasureFrame = null;
    [dom.trackName, dom.trackArtist, dom.trackAlbum].forEach(field => {
      const width = field.getBoundingClientRect().width;
      if (!width || field.hidden) return;
      const distance = Math.max(0, field.firstElementChild.getBoundingClientRect().width - width);
      if (distance <= 0.5) {
        field.classList.remove('is-scrolling');
        return;
      }
      const distanceValue = distance.toFixed(2) + 'px';
      if (field.style.getPropertyValue('--scroll-distance') !== distanceValue) {
        field.style.setProperty('--scroll-distance', distanceValue);
        field.style.setProperty('--scroll-duration', Math.max(4, distance / 30 / 0.76).toFixed(2) + 's');
      }
      field.classList.add('is-scrolling');
    });
  });
}

function updateAlbumGradient() {
  const generation = ++backgroundArtGeneration;
  const rootStyle = document.documentElement.style;
  const colorProperty = index => '--album-gradient-color' + (index ? '-' + (index + 1) : '');
  const applyPalette = colors => {
    colors.forEach((color, index) => rootStyle.setProperty(colorProperty(index), color));
    rootStyle.setProperty('--album-queue-opacity', '45%');
  };
  for (let i = 0; i < 3; i++) rootStyle.removeProperty(colorProperty(i));
  rootStyle.removeProperty('--album-queue-opacity');
  if (!state.albumColors || !currentArt) return;
  if (currentArt === cachedColorArt && cachedArtColors) {
    applyPalette(cachedArtColors);
    return;
  }

  const art = currentArt;
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.onload = () => {
    if (generation !== backgroundArtGeneration) return;
    try {
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 32;
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context) throw new Error('Canvas is unavailable');
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
      const colorful = Array.from({ length: 12 }, () => ({ red: 0, green: 0, blue: 0, weight: 0 }));
      const neutral = Array.from({ length: 8 }, () => ({ red: 0, green: 0, blue: 0, weight: 0 }));
      let totalWeight = 0, colorfulWeight = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        const alpha = pixels[i + 3] / 255;
        if (!alpha) continue;
        const red = pixels[i], green = pixels[i + 1], blue = pixels[i + 2];
        const max = Math.max(red, green, blue);
        const min = Math.min(red, green, blue);
        const chroma = max - min;
        let bucket;
        if (chroma >= 30 && max >= 45) {
          let hue;
          if (max === red) hue = (green - blue) / chroma;
          else if (max === green) hue = 2 + (blue - red) / chroma;
          else hue = 4 + (red - green) / chroma;
          bucket = colorful[Math.floor(((hue + 6) % 6) * 2)];
          colorfulWeight += alpha;
        } else {
          bucket = neutral[Math.floor((red + green + blue) / 3 / 32)];
        }
        bucket.red += red * alpha;
        bucket.green += green * alpha;
        bucket.blue += blue * alpha;
        bucket.weight += alpha;
        totalWeight += alpha;
      }
      if (!totalWeight) throw new Error('Artwork is transparent');
      const hasColor = colorfulWeight >= totalWeight * 0.05;
      const buckets = (hasColor ? colorful : neutral)
        .map((bucket, index) => ({ ...bucket, index }))
        .sort((a, b) => b.weight - a.weight);
      const selected = [buckets[0]];
      if (hasColor) {
        for (const bucket of buckets.slice(1)) {
          if (selected.length === 3 || bucket.weight < totalWeight * 0.05) break;
          if (selected.every(chosen => {
            const distance = Math.abs(chosen.index - bucket.index);
            return Math.min(distance, 12 - distance) >= 2;
          })) selected.push(bucket);
        }
      }
      cachedColorArt = art;
      const darkness = hasColor ? 0.5 : 0.35;
      cachedArtColors = selected.map(bucket =>
        `rgb(${Math.round(bucket.red / bucket.weight * darkness)}, ${Math.round(bucket.green / bucket.weight * darkness)}, ${Math.round(bucket.blue / bucket.weight * darkness)})`);
      applyPalette(cachedArtColors);
    } catch (error) {
      console.warn('[Spotify] Could not read artwork colours:', error.message);
    }
  };
  image.onerror = () => {
    if (generation === backgroundArtGeneration) console.warn('[Spotify] Could not load artwork colours.');
  };
  image.src = art;
}

function renderTrackInfo(item) {
  setTrackText(dom.trackName, item.name || '-');
  setTrackText(dom.trackArtist, item.artists ? item.artists.join(', ') : '-');
  const releaseYear = typeof item.album_release_date === 'string'
    ? item.album_release_date.match(/^\d{4}(?=-|$)/)?.[0] : null;
  const album = [item.album_name, releaseYear].filter(Boolean).join(' · ');
  setTrackText(dom.trackAlbum, album);
  dom.trackAlbum.hidden = !album;

  const art = item.album_art || null;
  dom.albumCover.classList.toggle('has-art', !!art);
  if (art !== currentArt) {
    currentArt = art;
    if (currentArt) {
      document.documentElement.style.setProperty('--album-art', `url(${JSON.stringify(currentArt)})`);
    } else {
      document.documentElement.style.removeProperty('--album-art');
    }
    updateAlbumGradient();
  }
}

function updatePlayback(data) {
  currentPlayback = data;
  displaySource = 'spotify';
  dom.player.classList.remove('pc-media');
  dom.mediaSource.hidden = true;
  if (data.item) {
    dom.player.classList.remove('idle-empty');
    renderTrackInfo(data.item);
  }
  
  // Play/Pause button
  if (data.is_playing) {
    dom.playIcon.classList.add('state-hidden');
    dom.pauseIcon.classList.remove('state-hidden');
  } else {
    dom.playIcon.classList.remove('state-hidden');
    dom.pauseIcon.classList.add('state-hidden');
  }
  
  progressBase = data.is_playing && data.progress_ms != null ? { ms: data.progress_ms, at: Date.now() } : null;

  saveSnapshot(false);   // throttled

  // Progress (only if not seeking)
  if (!isSeeking && data.progress_ms != null && data.item?.duration_ms) {
    const pct = (data.progress_ms / data.item.duration_ms) * 100;
    dom.progressFill.style.width = pct + '%';
    dom.progressThumb.style.left = pct + '%';
    dom.timeCurrent.textContent = formatTime(data.progress_ms);
    dom.timeTotal.textContent = formatTime(data.item.duration_ms);
  }
  
  // Shuffle
  dom.btnShuffle.dataset.active = data.shuffle_state ? 'true' : 'false';
  
  // Repeat
  dom.btnRepeat.dataset.active = data.repeat_state !== 'off' ? 'true' : 'false';
  dom.repeatIndicator.hidden = data.repeat_state !== 'track';
  dom.repeatIndicator.textContent = '1';
  
  // Volume
  if (data.device && data.device.volume_percent != null && !isDraggingVolume) {
    const vol = data.device.volume_percent;
    dom.volumeFill.style.width = vol + '%';
    dom.volumeThumb.style.left = vol + '%';
  }
}

// ── Queue ─────────────────────────────────────────────────────────
async function refreshQueue(trackId) {
  const trackChanged = trackId !== lastQueueTrackId;
  if (!trackChanged && Date.now() - lastQueueFetch < QUEUE_REFRESH_MS) return;
  lastQueueFetch = Date.now();
  const items = await fetchQueue();
  if (!items) {
    if (queueJson === null) {
      dom.queueEmpty.textContent = 'Queue unavailable';
      dom.queueEmpty.hidden = false;
    }
    return;
  }
  lastQueueTrackId = trackId;
  renderQueue(items, trackChanged);
}

let lastQueueItems = [];
let queueJson = null;

function renderQueue(items, resetScroll = true) {
  lastQueueItems = items;
  // Unchanged list: leave the rows alone, rebuilding them reloads every cover image
  const json = JSON.stringify(items);
  if (json === queueJson) return;
  queueJson = json;
  const scrollTop = dom.queueList.scrollTop;
  dom.queueList.textContent = '';
  dom.queueEmpty.textContent = 'Queue is empty';
  dom.queueEmpty.hidden = items.length > 0;
  items.forEach((t) => {
    const li = document.createElement('li');
    const art = document.createElement('img');
    art.className = 'queue-art';
    art.alt = '';
    if (t.art) art.src = t.art;
    const text = document.createElement('div');
    text.className = 'queue-text';
    const name = document.createElement('div');
    name.className = 'queue-title';
    name.textContent = t.name || '-';
    const artist = document.createElement('div');
    artist.className = 'queue-artist';
    artist.textContent = t.artists.length ? t.artists.join(', ') : '-';
    text.append(name, artist);
    li.append(art, text);
    dom.queueList.appendChild(li);
  });
  // Keep the user's scroll position across the periodic refresh
  dom.queueList.scrollTop = resetScroll ? 0 : scrollTop;
}

// ── Snapshot of what is on screen ─────────────────────────────────
// iCUE reloads the widget on every page switch. The last look and the last playback are kept in
// localStorage and shown straight away on load, until the first poll answers.
const SNAPSHOT_KEY = 'spotify:snapshot';
const SNAPSHOT_MAX_AGE_MS = 60 * 60 * 1000;
const SNAPSHOT_STYLE_KEYS = ['splitView', 'showPcMedia', 'albumColors', 'backgroundColor', 'bgTransparency',
  'songInfoColor', 'playBtnColor', 'prevNextColor', 'activeBtnColor', 'barFillColor'];
let lastSnapshotAt = 0;
let liveData = false;   // true once Spotify has answered; a restored snapshot must not be re-saved as fresh

function loadSnapshot() {
  try { return JSON.parse(localStorage.getItem(SNAPSHOT_KEY)); } catch (e) { return null; }
}

function saveSnapshot(force = true) {
  const now = Date.now();
  if (!force && now - lastSnapshotAt < 3000) return;
  lastSnapshotAt = now;
  try {
    const prev = loadSnapshot() || {};
    const snap = { settings: {}, playback: prev.playback || null, queue: prev.queue || [], ts: prev.ts || 0 };
    SNAPSHOT_STYLE_KEYS.forEach(k => { snap.settings[k] = state[k]; });
    if (liveData && currentPlayback && currentPlayback.item) {
      // Progress at this moment, not at the last poll
      let progress = currentPlayback.progress_ms;
      if (progressBase) progress = Math.min(progressBase.ms + (now - progressBase.at), currentPlayback.item.duration_ms || Infinity);
      snap.playback = { ...currentPlayback, progress_ms: progress };
      snap.queue = lastQueueItems;
      snap.ts = now;
    }
    localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(snap));
  } catch (e) { /* storage unavailable */ }
}

// Returns true when a snapshot was shown
function restoreSnapshot() {
  const snap = loadSnapshot();
  if (!snap || !snap.playback || !snap.playback.item || Date.now() - snap.ts > SNAPSHOT_MAX_AGE_MS) return false;
  Object.assign(state, snap.settings);
  applyStyle();
  const pb = { ...snap.playback };
  // A track that was playing has moved on since the snapshot
  if (pb.is_playing && pb.progress_ms != null) {
    pb.progress_ms = Math.min(pb.progress_ms + (Date.now() - snap.ts), pb.item.duration_ms || Infinity);
  }
  updatePlayback(pb);
  if (queueVisible()) renderQueue(snap.queue || []);
  showState('player');
  return true;
}

// The widget size can change (resize in iCUE): re-evaluate split view
window.addEventListener('resize', () => {
  applyStyle();
  showState(shownState);
  if (queueVisible()) lastQueueFetch = 0;
});

window.addEventListener('pagehide', () => saveSnapshot());
document.addEventListener('visibilitychange', () => { if (document.hidden) saveSnapshot(); });

// Fill in progress between polls so slower polling still looks smooth
setInterval(() => {
  const item = currentPlayback?.item;
  if (!progressBase || isSeeking || !item?.duration_ms) return;
  const ms = Math.min(progressBase.ms + (Date.now() - progressBase.at), item.duration_ms);
  const pct = (ms / item.duration_ms) * 100;
  dom.progressFill.style.width = pct + '%';
  dom.progressThumb.style.left = pct + '%';
  dom.timeCurrent.textContent = formatTime(ms);
}, 500);

// ── Controls ──────────────────────────────────────────────────────
dom.btnPlay.addEventListener('click', async () => {
  if (displaySource === 'pc' && mediaProvider) {
    mediaProvider.triggerPlayPause();
    return;
  }
  if (currentPlayback?.is_playing) {
    await sendControl('/me/player/pause', 'PUT');
  } else {
    // With no active session the device must be named to wake it
    const q = idleDeviceId ? `?device_id=${encodeURIComponent(idleDeviceId)}` : '';
    await sendControl('/me/player/play' + q, 'PUT');
  }
});

dom.btnPcSpotify.addEventListener('click', resumeSpotifyFromPc);

dom.btnNext.addEventListener('click', async () => {
  await sendControl('/me/player/next', 'POST');
});

dom.btnPrev.addEventListener('click', async () => {
  await sendControl('/me/player/previous', 'POST');
});

dom.btnShuffle.addEventListener('click', async () => {
  const newState = dom.btnShuffle.dataset.active !== 'true';
  await sendControl(`/me/player/shuffle?state=${newState}`, 'PUT');
  dom.btnShuffle.dataset.active = newState ? 'true' : 'false';
});

dom.btnRepeat.addEventListener('click', async () => {
  const current = dom.btnRepeat.dataset.active === 'true' 
    ? (dom.repeatIndicator.hidden ? 'context' : 'track') 
    : 'off';
  const next = current === 'off' ? 'context' : current === 'context' ? 'track' : 'off';
  await sendControl(`/me/player/repeat?state=${next}`, 'PUT');
  dom.btnRepeat.dataset.active = next !== 'off' ? 'true' : 'false';
  dom.repeatIndicator.hidden = next !== 'track';
});

// ── Seek ──────────────────────────────────────────────────────────
let seekPending = null;

dom.progressBar.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  isSeeking = true;
  seekMove(e);
  document.addEventListener('pointermove', seekMove);
  document.addEventListener('pointerup', seekEnd);
});

function seekMove(e) {
  const rect = dom.progressBar.getBoundingClientRect();
  let x = (e.clientX - rect.left) / rect.width;
  x = Math.max(0, Math.min(1, x));
  dom.progressFill.style.width = (x * 100) + '%';
  dom.progressThumb.style.left = (x * 100) + '%';
  
  if (currentPlayback?.item?.duration_ms) {
    dom.timeCurrent.textContent = formatTime(x * currentPlayback.item.duration_ms);
  }
  
  seekPending = x;
}

function seekEnd() {
  document.removeEventListener('pointermove', seekMove);
  document.removeEventListener('pointerup', seekEnd);
  isSeeking = false;
  
  if (seekPending != null && currentPlayback?.item?.duration_ms) {
    const pos = Math.round(seekPending * currentPlayback.item.duration_ms);
    sendControl(`/me/player/seek?position_ms=${pos}`, 'PUT');
    seekPending = null;
  }
}

// ── Volume ────────────────────────────────────────────────────────
let volumePending = null;

dom.volumeBar.addEventListener('pointerdown', (e) => {
  e.preventDefault();
  isDraggingVolume = true;
  volumeMove(e);
  document.addEventListener('pointermove', volumeMove);
  document.addEventListener('pointerup', volumeEnd);
});

function volumeMove(e) {
  const rect = dom.volumeBar.getBoundingClientRect();
  let x = (e.clientX - rect.left) / rect.width;
  x = Math.max(0, Math.min(1, x));
  dom.volumeFill.style.width = (x * 100) + '%';
  dom.volumeThumb.style.left = (x * 100) + '%';
  volumePending = Math.round(x * 100);
}

function volumeEnd() {
  document.removeEventListener('pointermove', volumeMove);
  document.removeEventListener('pointerup', volumeEnd);
  isDraggingVolume = false;
  
  if (volumePending != null) {
    sendControl(`/me/player/volume?volume_percent=${volumePending}`, 'PUT');
    volumePending = null;
  }
}

function formatWait(ms) {
  const s = Math.ceil(ms / 1000);
  if (s >= 3600) return Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm';
  if (s >= 60) return Math.floor(s / 60) + 'm ' + (s % 60) + 's';
  return s + 's';
}

// ── Helpers ───────────────────────────────────────────────────────
function formatTime(ms) {
  if (!ms && ms !== 0) return '0:00';
  const totalSec = Math.floor(ms / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec.toString().padStart(2, '0')}`;
}

// ── Init ──────────────────────────────────────────────────────────
if (document.fonts) document.fonts.addEventListener('loadingdone', scheduleScrollMeasurement);
window.pluginMediadataproviderEvents = { onInitialized: initPcMedia };
if (window.pluginMediadataprovider_initialized) initPcMedia();

// Show the last known view straight away; "Connecting..." only when there is nothing saved
snapshotShown = restoreSnapshot();
if (!snapshotShown) showState('loading');
discoverPcMedia();
updatePcMediaAvailability();
reconcilePcMedia();

// Start after a short delay to let iCUE settings apply
setTimeout(() => {
  startPolling();
}, 300);

// Poll again right away when the page comes back into view (page switch on the
// display), instead of waiting out a long idle interval or a stalled timer
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && pollTimer) { lastActiveAt = Date.now(); scheduleNextPoll(initialPollDelay()); }
});