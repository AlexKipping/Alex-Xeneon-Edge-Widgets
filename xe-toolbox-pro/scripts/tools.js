/* Timer / stopwatch, world clock and energy prices.
   Uses the helpers and state from main.js ($, load, save, prop, fit, S, showToast, setTab). */

const ZONE_NAMES = {'Asia/Dubai':'Abu Dhabi / Dubai','Africa/Addis_Ababa':'Addis Ababa','Australia/Adelaide':'Adelaide','Africa/Algiers':'Algiers','Europe/Amsterdam':'Amsterdam','America/Anchorage':'Anchorage','Europe/Athens':'Athens','Pacific/Auckland':'Auckland','Asia/Baghdad':'Baghdad','Asia/Bangkok':'Bangkok','Europe/Belgrade':'Belgrade','Europe/Berlin':'Berlin','America/Bogota':'Bogota','Australia/Brisbane':'Brisbane','Europe/Brussels':'Brussels','Europe/Bucharest':'Bucharest','Europe/Budapest':'Budapest','America/Argentina/Buenos_Aires':'Buenos Aires','Africa/Cairo':'Cairo','Africa/Casablanca':'Casablanca','America/Chicago':'Chicago','Europe/Copenhagen':'Copenhagen','America/Denver':'Denver','Asia/Dhaka':'Dhaka','Europe/Dublin':'Dublin','America/Halifax':'Halifax','Europe/Helsinki':'Helsinki','Asia/Ho_Chi_Minh':'Ho Chi Minh City','Asia/Hong_Kong':'Hong Kong','Pacific/Honolulu':'Honolulu','Europe/Istanbul':'Istanbul','Asia/Jakarta':'Jakarta','Asia/Jerusalem':'Jerusalem','Africa/Johannesburg':'Johannesburg','Asia/Karachi':'Karachi','Asia/Kathmandu':'Kathmandu','Asia/Kuala_Lumpur':'Kuala Lumpur','Europe/Kyiv':'Kyiv','Africa/Lagos':'Lagos','America/Lima':'Lima','Europe/Lisbon':'Lisbon','Europe/London':'London','America/Los_Angeles':'Los Angeles','Europe/Madrid':'Madrid','Asia/Manila':'Manila','Australia/Melbourne':'Melbourne','America/Mexico_City':'Mexico City','Europe/Moscow':'Moscow','Asia/Kolkata':'Mumbai / Delhi','Africa/Nairobi':'Nairobi','America/New_York':'New York','Europe/Oslo':'Oslo','Australia/Perth':'Perth','America/Phoenix':'Phoenix','Europe/Prague':'Prague','Atlantic/Reykjavik':'Reykjavik','Europe/Riga':'Riga','Asia/Riyadh':'Riyadh','Europe/Rome':'Rome','America/Santiago':'Santiago','America/Sao_Paulo':'Sao Paulo','Asia/Seoul':'Seoul','Asia/Shanghai':'Shanghai','Asia/Singapore':'Singapore','Europe/Sofia':'Sofia','Europe/Stockholm':'Stockholm','Australia/Sydney':'Sydney','Asia/Taipei':'Taipei','Europe/Tallinn':'Tallinn','Asia/Tehran':'Tehran','Asia/Tokyo':'Tokyo','America/Toronto':'Toronto','UTC':'UTC','America/Vancouver':'Vancouver','Europe/Vienna':'Vienna','Europe/Vilnius':'Vilnius','Europe/Warsaw':'Warsaw','Europe/Zurich':'Zurich'};

const ICON_SUN = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/></svg>';
const ICON_MOON = '<svg viewBox="0 0 24 24"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>';

const p2 = n => String(n).padStart(2, '0');
const hhmm = ms => { const d = new Date(ms); return p2(d.getHours()) + ':' + p2(d.getMinutes()); };

/* ================= Timer ================= */

const tm = Object.assign({ state: 'idle', entry: '', endAt: 0, remain: 0 }, load('timer', {}));
const sw = Object.assign({ running: false, startedAt: 0, acc: 0, laps: [] }, load('sw', {}));
const tmUI = { mode: 'timer', lastLen: 0, swLastLen: 0 };

// A timer that ran out while the widget was closed shows as finished, without an alarm.
if (tm.state === 'running' && Date.now() >= tm.endAt) { tm.state = 'done'; tm.remain = 0; }

function saveTimer() { save('timer', { state: tm.state, entry: tm.entry, endAt: tm.endAt, remain: tm.remain }); }
function saveSw() { save('sw', { running: sw.running, startedAt: sw.startedAt, acc: sw.acc, laps: sw.laps }); }

function fmtHMS(sec) {
    const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
    return (h > 0 ? h + ':' + p2(m) : p2(m)) + ':' + p2(s);
}
function entrySeconds(entry) {
    const s = entry.padStart(6, '0');
    return Number(s.slice(0, 2)) * 3600 + Number(s.slice(2, 4)) * 60 + Number(s.slice(4, 6));
}
function entryText(entry) {
    const s = entry.padStart(6, '0');
    return (entry.length > 4 ? s.slice(0, 2) + ':' : '') + s.slice(2, 4) + ':' + s.slice(4, 6);
}
function secondsToEntry(sec) {
    const h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = sec % 60;
    return String(h * 10000 + m * 100 + s);
}
function fmtSW(ms) {
    const cs = Math.floor(ms / 10);
    const h = Math.floor(cs / 360000), m = Math.floor(cs / 6000) % 60, s = Math.floor(cs / 100) % 60;
    return (h > 0 ? h + ':' : '') + p2(m) + ':' + p2(s) + '.' + p2(cs % 100);
}
function swElapsed() { return sw.acc + (sw.running ? Date.now() - sw.startedAt : 0); }

