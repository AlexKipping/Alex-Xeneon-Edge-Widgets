'use strict';

const App = (() => {
    const $ = id => document.getElementById(id);
    const el = { loc: $('loc'), hm: $('hm'), sec: $('sec'), ampm: $('ampm'), date: $('date'), icon: $('icon'), temp: $('temp'), cond: $('cond'), hourly: $('hourly'), hourlyPanel: $('hourlyPanel'), hourlyTitle: $('hourlyTitle'), daily: $('daily'), dailyPanel: $('dailyPanel'), dailyTitle: $('dailyTitle'), dailyStatus: $('dailyStatus'), chips: $('chips'), telemetryPanel: $('telemetryPanel'), clockBox: $('clockBox'), nowBox: $('nowBox'), canvas: $('scene'), scrim: $('scrim') };

    let started = false, data = null, stale = false, error = '', lastFetchKey = '', fetchTimer = 0, retryTimer = 0, clockTimer = 0, fetching = false;
    let derived = null, lastIconKey = '';

    const on = (name, def) => prop(name, def) !== false;     // switches arrive as booleans

    // ---------- icons (own SVG, animated with CSS) ----------
    const CLOUD = 'M18 47h28a9.5 9.5 0 0 0 1.6-18.9A14.5 14.5 0 0 0 20.2 27 10.6 10.6 0 0 0 18 47z';
    const sun = (cx, cy, r) => {
        let rays = '';
        for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4; rays += '<line x1="' + (cx + Math.cos(a) * (r + 3)).toFixed(1) + '" y1="' + (cy + Math.sin(a) * (r + 3)).toFixed(1) + '" x2="' + (cx + Math.cos(a) * (r + 7)).toFixed(1) + '" y2="' + (cy + Math.sin(a) * (r + 7)).toFixed(1) + '"/>'; }
        return '<g class="spin" style="transform-origin:' + cx + 'px ' + cy + 'px"><g stroke="#ffc933" stroke-width="2.6" stroke-linecap="round">' + rays + '</g></g><circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="#ffc933"/>';
    };
    let moonPhase = { c: -1, s: 1 };                          // set from the live data before icons are built
    const moon = (cx, cy, r) => {
        const d = Weather.moonShape(moonPhase.c, moonPhase.s >= 0 ? 1 : -1, 16).map((p, i) => (i ? 'L' : 'M') + (cx + p[0] * r).toFixed(1) + ' ' + (cy + p[1] * r).toFixed(1)).join('') + 'z';
        return '<circle cx="' + cx + '" cy="' + cy + '" r="' + r + '" fill="#f3efd6" fill-opacity="0.18"/><path d="' + d + '" fill="#f3efd6"/>';
    };
    const cloud = (fill, dx, dy, s) => '<g transform="translate(' + (dx || 0) + ' ' + (dy || 0) + ') scale(' + (s || 1) + ')"><path d="' + CLOUD + '" fill="' + (fill || '#e9eff7') + '"/></g>';
    const streaks = (col, n) => { let s = '<g stroke="' + col + '" stroke-width="3" stroke-linecap="round">'; for (let i = 0; i < n; i++) s += '<line class="drip d' + i + '" x1="' + (23 + i * 9) + '" y1="50" x2="' + (20 + i * 9) + '" y2="57"/>'; return s + '</g>'; };

    function iconSvg(kind, isDay) {
        let b = '';
        const body = isDay ? sun(24, 22, 9) : moon(24, 22, 10);
        switch (kind) {
            case 'clear':   b = isDay ? sun(32, 32, 12) : moon(32, 32, 14); break;
            case 'partly':  b = body + cloud('#e9eff7', 2, 2, 0.95); break;
            case 'cloud':   b = cloud('#cfd8e4', -2, -3, 0.9) + cloud('#eef2f8', 4, 3, 0.95); break;
            case 'fog':     b = cloud('#cfd8e4', 0, -6, 0.95) + '<g stroke="#dfe6ef" stroke-width="3" stroke-linecap="round"><line class="slide" x1="14" y1="46" x2="46" y2="46"/><line class="slide s2" x1="20" y1="53" x2="52" y2="53"/></g>'; break;
            case 'drizzle': b = cloud('#cfd8e4', 0, -6, 0.95) + streaks('#8cc6ff', 2); break;
            case 'rain':    b = cloud('#bcc7d6', 0, -6, 0.95) + streaks('#6cb6ff', 3); break;
            case 'thunder': b = cloud('#a9b5c6', 0, -7, 0.95) + '<path class="bolt" d="M33 40l-7 11h6l-3 9 10-13h-6l4-7z" fill="#ffd84a"/>'; break;
            case 'snow':    b = cloud('#d6deea', 0, -6, 0.95) + '<g fill="#fff"><circle class="flake" cx="24" cy="52" r="2.4"/><circle class="flake f2" cx="33" cy="55" r="2.4"/><circle class="flake f3" cx="42" cy="52" r="2.4"/></g>'; break;
            case 'sleet':   b = cloud('#c4cedb', 0, -6, 0.95) + streaks('#6cb6ff', 2) + '<g fill="#fff"><circle class="flake" cx="42" cy="53" r="2.4"/></g>'; break;
            default:        b = cloud('#e9eff7');
        }
        return '<svg viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg">' + b + '</svg>';
    }

    // ---------- formatting ----------
    const fmtTemp = v => (v == null ? '--' : Math.round(v) + '°');
    const dirName = d => ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'][Math.round((d % 360) / 45) % 8];
    function hhmm(localStr, use24) {
        const t = localStr.slice(11, 16);
        if (use24) return t;
        let h = +t.slice(0, 2); const m = t.slice(3), ap = h >= 12 ? 'PM' : 'AM';
        h = h % 12 || 12;
        return h + ':' + m + ' ' + ap;
    }
    function hourLabel(localStr, use24) {
        const h = +localStr.slice(11, 13);
        if (use24) return String(h).padStart(2, '0');
        return (h % 12 || 12) + (h >= 12 ? 'p' : 'a');
    }

    // ---------- clock ----------
    let fmtKey = '', fmtTime = null, fmtDate = null, lastForecastHour = null;
    function updateClock() {
        const use24 = on('use24h', true), tz = on('clockLocation', false) && data && data.raw.timezone ? data.raw.timezone : undefined;
        const key = use24 + '|' + tz;
        if (key !== fmtKey) {
            fmtKey = key;
            const o = { hour: use24 ? '2-digit' : 'numeric', minute: '2-digit', second: '2-digit', hourCycle: use24 ? 'h23' : 'h12', timeZone: tz };
            try { fmtTime = new Intl.DateTimeFormat('en-GB', o); fmtDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long', timeZone: tz }); }
            catch (e) { fmtTime = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: use24 ? 'h23' : 'h12' }); fmtDate = new Intl.DateTimeFormat(undefined, { weekday: 'long', day: 'numeric', month: 'long' }); }
        }
        const now = new Date(), p = {};
        fmtTime.formatToParts(now).forEach(x => { p[x.type] = x.value; });
        el.hm.textContent = p.hour + ':' + p.minute;
        el.sec.textContent = ':' + p.second;
        el.ampm.textContent = use24 ? '' : String(p.dayPeriod || '').toUpperCase();
        el.date.textContent = fmtDate.format(now);
    }
    function scheduleClock() {
        clearTimeout(clockTimer);
        updateClock();
        if (data) {
            const hour = Math.floor((Date.now() + (data.raw.utc_offset_seconds || 0) * 1000) / 3600000);
            if (hour !== lastForecastHour) {
                lastForecastHour = hour;
                renderWeather();
            }
        }
        clockTimer = setTimeout(scheduleClock, 1000 - (Date.now() % 1000) + 5);
    }

    // ---------- render weather ----------
    const TELEMETRY_DEFAULTS = ['highlow', 'precip', 'uv', 'sunrise', 'sunset', 'none', 'none', 'none', 'none', 'none'];
    const P = d => '<svg class="ci" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">' + d + '</svg>';
    const CHIP_ICONS = {
        feels: P('<path d="M10 14.5V5a2 2 0 0 1 4 0v9.5a4 4 0 1 1-4 0z"/><path d="M12 9v7"/>'),
        highlow: P('<path d="M7 20V5M7 5l-3 3M7 5l3 3M17 4v15M17 19l-3-3M17 19l3-3"/>'),
        wind: P('<path d="M3 9h10a3 3 0 1 0-3-3M3 15h14a3 3 0 1 1-3 3M3 12h7"/>'),
        humidity: P('<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/>'),
        pressure: P('<path d="M4 16a8 8 0 1 1 16 0"/><path d="M12 16l4-5"/><circle cx="12" cy="16" r="1"/>'),
        precip: P('<path d="M7 15a4 4 0 0 1-.5-7.9A5.5 5.5 0 0 1 17 8a3.5 3.5 0 0 1 0 7"/><path d="M9 18l-1 3M13 18l-1 3M17 18l-1 3"/>'),
        clouds: P('<path d="M7 18a4 4 0 0 1-.5-7.9A5.5 5.5 0 0 1 17 10a4 4 0 0 1 0 8z"/>'),
        visibility: P('<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
        uv: P('<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>'),
        sunrise: P('<path d="M3 18h18M7 18a5 5 0 0 1 10 0M12 4v6M9 7l3-3 3 3"/>'),
        sunset: P('<path d="M3 18h18M7 18a5 5 0 0 1 10 0M12 10V4M9 7l3 3 3-3"/>')
    };
    let chipIcons = true;
    function chip(label, value, icon) {
        return '<div class="chip' + (chipIcons ? ' hasci' : '') + '" title="' + label + '"><span class="k">' + label + '</span><span class="v">' + value + '</span>' + (chipIcons ? CHIP_ICONS[icon] : '') + '</div>';
    }

    function renderWeather() {
        const preview = prop('previewWeather', 'live'), ptime = prop('previewTime', 'live'), pmoon = prop('previewMoon', 'live');
        if (!data) {
            el.temp.textContent = '--';
            el.cond.textContent = error || 'Loading weather...';
            el.icon.innerHTML = ''; el.hourly.innerHTML = ''; el.chips.innerHTML = '';
            el.daily.innerHTML = ''; el.hourlyPanel.hidden = true; el.dailyPanel.hidden = true; el.telemetryPanel.hidden = true;
            lastIconKey = '';
            return;
        }
        const r = data.raw, c = r.current, imp = data.opts.imperial, use24 = on('use24h', true);
        derived = Weather.derive(data, preview === 'live' ? '' : preview, ptime === 'live' ? '' : ptime, pmoon === 'live' ? '' : pmoon);
        const d = derived;

        Scene.setState(d.scene);

        el.loc.textContent = on('showLocation', true) ? (data.place.name || String(prop('city', ''))) : '';
        el.temp.textContent = fmtTemp(c.temperature_2m);
        el.cond.textContent = on('showCondition', true) ? d.text + (stale ? ' (offline)' : '') : '';

        moonPhase = d.moon;
        const iconKey = d.kind + (d.isDay ? 'd' : 'n') + (d.isDay ? '' : d.moon.c.toFixed(2) + d.moon.s);
        if (iconKey !== lastIconKey) { el.icon.innerHTML = iconSvg(d.kind, d.isDay); lastIconKey = iconKey; }

        const day = r.daily, di = d.di, hr = r.hourly, hi = d.hi;
        const selected = new Set(TELEMETRY_DEFAULTS.map((fallback, i) => prop('telemetry' + (i + 1), fallback)));
        const showPrecip = selected.has('precip');
        const readings = {
            highlow: () => chip('Hi / Lo', fmtTemp(day.temperature_2m_max[di]) + ' / ' + fmtTemp(day.temperature_2m_min[di]), 'highlow'),
            precip: () => {
                const pp = hr.precipitation_probability ? hr.precipitation_probability[hi] : null;
                const amt = c.precipitation || 0;
                return chip('Precip.', (pp != null ? Math.round(pp) + '<small>%</small>' : '--') + (amt > 0 ? '<small> ' + amt.toFixed(imp ? 2 : 1) + (imp ? ' in' : ' mm') + '</small>' : ''), 'precip');
            },
            uv: () => {
                const u = hr.uv_index && hr.uv_index[hi];
                return chip('UV index', u == null ? '--' : u.toFixed(1), 'uv');
            },
            sunrise: () => chip('Sunrise', hhmm(day.sunrise[di], use24), 'sunrise'),
            sunset: () => chip('Sunset', hhmm(day.sunset[di], use24), 'sunset'),
            feels: () => chip('Feels', fmtTemp(c.apparent_temperature), 'feels'),
            wind: () => {
                const wu = { kmh: 'km/h', ms: 'm/s', mph: 'mph', kn: 'kn' }[data.opts.windUnit] || 'km/h';
                return chip('Wind', Math.round(c.wind_speed_10m) + '<small> ' + wu + ' ' + dirName(c.wind_direction_10m) + '</small>', 'wind');
            },
            humidity: () => chip('Humidity', Math.round(c.relative_humidity_2m) + '<small>%</small>', 'humidity'),
            pressure: () => chip('Pressure', imp ? (c.pressure_msl * 0.02953).toFixed(2) + '<small> inHg</small>' : Math.round(c.pressure_msl) + '<small> hPa</small>', 'pressure'),
            clouds: () => chip('Clouds', Math.round(c.cloud_cover) + '<small>%</small>', 'clouds'),
            visibility: () => {
                const v = hr.visibility && hr.visibility[hi];
                return chip('Visib.', v == null ? '--' : imp ? (v / 1609.34).toFixed(1) + '<small> mi</small>' : (v / 1000).toFixed(v >= 10000 ? 0 : 1) + '<small> km</small>', 'visibility');
            }
        };
        const chips = [];
        chipIcons = on('showChipIcons', true);
        for (const key of selected) {
            if (key === 'none') continue;
            if (Object.hasOwn(readings, key)) chips.push(readings[key]());
            else console.warn('[weather] Unknown telemetry option:', key);
        }
        el.chips.innerHTML = chips.join('');
        el.telemetryPanel.hidden = chips.length === 0;

        // Hourly strip starts at the next full hour.
        if (on('showHourly', true)) {
            let h = '';
            for (let i = 1; i <= 12 && hi + i < hr.time.length; i++) {
                const j = hi + i, hc = Weather.info(hr.weather_code[j]);
                const t = hr.time[j];
                const dayIndex = day.time.indexOf(t.slice(0, 10));
                const dayH = t >= day.sunrise[dayIndex] && t < day.sunset[dayIndex];
                const pp = hr.precipitation_probability ? hr.precipitation_probability[j] : null;
                h += '<div class="hour"><span class="ht">' + hourLabel(t, use24) + '</span><span class="hi">' + iconSvg(hc.k, dayH) + '</span><span class="hv">' + fmtTemp(hr.temperature_2m[j]) + '</span>' +
                    (showPrecip ? '<span class="hp">' + (pp == null ? '--' : Math.round(pp) + '%') + '</span>' : '') + '</div>';
            }
            el.hourly.innerHTML = h;
            el.hourlyPanel.hidden = !h;
        } else { el.hourly.innerHTML = ''; el.hourlyPanel.hidden = true; }

        const today = new Date(Date.now() + (r.utc_offset_seconds || 0) * 1000).toISOString().slice(0, 10);
        const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short', timeZone: 'UTC' });
        const days = [];
        if (on('showDaily', true)) {
            for (let j = 0; j < day.time.length && days.length < 6; j++) {
                if (day.time[j] <= today || !day.weather_code || day.weather_code[j] == null) continue;
                const info = Weather.info(day.weather_code[j]);
                const label = weekday.format(new Date(day.time[j] + 'T12:00:00Z'));
                const pp = day.precipitation_probability_max ? day.precipitation_probability_max[j] : null;
                days.push('<div class="day" title="' + info.t + '"><span class="di">' + iconSvg(info.k, true) + '</span><span class="dt">' + label + '</span>' +
                    (showPrecip ? '<span class="dp">' + (pp == null ? '--' : Math.round(pp) + '%') + '</span>' : '') +
                    '<span class="dv">' + fmtTemp(day.temperature_2m_max[j]) + '<span class="low"> / ' + fmtTemp(day.temperature_2m_min[j]) + '</span></span></div>');
            }
        }
        el.daily.innerHTML = days.join('');
        el.daily.hidden = days.length === 0;
        el.dailyStatus.hidden = days.length !== 0;
        el.dailyPanel.hidden = !on('showDaily', true);
        fit();
    }

    // ---------- layout ----------
    function layout() {
        const w = document.documentElement.clientWidth || window.innerWidth, h = document.documentElement.clientHeight || window.innerHeight;
        const ratio = w / Math.max(1, h);
        const cls = ratio >= 2.5 ? 'wide' : ratio >= 1.4 || (w >= 600 && h > 400) ? 'mid' : 'small';
        document.body.className = cls + (on('showClock', true) ? '' : ' noclock');
        const u = cls === 'small' ? Math.min(w / 92, h / 108) : cls === 'mid' ? Math.min(h / 100, w / 175) : Math.min(h / 100, w / 330);
        document.documentElement.style.setProperty('--u', Math.max(2.2, u).toFixed(2) + 'px');
        Scene.resize(w, h);
        fit();
    }

    // Drop trailing details before forecast hours, keeping the daily outlook intact.
    function fit() {
        const ui = $('ui');
        el.hm.style.fontSize = '';
        const time = $('time'), width = el.hm.getBoundingClientRect().width;
        if (width && time.scrollWidth > time.clientWidth) {
            const font = parseFloat(getComputedStyle(el.hm).fontSize);
            const available = time.clientWidth - (time.scrollWidth - width) - 1;
            el.hm.style.fontSize = Math.max(64, Math.floor(font * available / width)) + 'px';
        }
        el.hourlyPanel.hidden = el.hourly.children.length === 0;
        [el.hourly, el.chips].forEach(box => { Array.from(box.children).forEach(c => { c.hidden = false; }); });
        const visible = box => Array.from(box.children).filter(c => c.getClientRects().length);
        const over = () => [ui, el.hourly, el.chips, $('side'), el.nowBox].some(b => b.getClientRects().length && (b.scrollWidth > b.clientWidth + 1 || b.scrollHeight > b.clientHeight + 1));
        let guard = 40;
        while (over() && guard-- > 0) {
            const hc = visible(el.hourly), cc = visible(el.chips);
            if (cc.length > 2) cc[cc.length - 1].hidden = true;
            else if (hc.length > 0) hc[hc.length - 1].hidden = true;
            else break;
        }
        const count = visible(el.hourly).length;
        el.hourlyPanel.hidden = count === 0;
        el.hourlyTitle.textContent = 'Next ' + count + (count === 1 ? ' hour' : ' hours');
        const days = visible(el.daily).length;
        el.dailyTitle.textContent = days ? 'Next ' + days + (days === 1 ? ' day' : ' days') : 'Next days';
    }

    // ---------- data ----------
    function settingsKey() {
        return [String(prop('city', 'Copenhagen')).trim(), prop('unitSystem', 'metric'), prop('windUnit', 'kmh')].join('|');
    }

    async function refresh(force) {
        if (fetching) return;
        const key = settingsKey();
        fetching = true;
        try {
            const place = await Weather.geocode(prop('city', 'Copenhagen'));
            const fresh = await Weather.fetchWeather(place, { imperial: prop('unitSystem', 'metric') === 'imperial', windUnit: prop('windUnit', 'kmh') });
            if (key !== settingsKey()) { fetching = false; return refresh(); }
            data = fresh; stale = false; error = '';
            Weather.saveCache(key, data);
            lastFetchKey = key;
            clearTimeout(retryTimer);
        } catch (e) {
            console.warn('[weather]', e && e.message);
            stale = !!data;
            if (!data) error = e && /not found/i.test(e.message) ? 'Location not found' : 'Weather unavailable';
            clearTimeout(retryTimer);
            retryTimer = setTimeout(() => refresh(), 60000);
        }
        fetching = false;
        renderWeather(); scheduleClock();
    }

    function scheduleRefresh() {
        clearInterval(fetchTimer);
        const m = Math.max(5, Number(prop('refreshMinutes', 15)) || 15);
        fetchTimer = setInterval(() => refresh(), m * 60000);
    }

    function applyProps() {
        const root = document.documentElement.style;
        root.setProperty('--text', String(prop('textColor', '#FFFFFF')));
        root.setProperty('--accent', String(prop('accentColor', '#7cc0ff')));
        const clamp100 = v => Math.min(100, Math.max(0, Number(v) || 0));
        const tr = clamp100(prop('transparency', 0));
        const bg = String(prop('backgroundColor', '#000000'));
        // rgba() instead of color-mix(): works in every Chromium version iCUE may embed
        const withAlpha = (c, al) => {
            const m = String(c).trim().match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i);
            if (!m) return c;
            let h = m[1]; if (h.length === 3) h = h.split('').map(x => x + x).join('');
            const n = parseInt(h.slice(0, 6), 16), a8 = h.length === 8 ? parseInt(h.slice(6), 16) / 255 : 1;
            return 'rgba(' + (n >> 16) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + (al * a8).toFixed(3) + ')';
        };
        const solid = 1 - tr / 100;
        document.documentElement.style.background = 'transparent';
        document.body.style.background = withAlpha(bg, solid);
        el.canvas.style.opacity = String(clamp100(prop('sceneOpacity', 100)) / 100 * solid);
        el.scrim.style.opacity = String(Math.min(100, Math.max(0, Number(prop('textShade', 50)))) / 50 * solid);
        root.setProperty('--text-sub', withAlpha(String(prop('textColor', '#FFFFFF')), 0.68));
        el.clockBox.classList.toggle('hide-time', !on('showClock', true));
        el.clockBox.classList.toggle('hide-date', !on('showDate', true));
        el.clockBox.classList.toggle('hide-sec', !on('showSeconds', false));
        el.nowBox.classList.toggle('hide-icon', !on('showIcon', true));
        updateClock();

        Scene.setSpeed(prop('animSpeed', 60));
        Scene.setQuality(prop('animQuality', 'normal'), Number(prop('animIntensity', 100)));
        layout();

        const key = settingsKey();
        if (key !== lastFetchKey) {
            const cached = Weather.loadCache(key);
            if (cached) { data = cached; stale = true; }
            refresh(true);
        }
        scheduleRefresh();
        renderWeather(); scheduleClock();
    }

    function start() {
        if (started) return;
        started = true;
        window.addEventListener('resize', () => { layout(); });
        document.addEventListener('visibilitychange', () => { if (!document.hidden) { updateClock(); renderWeather(); } });
        Scene.start();
        const cached = Weather.loadCache(settingsKey());
        if (cached) { data = cached; stale = true; }
        applyProps();
        // Keep sunrise/sunset-driven scene values current between refreshes.
        setInterval(() => { if (data) renderWeather(); }, 120000);
    }

    return { start, applyProps };
})();
