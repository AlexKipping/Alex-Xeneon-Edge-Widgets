'use strict';

// ── Update check ──────────────────────────────────────────────────
// Looks for a newer GitHub release every 6 hours. Keep WIDGET_VERSION in sync
// with manifest.json.
const WIDGET_VERSION = '1.0.3';
const UPDATE_TAG_PREFIX = 'XE-Sports-Tracker-v';
const UPDATE_API_URL = 'https://api.github.com/repos/AlexKipping/Alex-Xeneon-Edge-Widgets/releases?per_page=30';
const UPDATE_CHECK_MS = 6 * 60 * 60 * 1000;
const UPDATE_STORAGE_KEY = 'xeSportsTrackerUpdateCheck';

function updateFetch(url, options = {}) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 10000);
    return fetch(url, { ...options, signal: ctl.signal }).finally(() => clearTimeout(timer));
}

function parseVersion(v) {
    const parts = String(v).replace(/^v/i, '').split('.').map(n => parseInt(n, 10));
    return parts.length >= 1 && parts.every(n => Number.isFinite(n)) ? parts : null;
}

function isNewerVersion(candidate, current) {
    const a = parseVersion(candidate), b = parseVersion(current);
    if (!a || !b) return false;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const x = a[i] || 0, y = b[i] || 0;
        if (x !== y) return x > y;
    }
    return false;
}

function loadUpdateCache() {
    try { return JSON.parse(localStorage.getItem(UPDATE_STORAGE_KEY)) || {}; } catch (e) { return {}; }
}

function saveUpdateCache(cache) {
    try { localStorage.setItem(UPDATE_STORAGE_KEY, JSON.stringify(cache)); } catch (e) { /* storage unavailable */ }
}

function showUpdateNotice(latest) {
    const el = document.getElementById('update-notice');
    if (!el) return;
    if (latest && isNewerVersion(latest, WIDGET_VERSION)) {
        el.textContent = 'Update available: v' + latest;
        el.hidden = false;
    } else {
        el.hidden = true;
    }
}

async function checkForUpdate() {
    const cache = loadUpdateCache();
    showUpdateNotice(cache.latest);
    if (cache.checkedAt && Date.now() - cache.checkedAt < UPDATE_CHECK_MS) return;
    try {
        const res = await updateFetch(UPDATE_API_URL, { headers: { Accept: 'application/vnd.github+json' } });
        if (!res.ok) throw new Error('HTTP ' + res.status);
        const releases = await res.json();
        let latest = null;
        for (const r of releases) {
            if (r.draft || r.prerelease || !String(r.tag_name).startsWith(UPDATE_TAG_PREFIX)) continue;
            const v = String(r.tag_name).slice(UPDATE_TAG_PREFIX.length);
            if (parseVersion(v) && (!latest || isNewerVersion(v, latest))) latest = v;
        }
        saveUpdateCache({ checkedAt: Date.now(), latest });
        showUpdateNotice(latest);
    } catch (e) {
        // Offline or rate limited: try again on the next scheduled check
        saveUpdateCache({ ...cache, checkedAt: Date.now() - UPDATE_CHECK_MS + 15 * 60 * 1000 });
    }
}

setTimeout(checkForUpdate, 5000);
setInterval(checkForUpdate, 30 * 60 * 1000);