/* Alarm sound */
let audioCtx = null, alarmTimer = 0;
function beep() {
    try {
        audioCtx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
        if (audioCtx.state === 'suspended') audioCtx.resume();
        const t = audioCtx.currentTime;
        [0, 0.25, 0.5].forEach(d => {
            const o = audioCtx.createOscillator(), g = audioCtx.createGain();
            o.frequency.value = 880;
            g.gain.setValueAtTime(0.0001, t + d);
            g.gain.exponentialRampToValueAtTime(0.25, t + d + 0.02);
            g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.18);
            o.connect(g); g.connect(audioCtx.destination);
            o.start(t + d); o.stop(t + d + 0.2);
        });
    } catch (e) { /* no audio available */ }
}
function stopAlarm() { clearInterval(alarmTimer); alarmTimer = 0; }
function startAlarm() {
    stopAlarm();
    let n = 0;
    beep();
    alarmTimer = setInterval(() => { if (++n >= 8) stopAlarm(); else beep(); }, 2500);
}

function timerFinished() {
    tm.state = 'done';
    tm.remain = 0;
    saveTimer();
    startAlarm();
    if (S.tab !== 'timer') {
        if (S.enabled.timer) { tmUI.mode = 'timer'; setTab('timer'); }
        else showToast('Timer finished');
    }
    renderTimer();
}

function timerKey(k) {
    if (/^[0-9]+$/.test(k) || k === 'back') {
        if (tm.state !== 'idle') return;
        if (k === 'back') tm.entry = tm.entry.slice(0, -1);
        else {
            let e = tm.entry + k;
            e = e.replace(/^0+/, '');
            if (e.length > 6) return;
            tm.entry = e;
        }
    } else if (k === 'reset') {
        stopAlarm();
        if (tm.state === 'idle') tm.entry = '';
        tm.state = 'idle';
    } else if (k === 'start') {
        const now = Date.now();
        if (tm.state === 'idle') {
            const secs = entrySeconds(tm.entry);
            if (!secs) return;
            tm.endAt = now + secs * 1000;
            tm.state = 'running';
        } else if (tm.state === 'running') {
            tm.remain = Math.max(0, tm.endAt - now);
            tm.state = 'paused';
        } else if (tm.state === 'paused') {
            tm.endAt = now + tm.remain;
            tm.state = 'running';
        } else { // done
            stopAlarm();
            tm.state = 'idle';
        }
    } else return;
    saveTimer();
    renderTimer();
}

function setPreset(sec) {
    stopAlarm();
    tm.state = 'idle';
    tm.entry = secondsToEntry(sec);
    saveTimer();
    renderTimer();
}

function swKey(k) {
    if (k === 'start') {
        if (sw.running) { sw.acc = swElapsed(); sw.running = false; }
        else { sw.startedAt = Date.now(); sw.running = true; }
    } else if (k === 'lap') {
        if (sw.running) {
            const total = swElapsed();
            const prev = sw.laps.length ? sw.laps[0].total : 0;
            sw.laps.unshift({ n: sw.laps.length + 1, total: total, split: total - prev });
            if (sw.laps.length > 200) sw.laps.length = 200;
        } else if (sw.acc > 0) {
            sw.acc = 0; sw.laps = [];
        } else return;
    } else return;
    saveSw();
    renderStopwatch();
    renderLaps();
}

function setTimerMode(mode) {
    tmUI.mode = mode;
    renderTimer();
    renderStopwatch();
    renderLaps();
}

function renderTimer() {
    if (S.tab !== 'timer') return;
    const isTimer = tmUI.mode === 'timer';
    document.querySelectorAll('[data-tm]').forEach(b => b.classList.toggle('on', b.dataset.tm === tmUI.mode));
    $('tm-presets').hidden = !isTimer;
    $('tm-pad').hidden = !isTimer;
    $('sw-pad').hidden = isTimer;
    $('sw-laps').hidden = isTimer;
    $('view-timer').dataset.mode = tmUI.mode;
    if (!isTimer) { renderStopwatch(); renderLaps(); return; }

    const pad = $('tm-pad');
    pad.dataset.state = tm.state;
    const disp = $('tm-display');
    disp.classList.toggle('alarm', tm.state === 'done');
    $('tm-label').textContent = { idle: 'Set a time', running: 'Running', paused: 'Paused', done: "Time's up" }[tm.state];
    $('tm-start').textContent = { idle: 'Start', running: 'Pause', paused: 'Resume', done: 'Dismiss' }[tm.state];
    pad.querySelector('[data-t="reset"]').textContent = tm.state === 'idle' ? 'Clear' : 'Reset';
    const secs = entrySeconds(tm.entry);
    $('tm-start').disabled = tm.state === 'idle' && secs === 0;
    document.querySelectorAll('#tm-presets .chip').forEach(c => {
        c.classList.toggle('on', tm.state === 'idle' && secs === Number(c.dataset.preset));
    });
    renderTimerTime();
}

