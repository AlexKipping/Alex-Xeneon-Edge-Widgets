'use strict';

function parseWidgetVersion(version) {
    const text = String(version).replace(/^v/i, '');
    if (!/^\d+(?:\.\d+)*$/.test(text)) return null;
    const parts = text.split('.').map(Number);
    return parts.every(Number.isSafeInteger) ? parts : null;
}

function isWidgetVersionNewer(candidate, current) {
    const a = parseWidgetVersion(candidate);
    const b = parseWidgetVersion(current);
    if (!a || !b) return false;
    for (let i = 0; i < Math.max(a.length, b.length); i++) {
        const x = a[i] || 0;
        const y = b[i] || 0;
        if (x !== y) return x > y;
    }
    return false;
}

function findLatestWidgetRelease(releases, tagPrefix) {
    let latest = null;
    for (const release of releases) {
        if (!release || release.draft || release.prerelease || !String(release.tag_name).startsWith(tagPrefix)) continue;
        const version = String(release.tag_name).slice(tagPrefix.length);
        if (parseWidgetVersion(version) && (!latest || isWidgetVersionNewer(version, latest))) latest = version;
    }
    return latest;
}

function widgetReleaseUrl(tagPrefix, version) {
    return 'https://github.com/AlexKipping/Alex-Xeneon-Edge-Widgets/releases/tag/' +
        encodeURIComponent(tagPrefix + version);
}

function createWidgetUpdateChecker(config) {
    const updateApiUrl = 'https://api.github.com/repos/AlexKipping/Alex-Xeneon-Edge-Widgets/releases?per_page=30';
    const updateCheckMs = 6 * 60 * 60 * 1000;

    function fetchWithTimeout(url, options = {}) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), config.timeoutMs);
        return fetch(url, { ...options, signal: controller.signal }).finally(() => clearTimeout(timer));
    }

    function loadCache() {
        try { return JSON.parse(localStorage.getItem(config.storageKey)) || {}; } catch (e) { return {}; }
    }

    function saveCache(cache) {
        try { localStorage.setItem(config.storageKey, JSON.stringify(cache)); } catch (e) { /* storage unavailable */ }
    }

    function showNotice(latest) {
        const element = document.getElementById('update-notice');
        if (!element) return;
        if (latest && isWidgetVersionNewer(latest, config.version)) {
            element.href = widgetReleaseUrl(config.tagPrefix, latest);
            element.textContent = 'Update available: v' + latest;
            element.hidden = false;
        } else {
            element.hidden = true;
            element.removeAttribute('href');
        }
    }

    async function checkForUpdate() {
        const cache = loadCache();
        showNotice(cache.latest);
        if (cache.checkedAt && Date.now() - cache.checkedAt < updateCheckMs) return;
        try {
            const response = await fetchWithTimeout(updateApiUrl, {
                headers: { Accept: 'application/vnd.github+json' },
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const releases = await response.json();
            const latest = findLatestWidgetRelease(releases, config.tagPrefix);
            saveCache({ checkedAt: Date.now(), latest });
            showNotice(latest);
        } catch (e) {
            saveCache({ ...cache, checkedAt: Date.now() - updateCheckMs + 15 * 60 * 1000 });
        }
    }

    return { checkForUpdate, showCachedNotice: () => showNotice(loadCache().latest) };
}

function startWidgetUpdateCheck(config) {
    const checker = createWidgetUpdateChecker(config);
    checker.showCachedNotice();
    setTimeout(checker.checkForUpdate, 5000);
    setInterval(checker.checkForUpdate, 30 * 60 * 1000);
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = { parseWidgetVersion, isWidgetVersionNewer, findLatestWidgetRelease, widgetReleaseUrl, startWidgetUpdateCheck };
}
