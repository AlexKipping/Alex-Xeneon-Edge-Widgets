'use strict';

// Shell: sport switcher, enable/disable per sport and automatic switching after inactivity.
const Shell = (function () {
    const switcher = document.getElementById('sport-tabs');
    const slot = document.getElementById('sport-slot');
    let active = null;            // currently shown sport
    let enabledList = [];
    let started = false;
    let idleTimer = null;
    let lastStartSport = null;
    const initialised = new Set();

    const byId = id => Sports.list.find(s => s.id === id);
    const section = s => document.getElementById('sport-' + s.id);

    function computeEnabled() {
        let list = Sports.list.filter(s => prop(s.enabledProp, true) !== false);
        if (!list.length) list = Sports.list.slice(0, 1);   // never leave the widget empty
        return list;
    }

    // Colours of the last session, applied before iCUE delivers the settings, so a page reload
    // does not first paint the default red header line and white text.
    const STYLE_KEY = 'shell:style';
    try {
        const st = JSON.parse(localStorage.getItem(STYLE_KEY));
        if (st) {
            const r = document.documentElement.style;
            if (st.accent) { r.setProperty('--accent', st.accent); r.setProperty('--accent-dim', st.accentDim || st.accent); }
            if (st.text) { r.setProperty('--text-main', st.text); r.setProperty('--text', st.text); }
            if (st.bg) { r.setProperty('--background-color', st.bg); r.setProperty('--bg-transparency', st.bgTransparency + '%'); }
        }
    } catch (e) { /* ignore */ }
    function saveStyle(patch) {
        try {
            const st = JSON.parse(localStorage.getItem(STYLE_KEY)) || {};
            localStorage.setItem(STYLE_KEY, JSON.stringify(Object.assign(st, patch)));
        } catch (e) { /* ignore */ }
    }

    // Background image / video of the sport on screen (media-selector setting of that sport)
    const mediaViewer = typeof MediaViewer !== 'undefined'
        ? new MediaViewer({ container: document.getElementById('media-background'), onMediaError: e => console.warn('[media]', e && e.message) })
        : null;
    function applyMedia() {
        if (!mediaViewer || !active || !active.mediaProp) return;
        const op = Number(prop(active.mediaProp.replace('BackgroundMedia', 'ImageOpacity'), 100));
        document.getElementById('media-background').style.opacity = (isNaN(op) ? 100 : Math.min(100, Math.max(0, op))) / 100;
        const br = Number(prop(active.mediaProp.replace('BackgroundMedia', 'ImageBrightness'), 100));
        document.getElementById('media-background').style.filter = 'brightness(' + (isNaN(br) ? 100 : Math.min(200, Math.max(0, br))) / 100 + ')';
        const m = prop(active.mediaProp, undefined);
        if (!m || typeof m !== 'object' || !m.pathToAsset) { mediaViewer.clear(); return; }
        mediaViewer.loadMedia({
            path: m.pathToAsset, baseWidth: m.baseWidth, baseHeight: m.baseHeight,
            scale: m.scale, positionX: m.positionX, positionY: m.positionY, angle: m.angle
        });
    }
    window.addEventListener('resize', applyMedia);

    function show(s) {
        if (active === s) return;
        const first = !active;
        if (active) {
            const old = section(active);
            old.classList.remove('active', 'fade');
            old.insertBefore(active.controls, old.firstChild);   // park the controls back in their section
        }
        active = s;
        section(s).classList.add('active');
        if (!first) section(s).classList.add('fade');
        slot.replaceChildren(s.controls);
        applyAccent();
        renderSwitcher();
        applyMedia();
        if (s.onShow) s.onShow();
    }

    function applyAccent() {
        if (!active) return;
        const accent = String(prop(active.accentProp, active.defaultAccent));
        const root = document.documentElement.style;
        const dim = /^#[0-9a-f]{6}$/i.test(accent) ? accent + '26' : accent;
        root.setProperty('--accent', accent);
        root.setProperty('--accent-dim', dim);
        saveStyle({ accent, accentDim: dim });
    }

    let switcherHtml = '';
    function renderSwitcher() {
        switcher.hidden = enabledList.length < 2;
        const html = enabledList.map(s =>
            '<button class="sport-tab' + (s === active ? ' active' : '') + '" data-sport="' + esc(s.id) + '">' + esc(s.label) + '</button>'
        ).join('');
        if (html !== switcherHtml) { switcherHtml = html; switcher.innerHTML = html; }   // unchanged: leave the buttons alone
    }

    switcher.addEventListener('click', e => {
        const b = e.target.closest('.sport-tab');
        if (!b) return;
        const s = byId(b.dataset.sport);
        if (s) show(s);
    });

    // Any touch, click, scroll or key press counts as activity and restarts the countdown.
    function restartIdle() {
        clearTimeout(idleTimer);
        idleTimer = null;
        if (prop('autoSwitch', true) === false || enabledList.length < 2) return;
        const secs = Math.max(5, Number(prop('idleSeconds', 120)) || 120);
        idleTimer = setTimeout(() => {
            const i = enabledList.indexOf(active);
            const skipEmpty = prop('skipEmptySports', false) === true;
            // Next sport in order; with "skip" on, sports reporting no upcoming matches are passed over
            for (let step = 1; step < enabledList.length; step++) {
                const s = enabledList[(i + step) % enabledList.length];
                if (skipEmpty && s.hasUpcoming && s.hasUpcoming() === false) continue;
                show(s);
                break;
            }
            restartIdle();
        }, secs * 1000);
    }
    ['pointerdown', 'touchstart', 'wheel', 'keydown'].forEach(ev =>
        document.addEventListener(ev, restartIdle, { capture: true, passive: true }));

    function applyProps() {
        const root = document.documentElement.style;
        const text = prop('textColor', '#FFFFFF');
        root.setProperty('--text-main', text);
        root.setProperty('--text', text);
        // Background: colour plus transparency (0 = solid, 100 = fully see-through, the default)
        const bg = String(prop('backgroundColor', '#000000'));
        const bgT = Math.min(100, Math.max(0, Number(prop('transparency', 100))));
        root.setProperty('--background-color', bg);
        root.setProperty('--bg-transparency', (isNaN(bgT) ? 100 : bgT) + '%');
        saveStyle({ text, bg, bgTransparency: isNaN(bgT) ? 100 : bgT });

        enabledList = computeEnabled();
        enabledList.forEach(s => {
            if (!initialised.has(s.id)) { initialised.add(s.id); s.start(); }
        });
        enabledList.forEach(s => s.applyProps());

        const ss = prop('startSport', Sports.list[0].id);
        if (ss !== lastStartSport) {
            lastStartSport = ss;
            const s = byId(ss);
            if (s && enabledList.includes(s)) show(s);
        }
        if (!active || !enabledList.includes(active)) show(enabledList[0]);
        applyAccent();
        renderSwitcher();
        applyMedia();
        restartIdle();
    }

    function start() {
        if (started) return;
        started = true;
        applyProps();
    }

    return { start, applyProps };
})();