function renderTimerTime() {
    if (tmUI.mode !== 'timer') return;
    let text;
    if (tm.state === 'idle') text = entryText(tm.entry);
    else if (tm.state === 'running') text = fmtHMS(Math.max(0, Math.ceil((tm.endAt - Date.now()) / 1000)));
    else if (tm.state === 'paused') text = fmtHMS(Math.ceil(tm.remain / 1000));
    else text = '00:00';
    const el = $('tm-time');
    if (el.textContent !== text) el.textContent = text;
    if (text.length !== tmUI.lastLen) { tmUI.lastLen = text.length; fit(el); }
}

function renderStopwatch() {
    if (tmUI.mode !== 'stopwatch') return;
    const ms = swElapsed();
    const text = fmtSW(ms);
    $('tm-label').textContent = sw.running ? 'Running' : (ms > 0 ? 'Stopped' : 'Stopwatch');
    $('tm-display').classList.remove('alarm');
    const el = $('tm-time');
    if (el.textContent !== text) el.textContent = text;
    if (text.length !== tmUI.swLastLen) { tmUI.swLastLen = text.length; fit(el); }
    const lap = $('sw-lap'), st = $('sw-start');
    lap.textContent = sw.running ? 'Lap' : (ms > 0 ? 'Reset' : 'Lap');
    lap.disabled = !sw.running && ms === 0;
    st.textContent = sw.running ? 'Stop' : (sw.acc > 0 ? 'Resume' : 'Start');
}

function renderLaps() {
    if (tmUI.mode !== 'stopwatch') return;
    const el = $('sw-laps');
    el.textContent = '';
    if (!sw.laps.length) {
        const d = document.createElement('div');
        d.className = 'history-empty';
        d.textContent = 'No laps yet';
        el.appendChild(d);
        return;
    }
    sw.laps.forEach(l => {
        const row = document.createElement('div');
        row.className = 'lap';
        const a = document.createElement('span'); a.textContent = 'Lap ' + l.n;
        const b = document.createElement('span'); b.textContent = '+' + fmtSW(l.split);
        const c = document.createElement('b'); c.textContent = fmtSW(l.total);
        row.appendChild(a); row.appendChild(b); row.appendChild(c);
        el.appendChild(row);
    });
}

/* ================= World clock ================= */

const CLOCK_DEFAULTS = ['local', 'Europe/London', 'America/New_York', 'Asia/Tokyo', 'none', 'none', 'none', 'none'];
const clk = { zones: CLOCK_DEFAULTS.slice(), h24: true, localZone: 'pc', lang: 'pc', sig: '', cards: [], lastMin: -1, limit: 4, localWall: null };

// Medium and larger widgets (taller than 500px) show up to 8 clocks, small ones show 4.
function clockLimit() { return window.innerHeight > 500 ? 8 : 4; }
function clockLocale() { return clk.lang === 'pc' ? undefined : clk.lang; }
function localTz() { return clk.localZone === 'pc' ? undefined : clk.localZone; }

function localZoneName() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (e) { return undefined; }
}
function cityOf(zone) {
    if (zone === 'local') {
        const z = clk.localZone === 'pc' ? localZoneName() : clk.localZone;
        return z ? (ZONE_NAMES[z] || z.split('/').pop().replace(/_/g, ' ')) : 'Local';
    }
    return ZONE_NAMES[zone] || zone.split('/').pop().replace(/_/g, ' ');
}

function buildClocks() {
    const grid = $('clock-grid');
    grid.textContent = '';
    clk.cards = [];
    clk.limit = clockLimit();
    try {
        clk.localWall = new Intl.DateTimeFormat('en-US', { timeZone: localTz(), year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' });
    } catch (e) { clk.localWall = null; }
    clk.zones.slice(0, clk.limit).forEach(z => {
        if (z === 'none') return;
        const tz = z === 'local' ? localTz() : z;
        let timeFmt, wallFmt, dateFmt, tzFmt;
        try {
            timeFmt = new Intl.DateTimeFormat(clk.h24 ? 'en-GB' : 'en-US', { timeZone: tz, hour: clk.h24 ? '2-digit' : 'numeric', minute: '2-digit', hourCycle: clk.h24 ? 'h23' : 'h12' });
            wallFmt = new Intl.DateTimeFormat('en-US', { timeZone: tz, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric', hourCycle: 'h23' });
            dateFmt = new Intl.DateTimeFormat(clockLocale(), { timeZone: tz, weekday: 'short', day: 'numeric', month: 'short' });
            tzFmt = new Intl.DateTimeFormat('en-GB', { timeZone: tz, timeZoneName: 'short' });
        } catch (e) { return; } // unknown zone or language on this system
        const root = document.createElement('div');
        root.className = 'cc panel';
        root.innerHTML = '<div class="cc-top"><span class="cc-ico"></span><span class="cc-city"></span></div>' +
            '<div class="cc-time"><span class="cc-hm"></span></div>' +
            '<div class="cc-date"></div><div class="cc-tz"></div><div class="cc-off"></div>';
        root.querySelector('.cc-city').textContent = cityOf(z);
        grid.appendChild(root);
        clk.cards.push({
            zone: z, root: root, timeFmt: timeFmt, wallFmt: wallFmt, dateFmt: dateFmt, tzFmt: tzFmt,
            ico: root.querySelector('.cc-ico'), hm: root.querySelector('.cc-hm'),
            date: root.querySelector('.cc-date'), tz: root.querySelector('.cc-tz'), off: root.querySelector('.cc-off'), day: null
        });
    });
    grid.classList.toggle('many', clk.cards.length > 4);
    clk.lastMin = -1;
}

function partsOf(fmt, d) {
    const o = {};
    fmt.formatToParts(d).forEach(p => { o[p.type] = p.value; });
    return o;
}

// Offset from UTC in minutes of the zone a "wall clock" formatter was created for.
function offsetMin(fmt, now) {
    const w = partsOf(fmt, now);
    const wallMs = Date.UTC(+w.year, +w.month - 1, +w.day, +w.hour, +w.minute, +w.second);
    return Math.round((wallMs - Math.floor(now.getTime() / 1000) * 1000) / 60000);
}

function renderClocks(force) {
    if (S.tab !== 'clock') return;
    const now = new Date();
    const min = Math.floor(now.getTime() / 60000);
    if (!force && min === clk.lastMin) return;
    clk.lastMin = min;
    const localOff = clk.localWall ? offsetMin(clk.localWall, now) : -now.getTimezoneOffset();
    clk.cards.forEach(c => {
        const t = partsOf(c.timeFmt, now);
        const hm = t.hour + ':' + t.minute + (clk.h24 ? '' : ' ' + (t.dayPeriod || '').toUpperCase());
        if (c.hm.textContent !== hm) c.hm.textContent = hm;
        c.date.textContent = c.dateFmt.format(now);
        const w = partsOf(c.wallFmt, now);
        const zoneOff = offsetMin(c.wallFmt, now);
        const diff = zoneOff - localOff;
        // Time zone name and offset from UTC, e.g. "CET · UTC+1"
        const abbr = partsOf(c.tzFmt, now).timeZoneName || '';
        const za = Math.abs(zoneOff);
        const utc = 'UTC' + (zoneOff < 0 ? '−' : '+') + Math.floor(za / 60) + (za % 60 ? ':' + p2(za % 60) : '');
        c.tz.textContent = (/^(GMT|UTC)/.test(abbr) ? '' : abbr + ' · ') + utc;
        let txt;
        if (c.zone === 'local') txt = 'Local time';
        else if (diff === 0) txt = 'Same as local time';
        else {
            const a = Math.abs(diff), h = Math.floor(a / 60), m = a % 60;
            txt = (diff > 0 ? '+' : '−') + h + (m ? ':' + p2(m) : '') + ' h';
        }
        c.off.textContent = txt;
        const day = +w.hour >= 6 && +w.hour < 18;
        if (c.day !== day) { c.day = day; c.ico.innerHTML = day ? ICON_SUN : ICON_MOON; }
    });
}

function fitClocks() { clk.cards.forEach(c => fit(c.root.querySelector('.cc-time'))); }
/* ================= Energy prices ================= */

const en = { region: 'DK2', currency: 'area', vat: 0, dec: 2, data: null, state: 'loading', day: 'today', sel: 0, hours: [], busy: false, stale: false };
const EN_SRC = { DK: 'elprisenligenu.dk', SE: 'elprisetjustnu.se', NO: 'hvakosterstrommen.no', DE: 'aWATTar', AT: 'aWATTar', NL: 'EnergyZero', FI: 'spot-hinta.fi', ES: 'REE', UK: 'Octopus Agile (retail)' };
// Typical energy use (kWh) per run or per hour; used for the cost estimates when an hour is selected.
const APPLIANCES = [
    { name: 'Washing machine', note: '1 load', kwh: 0.9 },
    { name: 'Tumble dryer', note: '1 load', kwh: 2.5 },
    { name: 'Dishwasher', note: '1 cycle', kwh: 1.1 },
    { name: 'Oven', note: '1 hour', kwh: 2.0 },
    { name: 'PC', note: '1 hour', kwh: 0.2 },
    { name: 'TV', note: '1 hour', kwh: 0.1 }
];
const EN_CUR = { DK: 'DKK', SE: 'SEK', NO: 'NOK', DE: 'EUR', AT: 'EUR', NL: 'EUR', FI: 'EUR', ES: 'EUR', UK: 'GBP' };
const REGION_CUR = { DK: 'DKK', SE: 'SEK', NO: 'NOK', GB: 'GBP', US: 'USD', CH: 'CHF', PL: 'PLN', CZ: 'CZK', CA: 'CAD', AU: 'AUD', JP: 'JPY', CN: 'CNY', IN: 'INR',
    AT: 'EUR', BE: 'EUR', CY: 'EUR', DE: 'EUR', EE: 'EUR', ES: 'EUR', FI: 'EUR', FR: 'EUR', GR: 'EUR', HR: 'EUR', IE: 'EUR', IT: 'EUR', LT: 'EUR', LU: 'EUR', LV: 'EUR', MT: 'EUR', NL: 'EUR', PT: 'EUR', SK: 'EUR', SI: 'EUR' };

// Currency of the region the PC is set to, or null when unknown.
function pcCurrency() {
    try { return REGION_CUR[new Intl.Locale(navigator.language).maximize().region] || null; } catch (e) { return null; }
}

// Chosen currency: the code to show and how to get a price per kWh in it from a data point.
// Sources deliver the area currency and EUR; other currencies use the exchange rates from the converter.
function resolveEnergyCurrency(cc) {
    const area = EN_CUR[cc];
    let want = en.currency === 'eur' ? 'EUR' : en.currency;
    if (want === 'area') want = area;
    else if (want === 'pc') want = pcCurrency() || area;
    if (want === area) return { code: area, conv: p => p.p, rates: false };
    const r = S.rates;
    // Points with a published EUR price (all but the UK) convert from that, the others from the area currency.
    if (r && r[want] && r.EUR && r[area]) {
        return { code: want, rates: true, conv: p => (isFinite(p.eur) ? p.eur * r[want] / r.EUR : p.p * r[want] / r[area]) };
    }
    if (want === 'EUR' && area !== 'GBP') return { code: 'EUR', conv: p => p.eur, rates: false };
    return { code: area, conv: p => p.p, rates: true, pending: true }; // rates not loaded yet: show the area currency meanwhile
}

function localKey(ms) { const d = new Date(ms); return d.getFullYear() + '-' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()); }

async function loadEnergyPoints(cc, area) {
    const DAY = 864e5, now = Date.now();
    const d0 = new Date(now);
    d0.setHours(0, 0, 0, 0);
    const from = d0.getTime(), till = from + 2 * DAY; // local midnight today until the end of tomorrow
    const iso = ms => new Date(ms).toISOString();
    const json = async url => { const r = await fetch(url); return r.ok ? r.json() : null; };
    // Sets each point's end time from the start of the next one.
    const close = pts => {
        pts.sort((a, b) => a.s - b.s);
        pts.forEach((p, i) => { p.e = i < pts.length - 1 ? pts[i + 1].s : p.s + (i > 0 ? p.s - pts[i - 1].s : 3600e3); });
        return pts;
    };
    let pts;

    if (cc === 'DK' || cc === 'SE' || cc === 'NO') {
        // One JSON file per day and price area, same format for all three sources.
        const base = { DK: 'https://www.elprisenligenu.dk/api/v1/prices/', SE: 'https://www.elprisetjustnu.se/api/v1/prices/', NO: 'https://www.hvakosterstrommen.no/api/v1/prices/' }[cc];
        const field = { DK: 'DKK_per_kWh', SE: 'SEK_per_kWh', NO: 'NOK_per_kWh' }[cc];
        const get = async ms => {
            const d = new Date(ms);
            return json(base + d.getFullYear() + '/' + p2(d.getMonth() + 1) + '-' + p2(d.getDate()) + '_' + area + '.json');
        };
        const [a, b] = await Promise.all([get(now), get(now + DAY).catch(() => null)]);
        if (!a) throw new Error('no data');
        pts = [].concat(a, b || []).map(r => ({ s: Date.parse(r.time_start), e: Date.parse(r.time_end), p: r[field], eur: r.EUR_per_kWh }));
    } else if (cc === 'DE' || cc === 'AT') {
        const j = await json('https://api.awattar.' + cc.toLowerCase() + '/v1/marketdata?start=' + from + '&end=' + till);
        if (!j || !j.data) throw new Error('no data');
        pts = j.data.map(r => ({ s: r.start_timestamp, e: r.end_timestamp, p: r.marketprice / 1000, eur: r.marketprice / 1000 }));
    } else if (cc === 'NL') {
        const j = await json('https://api.energyzero.nl/v1/energyprices?fromDate=' + iso(from) + '&tillDate=' + iso(till - 1) + '&interval=4&usageType=1&inclBtw=false');
        if (!j || !j.Prices) throw new Error('no data');
        pts = j.Prices.map(r => { const s = Date.parse(r.readingDate); return { s: s, e: s + 3600e3, p: r.price, eur: r.price }; });
    } else if (cc === 'FI') {
        const j = await json('https://api.spot-hinta.fi/TodayAndDayForward');
        if (!Array.isArray(j)) throw new Error('no data');
        pts = close(j.map(r => ({ s: Date.parse(r.DateTime), e: 0, p: r.PriceNoTax, eur: r.PriceNoTax })));
    } else if (cc === 'ES') {
        const j = await json('https://apidatos.ree.es/en/datos/mercados/precios-mercados-tiempo-real?start_date=' + localKey(from) + 'T00:00&end_date=' + localKey(from + DAY) + 'T23:59&time_trunc=hour');
        const spot = j && j.included && j.included.find(i => /spot/i.test(i.attributes.title));
        if (!spot) throw new Error('no data');
        pts = close(spot.attributes.values.map(r => ({ s: Date.parse(r.datetime), e: 0, p: r.value / 1000, eur: r.value / 1000 })));
    } else if (cc === 'UK') {
        // Octopus Agile: half-hourly retail tariff (pence per kWh, excl. VAT) for one of 14 regions
        const region = area.slice(3);
        const rates = code => json('https://api.octopus.energy/v1/products/' + code + '/electricity-tariffs/E-1R-' + code + '-' + region +
            '/standard-unit-rates/?period_from=' + iso(from) + '&period_to=' + iso(till) + '&page_size=200');
        let code = load('agileCode', 'AGILE-24-10-01');
        let j = await rates(code);
        if (!j) { // product code may have been replaced by a newer Agile version
            const list = await json('https://api.octopus.energy/v1/products/?brand=OCTOPUS_ENERGY&is_variable=true');
            const cur = list && list.results && list.results.find(r => /^AGILE/.test(r.code) && r.direction === 'IMPORT' && !r.available_to);
            if (cur) { code = cur.code; save('agileCode', code); j = await rates(code); }
        }
        if (!j || !j.results) throw new Error('no data');
        pts = j.results.map(r => ({ s: Date.parse(r.valid_from), e: Date.parse(r.valid_to), p: r.value_exc_vat / 100, eur: null }));
    } else {
        throw new Error('unknown area');
    }
    pts = pts.filter(p => isFinite(p.s) && isFinite(p.e) && isFinite(p.p));
    if (!pts.length) throw new Error('no data');
    return pts;
}
async function fetchEnergy(force) {
    const area = en.region;
    if (!en.data) {
        const c = load('energy', null);
        if (c && c.area === area && Array.isArray(c.points)) { en.data = c; en.state = 'ok'; }
    }
    const age = en.data ? Date.now() - en.data.t : Infinity;
    const tomKey = localKey(Date.now() + 864e5);
    const hasTomorrow = !!en.data && en.data.points.some(p => localKey(p.s) === tomKey);
    if (resolveEnergyCurrency(area.slice(0, 2)).pending && typeof loadRates === 'function') loadRates(false);
    // Cached data from an older version may lack the EUR price the Nordic sources provide.
    const lacksEur = ['DK', 'SE', 'NO'].indexOf(area.slice(0, 2)) >= 0 && !!en.data && en.data.points.some(p => !isFinite(p.eur));
    const need = force || lacksEur || age > 30 * 60e3 || (!hasTomorrow && new Date().getHours() >= 13 && age > 10 * 60e3);
    if (!need) { renderEnergy(); return; }
    if (en.busy) return;
    en.busy = true;
    try {
        const points = await loadEnergyPoints(area.slice(0, 2), area);
        if (area === en.region) {
            en.data = { area: area, t: Date.now(), points: points };
            save('energy', en.data);
            en.state = 'ok';
            en.stale = false;
        }
    } catch (e) {
        console.warn('Energy prices unavailable', e);
        if (area === en.region) { if (en.data) en.stale = true; else en.state = 'error'; }
    }
    en.busy = false;
    renderEnergy();
}

let nfCache = {};
// Number with the decimal separator of the selected language (PC setting by default).
function nf(v, minD, maxD) {
    const key = minD + '/' + maxD;
    try {
        if (!nfCache[key]) nfCache[key] = new Intl.NumberFormat(clockLocale(), { minimumFractionDigits: minD, maximumFractionDigits: maxD });
        return nfCache[key].format(v);
    } catch (e) { return v.toFixed(maxD); }
}

// Two decimals, or three when prices are very low (e.g. Finland) so they stay readable.
function fmtPrice(v) { return nf(v, en.dec, en.dec); }

// Rounded axis step (1, 2, 2.5, 5 times a power of ten) for roughly the given spacing.
function niceStep(raw) {
    const p = Math.pow(10, Math.floor(Math.log10(raw)));
    const m = raw / p;
    return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

function renderEnergy() {
    if (S.tab !== 'energy') return;
    const msg = $('en-msg');
    const cc = en.region.slice(0, 2);
    if (!en.data) {
        msg.hidden = false;
        msg.textContent = en.state === 'error'
            ? 'Energy prices are unavailable. Check your internet connection and tap here to retry.'
            : 'Loading energy prices...';
        return;
    }
    const now = Date.now();
    const ci = resolveEnergyCurrency(cc);
    const curName = ci.code;
    const dayPts = k => en.data.points.filter(p => localKey(p.s) === k && isFinite(ci.conv(p)))
        .map(p => ({ s: p.s, e: p.e, p: ci.conv(p) * (1 + en.vat / 100) }));
    const todayPts = dayPts(localKey(now));
    const tomPts = dayPts(localKey(now + 864e5));
    if (en.day === 'tomorrow' && !tomPts.length) en.day = 'today';
    const pts = en.day === 'today' ? todayPts : tomPts;
    document.querySelectorAll('#view-energy [data-day]').forEach(b => {
        b.classList.toggle('on', b.dataset.day === en.day);
        b.classList.toggle('dim', b.dataset.day === 'tomorrow' && !tomPts.length);
    });
    if (!pts.length) {
        msg.hidden = false;
        msg.textContent = 'No prices available for this day yet.';
        return;
    }
    msg.hidden = true;

    // Hourly averages for the chart
    const byHour = {};
    pts.forEach(p => {
        const h = Math.floor(p.s / 3600e3) * 3600e3;
        (byHour[h] = byHour[h] || []).push(p.p);
    });
    const hours = Object.keys(byHour).map(Number).sort((a, b) => a - b)
        .map(s => ({ s: s, p: byHour[s].reduce((a, b) => a + b, 0) / byHour[s].length }));
    en.hours = hours;

    const sorted = hours.map(h => h.p).sort((a, b) => a - b);
    en.dec = sorted[sorted.length - 1] < 0.1 ? 3 : 2;
    const lo = sorted[Math.floor((sorted.length - 1) * 0.33)], hi = sorted[Math.ceil((sorted.length - 1) * 0.66)];
    const cls = p => (lo === hi ? 'mid' : p <= lo ? 'cheap' : p >= hi ? 'high' : 'mid');

    const all = pts.map(p => p.p);
    const avg = all.reduce((a, b) => a + b, 0) / all.length;
    const cur = en.day === 'today' ? pts.find(p => now >= p.s && now < p.e) : null;
    const curHour = en.day === 'today' ? hours.find(h => now >= h.s && now < h.s + 3600e3) : null;
    const sel = en.sel ? hours.find(h => h.s === en.sel) : null;

    let label, price, mark = null;
    if (sel) { label = hhmm(sel.s) + '–' + hhmm(sel.s + 3600e3); price = sel.p; mark = sel.s; }
    else if (cur) { label = 'Now · ' + hhmm(cur.s) + '–' + hhmm(cur.e); price = cur.p; mark = curHour ? curHour.s : null; }
    else { label = (en.day === 'today' ? 'Today' : 'Tomorrow') + ' average'; price = avg; }

    const unit = curName + '/kWh';
    $('en-now-label').textContent = label;
    $('en-now-price').textContent = fmtPrice(price);
    $('en-now-unit').textContent = unit;
    const bc = cls(price);
    const badge = $('en-badge');
    badge.className = 'en-badge ' + bc;
    badge.textContent = { cheap: 'Cheap', mid: 'Normal', high: 'Expensive' }[bc];
    $('en-min').textContent = fmtPrice(Math.min.apply(null, all));
    $('en-avg').textContent = fmtPrice(avg);
    $('en-max').textContent = fmtPrice(Math.max.apply(null, all));
    // Appliance cost estimates for a selected hour
    $('view-energy').classList.toggle('has-sel', !!sel);
    $('en-apps').hidden = !sel;
    if (sel) {
        $('en-apps-head').textContent = 'Cost at ' + label + ' (' + curName + ')';
        const list = $('en-apps-list');
        list.textContent = '';
        APPLIANCES.forEach(a => {
            const row = document.createElement('div');
            row.className = 'app';
            const n = document.createElement('span');
            n.textContent = a.name;
            const s = document.createElement('small');
            s.textContent = a.note + ' · ' + a.kwh + ' kWh';
            n.appendChild(s);
            const c = document.createElement('b');
            c.textContent = fmtPrice(sel.p * a.kwh);
            row.appendChild(n);
            row.appendChild(c);
            list.appendChild(row);
        });
    }
    $('en-meta').textContent =en.region + ' · ' + EN_SRC[cc] + ' · ' + (en.stale ? 'offline, ' : '') + 'updated ' + hhmm(en.data.t) +
        ' · ' + (en.vat > 0 ? 'incl. ' + en.vat + '% VAT' : 'excl. VAT');

    // Bar chart
    const N = hours.length;
    const maxV = Math.max(0, sorted[sorted.length - 1]), minV = Math.min(0, sorted[0]);
    const span = (maxV - minV) || 1;
    const y = v => 100 * (maxV - v) / span;
    // Axis levels: rounded values (0, 0.5, 1, ...) plus the actual highest price at the top
    const minD = minV, maxD = maxV;
    const step = niceStep((maxD - minD) / 5);
    const levels = [{ v: maxV, label: fmtPrice(maxV) }];
    const lastY = () => y(levels[levels.length - 1].v);
    for (let k = Math.floor(maxD / step + 1e-9); k * step >= minD - 1e-9; k--) {
        const d = k * step;
        if (maxD - d < step * 0.4) continue; // too close to the top label
        const lv = { v: d, label: nf(d, 0, en.dec) };
        const gap = y(lv.v) - lastY();
        if (gap < 11) {
            if (k === 0 && levels.length > 1) levels.pop(); // always keep the zero level
            else continue;
        }
        levels.push(lv);
    }
    const ticks = levels.map(l => l.v);
    let svg = '<svg viewBox="0 0 ' + N + ' 100" preserveAspectRatio="none"' + (mark !== null ? ' class="has-mark"' : '') + '>';
    ticks.forEach(t => { svg += '<line class="grid" x1="0" x2="' + N + '" y1="' + y(t).toFixed(2) + '" y2="' + y(t).toFixed(2) + '"/>'; });
    hours.forEach((h, i) => {
        const top = y(Math.max(h.p, 0)), bot = y(Math.min(h.p, 0));
        svg += '<rect x="' + (i + 0.1) + '" y="' + top.toFixed(2) + '" width="0.8" height="' + Math.max(bot - top, 0.8).toFixed(2) +
            '" class="b-' + cls(h.p) + (h.s === mark ? ' hi' : '') + '"/>';
    });
    $('en-bars').innerHTML = svg + '</svg>';
    $('en-yaxis').innerHTML = levels.map((l, i) => '<span class="' + (i === 0 ? 'first' : y(l.v) > 99 ? 'last' : '') + '" style="top:' + y(l.v).toFixed(2) + '%">' + l.label + '</span>').join('');
    // Hour labels along the bottom: as many as fit
    const per = ($('en-bars').clientWidth || 500) / N;
    const hStep = [1, 2, 3, 4, 6, 12].find(s => s * per >= 30) || 12;
    let axis = '';
    hours.forEach((h, i) => {
        const hr = new Date(h.s).getHours();
        if (hr % hStep === 0) axis += '<span style="left:' + ((i + 0.5) / N * 100).toFixed(2) + '%">' + p2(hr) + '</span>';
    });
    $('en-axis').innerHTML = axis;
    fit($('en-now-price'));
}

/* ================= Hooks used by main.js ================= */

const Tools = {
    // Called when exchange rates arrive, so converted energy prices can update.
    onRates() { if (S.tab === 'energy') renderEnergy(); },

    // Timers and stopwatches that are running keep the widget from returning to the homepage.
    busy() { return S.tab === 'timer' && (tm.state === 'running' || tm.state === 'done' || sw.running); },

    onTab(name) {
        if (name === 'timer') renderTimer();
        else if (name === 'clock') { if (!clk.cards.length) buildClocks(); renderClocks(true); fitClocks(); }
        else if (name === 'energy') { fetchEnergy(false); renderEnergy(); }
    },

    applyProps() {
        const flag = (n, d) => { const v = prop(n, d); return !(v === false || v === 'false' || v === 0); };
        const zones = CLOCK_DEFAULTS.map((d, i) => String(prop('clockZone' + (i + 1), d)));
        const h24 = flag('clock24h', true);
        const localZone = String(prop('localZone', 'pc'));
        const lang = String(prop('clockLang', 'pc'));
        const sig = zones.join('|') + '|' + h24 + '|' + localZone + '|' + lang;
        if (sig !== clk.sig) {
            clk.sig = sig;
            clk.zones = zones;
            clk.h24 = h24;
            clk.localZone = localZone;
            clk.lang = lang;
            nfCache = {};
            resetCurNames();
            buildClocks();
            if (S.tab === 'clock') { renderClocks(true); fitClocks(); }
        }

        const region = String(prop('energyRegion', 'DK2'));
        const vat = Math.min(30, Math.max(0, Number(prop('energyVat', 0)) || 0));
        const changed = region !== en.region;
        const currency = String(prop('energyCurrency', 'area'));
        const curChanged = currency !== en.currency;
        en.vat = vat;
        en.currency = currency;
        en.sel = curChanged ? 0 : en.sel;
        if (curChanged && !changed && S.tab === 'energy') fetchEnergy(false);
        if (changed) {
            en.region = region;
            en.data = null;
            en.state = 'loading';
            en.sel = 0;
            en.stale = false;
            if (S.tab === 'energy') { renderEnergy(); fetchEnergy(false); }
        } else if (S.tab === 'energy') renderEnergy();
    },

    // Returns true when the key press was used.
    key(e) {
        const k = e.key;
        if (S.tab !== 'timer') return false;
        if (tmUI.mode === 'timer') {
            if (/^[0-9]$/.test(k)) timerKey(k);
            else if (k === 'Backspace') timerKey('back');
            else if (k === 'Enter' || k === ' ') timerKey('start');
            else if (k === 'Escape' || k === 'Delete') timerKey('reset');
            else return false;
        } else {
            if (k === 'Enter' || k === ' ') swKey('start');
            else if (k.toLowerCase() === 'l') swKey('lap');
            else if (k === 'Escape' || k === 'Delete') { if (!sw.running) swKey('lap'); }
            else return false;
        }
        return true;
    },

    bind() {
        document.querySelectorAll('#tm-pad .key').forEach(b => { if (/^[0-9]+$|^back$/.test(b.dataset.t)) b.classList.add('dig'); });
        document.querySelectorAll('[data-tm]').forEach(b => b.addEventListener('click', () => setTimerMode(b.dataset.tm)));
        $('tm-pad').addEventListener('click', e => { const b = e.target.closest('.key'); if (b) timerKey(b.dataset.t); });
        $('sw-pad').addEventListener('click', e => { const b = e.target.closest('.key'); if (b) swKey(b.dataset.s); });
        $('tm-presets').addEventListener('click', e => { const b = e.target.closest('.chip'); if (b) setPreset(Number(b.dataset.preset)); });

        $('view-energy').addEventListener('click', e => {
            const t = e.target;
            let el;
            if ((el = t.closest('[data-day]'))) {
                if (el.classList.contains('dim')) { showToast('Prices for tomorrow are not published yet'); return; }
                en.day = el.dataset.day; en.sel = 0; renderEnergy(); return;
            }
            if (t.closest('#en-refresh')) { fetchEnergy(true); return; }
            if (t.closest('#en-msg')) { en.state = 'loading'; renderEnergy(); fetchEnergy(true); return; }
            if (t.closest('#en-chart') && en.hours.length) {
                const r = $('en-bars').getBoundingClientRect();
                const i = Math.min(en.hours.length - 1, Math.max(0, Math.floor((e.clientX - r.left) / r.width * en.hours.length)));
                const s = en.hours[i].s;
                en.sel = en.sel === s ? 0 : s;
                renderEnergy();
            }
        });
    },

    resize() {
        if (S.tab === 'timer') { tmUI.lastLen = 0; tmUI.swLastLen = 0; if (tmUI.mode === 'timer') renderTimerTime(); else renderStopwatch(); }
        else if (S.tab === 'clock') {
            if (clockLimit() !== clk.limit) { buildClocks(); renderClocks(true); }
            fitClocks();
        } else if (S.tab === 'energy') renderEnergy();
    },

    start() {
        setInterval(() => {
            if (tm.state === 'running' && Date.now() >= tm.endAt) timerFinished();
            if (S.tab === 'timer') {
                if (tmUI.mode === 'timer') renderTimerTime(); else renderStopwatch();
            } else if (S.tab === 'clock') renderClocks(false);
        }, 50);
        // Keep the "now" price current and pick up newly published prices.
        setInterval(() => {
            if (S.tab === 'energy') { fetchEnergy(false); renderEnergy(); }
        }, 60 * 1000);
    }
};
