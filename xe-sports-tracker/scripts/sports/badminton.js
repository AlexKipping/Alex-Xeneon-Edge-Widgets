(function () {
'use strict';

// ── Country names (BWF uses IOC codes; the API's own name is preferred) ───────
const COUNTRY_NAMES = {
    DEN: 'Denmark', CHN: 'China', JPN: 'Japan', KOR: 'Korea', INA: 'Indonesia', MAS: 'Malaysia',
    IND: 'India', THA: 'Thailand', ENG: 'England', SCO: 'Scotland', WAL: 'Wales', GER: 'Germany',
    FRA: 'France', TPE: 'Chinese Taipei', HKG: 'Hong Kong China', ESP: 'Spain', AUS: 'Australia',
    CAN: 'Canada', USA: 'USA', SGP: 'Singapore', VIE: 'Vietnam', PHI: 'Philippines',
    NED: 'Netherlands', SWE: 'Sweden', FIN: 'Finland', NOR: 'Norway', POL: 'Poland',
    SUI: 'Switzerland', IRL: 'Ireland', BEL: 'Belgium', ITA: 'Italy', UKR: 'Ukraine',
    BUL: 'Bulgaria', CZE: 'Czechia', AUT: 'Austria', ISL: 'Iceland', EST: 'Estonia',
    NZL: 'New Zealand', BRA: 'Brazil', MEX: 'Mexico', TUR: 'Turkiye', POR: 'Portugal',
    HUN: 'Hungary', SRI: 'Sri Lanka', PAK: 'Pakistan', MAC: 'Macau China',
    ISR: 'Israel', UAE: 'United Arab Emirates', EGY: 'Egypt', KAZ: 'Kazakhstan', VEN: 'Venezuela',
};
const countryName = code => COUNTRY_NAMES[code] || code || '';
// Flag images are bundled in resources/flags (Windows does not draw flag emoji)
const IOC_FLAG = {
    DEN: 'dk', CHN: 'cn', JPN: 'jp', KOR: 'kr', INA: 'id', MAS: 'my', IND: 'in', THA: 'th',
    ENG: 'gb-eng', SCO: 'gb-sct', WAL: 'gb-wls', GER: 'de', FRA: 'fr', TPE: 'tw', HKG: 'hk',
    ESP: 'es', AUS: 'au', CAN: 'ca', USA: 'us', SGP: 'sg', VIE: 'vn', PHI: 'ph', NED: 'nl',
    SWE: 'se', FIN: 'fi', NOR: 'no', POL: 'pl', SUI: 'ch', IRL: 'ie', BEL: 'be', ITA: 'it',
    UKR: 'ua', BUL: 'bg', CZE: 'cz', AUT: 'at', ISL: 'is', EST: 'ee', NZL: 'nz', BRA: 'br',
    MEX: 'mx', TUR: 'tr', POR: 'pt', HUN: 'hu', SRI: 'lk', PAK: 'pk', MAC: 'mo',
    ISR: 'il', UAE: 'ae', EGY: 'eg', KAZ: 'kz', VEN: 've',
};
const flagImg = code => IOC_FLAG[code]
    ? '<img class="flag" src="resources/flags/' + IOC_FLAG[code] + '.png" alt="">' : '<span class="flag"></span>';  // keeps the names aligned

// ── Parse.bot BWF adapter ─────────────────────────────────────────────────────
// Every successful call costs 1 credit (free tier: 200 credits/month, 5 requests/minute),
// so responses are cached in localStorage and refreshed sparingly.
const API_BASE = 'https://api.parse.bot/scraper/9b6754e3-5d0f-436a-91b8-ec4da53973b7/';
const DAY_MS = 86400000;

function cacheGet(key, maxAgeMs) {
    try {
        const raw = localStorage.getItem('bt:' + key);
        if (!raw) return null;
        const e = JSON.parse(raw);
        if (Date.now() - e.ts > maxAgeMs) return null;
        return e;
    } catch (e) { return null; }
}
function cacheSet(key, data) {
    try { localStorage.setItem('bt:' + key, JSON.stringify({ ts: Date.now(), data })); } catch (e) { /* ignore */ }
}

// Parse.bot documents no balance endpoint, only the X-Credits-Remaining header on each response.
// That value is the source of truth when the widget can read it; the local tally is a fallback.
// It is kept in localStorage only so it can still be shown after a restart until the next call.
let creditsRemaining = null;
function countCall(res) {
    const k = 'bt:calls-' + new Date().toISOString().slice(0, 7);
    try { localStorage.setItem(k, String((Number(localStorage.getItem(k)) || 0) + 1)); } catch (e) { /* ignore */ }
    try {
        const h = res.headers.get('x-credits-remaining');
        if (h !== null && h !== '' && !isNaN(Number(h))) {
            creditsRemaining = Number(h);
            localStorage.setItem('bt:credits', JSON.stringify({ n: creditsRemaining, ts: Date.now() }));
        }
    } catch (e) { /* header not readable */ }
}
function callsThisMonth() {
    try { return Number(localStorage.getItem('bt:calls-' + new Date().toISOString().slice(0, 7))) || 0; } catch (e) { return 0; }
}
function creditsLabel() {
    if (creditsRemaining === null) {
        try { const c = JSON.parse(localStorage.getItem('bt:credits')); if (c && !isNaN(c.n)) creditsRemaining = c.n; } catch (e) { /* ignore */ }
    }
    return creditsRemaining !== null
        ? creditsRemaining + ' API credits left'
        : callsThisMonth() + ' API calls counted by widget (free tier: 200)';
}

async function apiGet(endpoint, params) {
    const key = String(prop('badmintonApiKey', '')).trim();
    if (!key) throw new Error('Enter your Parse.bot API key in the widget settings');
    const url = API_BASE + endpoint + '?' + new URLSearchParams(params);
    const res = await fetch(url, { headers: { 'X-API-Key': key, 'Accept': 'application/json' } });
    if (res.status === 401 || res.status === 403) throw new Error('Invalid API key (' + res.status + ')');
    if (res.status === 429) throw new Error('Too many requests to Parse.bot (429), try again shortly');
    if (!res.ok) throw new Error('Parse.bot ' + res.status);
    const json = await res.json();
    if (json.status !== 'success') throw new Error('Parse.bot: ' + (json.error || json.status));
    countCall(res);
    return json.data;
}

// Local date as YYYY-MM-DD
function ymd(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

function fetchRange() {
    return [ymd(new Date(Date.now() - DAY_MS)), ymd(new Date(Date.now() + 2 * DAY_MS))];
}

async function getTournaments() {
    const year = new Date().getFullYear();
    const hit = cacheGet('tours-' + year, 30 * DAY_MS);   // calendar rarely changes: only fetched when missing
    if (hit) return hit.data;
    const data = await apiGet('list_tournaments', { year });
    const list = data.tournaments || [];
    cacheSet('tours-' + year, list);
    return list;
}

// One call covers the whole date range (1 credit per call, not per day)
// Concurrent callers (e.g. a refresh click during a timer load) share one request
const inflight = {};
async function getMatches(code, dateStart, dateEnd, maxAgeMs, force) {
    const key = 'm-' + code + '-' + dateStart + '-' + dateEnd;
    if (!force) {
        const hit = cacheGet(key, maxAgeMs);
        if (hit) return hit.data;
    }
    if (inflight[key]) return inflight[key];
    inflight[key] = (async () => {
        try {
            console.debug('[badminton] get_tournament_matches', code, dateStart, dateEnd);
            const data = await apiGet('get_tournament_matches', { tournament_code: code, date_start: dateStart, date_end: dateEnd });
            const list = data.matches || [];
            cacheSet(key, list);
            return list;
        } finally {
            delete inflight[key];
        }
    })();
    return inflight[key];
}

function gameParts(s) {
    if (!s) return null;
    const m = /^(\d+)-(\d+)$/.exec(s);
    return m ? [Number(m[1]), Number(m[2])] : null;
}

// Link to the match on BWF. Uses a URL from the API when there is one, otherwise the
// tournament's results page for the match day (needs the numeric BWF tournament id).
const BWF = 'https://bwfworldtour.bwfbadminton.com/';
// BWF head-to-head page: ?t1p1=<id>&t1p2=<id>&t2p1=<id>&t2p2=<id> (p2 only for doubles)
const playerId = p => [p.player_id, p.id, p.bwf_id, p.playerId, p.member_id].find(v => /^\d+$/.test(String(v == null ? '' : v)));
function h2hUrl(m) {
    const q = new URLSearchParams();
    for (const team of [1, 2]) {
        (m['player_' + team + '_players'] || []).slice(0, 2).forEach((p, i) => {
            const id = playerId(p);
            if (id !== undefined) q.set('t' + team + 'p' + (i + 1), id);
        });
    }
    return q.has('t1p1') && q.has('t2p1') ? 'https://bwfbadminton.com/players/head-to-head/?' + q : null;
}

const tournamentUrl = t => (t && /^https?:\/\//.test(t.url || '')) ? t.url : BWF + 'calendar/';

// iCUE's embedded browser cannot open links, so a click copies the link instead.
// Same method as Toolbox Pro: the synchronous execCommand first, the async clipboard API as backup.
function copyLink(url, what) {
    const done = ok => toast(ok ? what + ' link copied' : 'Copy failed');
    let ok = false;
    try {
        const ta = document.createElement('textarea');
        ta.value = url;
        ta.style.cssText = 'position:fixed;left:-100px;top:0;opacity:0';
        document.body.appendChild(ta);
        ta.select();
        ok = document.execCommand('copy');
        ta.remove();
    } catch (e) { /* ignore */ }
    if (ok) { done(true); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
        let settled = false;
        const finish = r => { if (!settled) { settled = true; done(r); } };
        setTimeout(() => finish(false), 1500);
        navigator.clipboard.writeText(url).then(() => finish(true), () => finish(false));
    } else {
        done(false);
    }
}

let toastTimer = null;
function toast(msg) {
    let el = document.getElementById('bt-toast');
    if (!el) {
        el = document.createElement('div');
        el.id = 'bt-toast';
        document.getElementById('sport-badminton').appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}

function matchUrl(m, t) {
    const h2h = h2hUrl(m);
    if (h2h) return h2h;
    const direct = [m.match_url, m.url, m.link, t && t.tournament_url, t && t.url].find(u => /^https?:\/\//.test(u || ''));
    if (direct) return direct;
    const id = t && [t.tournament_id, t.id, t.bwf_id].find(v => /^\d+$/.test(String(v == null ? '' : v)));
    if (!id) return BWF + 'calendar/';
    const slug = String(t.tournament_name || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
        .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const day = String(m.match_time || '').slice(0, 10);
    return BWF + 'tournament/' + id + '/' + slug + '/results' + (day ? '/' + day : '');
}

// ── Time zones ────────────────────────────────────────────────────────────────
// The API gives match times as the tournament's local wall clock with no zone. The venue's zone is
// looked up from the tournament's location text (city first, then country) and the time is
// converted to the viewer's local time. An unknown venue leaves the time unchanged.
const TZ_CITY = [
    [/vancouver|calgary|edmonton/, 'America/Vancouver'], [/toronto|ottawa|montreal|quebec/, 'America/Toronto'],
    [/los angeles|san francisco|seattle|fremont/, 'America/Los_Angeles'], [/new york|boston|washington|orlando|miami/, 'America/New_York'],
    [/chicago|dallas|houston/, 'America/Chicago'],
    [/perth/, 'Australia/Perth'], [/sydney|melbourne|canberra|hobart/, 'Australia/Sydney'], [/brisbane/, 'Australia/Brisbane'],
    [/adelaide/, 'Australia/Adelaide'], [/darwin/, 'Australia/Darwin'],
    [/kuching|kota kinabalu|sabah|sarawak/, 'Asia/Kuching'],
    [/makassar|bali|denpasar/, 'Asia/Makassar'], [/jayapura|papua/, 'Asia/Jayapura'],
];
const TZ_COUNTRY = {
    china: 'Asia/Shanghai', japan: 'Asia/Tokyo', korea: 'Asia/Seoul', indonesia: 'Asia/Jakarta', malaysia: 'Asia/Kuala_Lumpur',
    india: 'Asia/Kolkata', thailand: 'Asia/Bangkok', vietnam: 'Asia/Ho_Chi_Minh', singapore: 'Asia/Singapore',
    philippines: 'Asia/Manila', taiwan: 'Asia/Taipei', 'chinese taipei': 'Asia/Taipei', 'hong kong': 'Asia/Hong_Kong',
    macau: 'Asia/Macau', macao: 'Asia/Macau', denmark: 'Europe/Copenhagen', germany: 'Europe/Berlin', france: 'Europe/Paris',
    england: 'Europe/London', scotland: 'Europe/London', wales: 'Europe/London', 'united kingdom': 'Europe/London',
    uk: 'Europe/London', ireland: 'Europe/Dublin', spain: 'Europe/Madrid', netherlands: 'Europe/Amsterdam',
    switzerland: 'Europe/Zurich', poland: 'Europe/Warsaw', finland: 'Europe/Helsinki', sweden: 'Europe/Stockholm',
    norway: 'Europe/Oslo', belgium: 'Europe/Brussels', italy: 'Europe/Rome', austria: 'Europe/Vienna', turkey: 'Europe/Istanbul',
    turkiye: 'Europe/Istanbul', 'czech republic': 'Europe/Prague', czechia: 'Europe/Prague', hungary: 'Europe/Budapest',
    portugal: 'Europe/Lisbon', ukraine: 'Europe/Kiev', bulgaria: 'Europe/Sofia', estonia: 'Europe/Tallinn',
    iceland: 'Atlantic/Reykjavik', 'new zealand': 'Pacific/Auckland', brazil: 'America/Sao_Paulo', mexico: 'America/Mexico_City',
    canada: 'America/Toronto', usa: 'America/Los_Angeles', 'united states': 'America/Los_Angeles', australia: 'Australia/Sydney',
    uae: 'Asia/Dubai', 'united arab emirates': 'Asia/Dubai', egypt: 'Africa/Cairo', israel: 'Asia/Jerusalem',
    kazakhstan: 'Asia/Almaty', pakistan: 'Asia/Karachi', 'sri lanka': 'Asia/Colombo',
};

function tournamentZone(t) {
    if (!t) return null;
    const explicit = [t.timezone, t.time_zone, t.tz].find(z => typeof z === 'string' && z);
    const text = fold([t.location, t.country, t.tournament_name].filter(Boolean).join(', '));
    const candidates = explicit ? [explicit] : [];
    const city = TZ_CITY.find(([re]) => re.test(text));
    if (city) candidates.push(city[1]);
    const country = Object.keys(TZ_COUNTRY).sort((a, b) => b.length - a.length)
        .find(k => new RegExp('(^|[^a-z])' + k + '([^a-z]|$)').test(text));
    if (country) candidates.push(TZ_COUNTRY[country]);
    return candidates.find(z => { try { new Intl.DateTimeFormat('en-US', { timeZone: z }); return true; } catch (e) { return false; } }) || null;
}

function zoneOffsetMs(utcMs, tz) {
    const p = {};
    new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
        .formatToParts(new Date(utcMs)).forEach(x => { p[x.type] = x.value; });
    return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(utcMs / 1000) * 1000;
}

// "YYYY-MM-DD HH:MM:SS" in zone tz -> same format in the viewer's local time
function toLocalTime(s, tz) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec(s || '');
    if (!m || !tz) return s;
    try {
        const wall = Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5], m[6] || 0);
        let utc = wall - zoneOffsetMs(wall, tz);
        utc = wall - zoneOffsetMs(utc, tz);   // second pass settles DST edges
        const d = new Date(utc);
        return ymd(d) + ' ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + ':' + String(d.getSeconds()).padStart(2, '0');
    } catch (e) { return s; }
}

function normMatch(m, t) {
    const tournamentName = t && t.tournament_name;
    const status = m.match_status === 'Finished' ? 'finished'
        : m.match_status === 'In Progress' ? 'live' : 'upcoming';
    const games = [m.game_1_score, m.game_2_score, m.game_3_score].map(gameParts).filter(Boolean);
    const side = n => {
        const players = m['player_' + n + '_players'] || [];
        // One entry per player, so a mixed-nationality pair keeps both countries (duplicates removed)
        const nats = [...new Set(players.map(p => p.country_code).filter(Boolean))];
        if (nats.length === 0 && m['player_' + n + '_country']) nats.push(m['player_' + n + '_country']);
        // One name per country code: the API's nationality when any player of that country has it
        const names = nats.map(c => {
            const withName = players.find(p => p.country_code === c && p.nationality);
            return withName ? withName.nationality : countryName(c);
        }).filter(Boolean);
        const own = m['player_' + n + '_nationality'];
        const country = names.length > 1 ? names.join(' / ')
            : own || names[0] || countryName(nats[0]);
        return { name: m['player_' + n + '_name'] || '?', nats, country, seed: m['player_' + n + '_seed'] };
    };
    return {
        id: String(m.match_id),
        tournament: tournamentName || m.tournament_name || 'BWF',
        round: [m.discipline, m.round].filter(Boolean).join(' '),
        court: m.court_name || '',
        time: toLocalTime(m.match_time || '', tournamentZone(t)),
        venueTime: !tournamentZone(t),   // zone unknown: time is the venue's own clock, not converted
        status,
        url: matchUrl(m, t),        winner: m.winner || 0,
        retired: m.score_status === 'Retired',
        games,
        sides: [side(1), side(2)],
    };
}

// ── State ─────────────────────────────────────────────────────────────────────
let tournaments = [];
let matches = [];
let timer = null;
let tickTimer = null;
let started = false;
let lastFetch = null;
let view = 'matches';        // matches | tournaments
let lastStartView = null;
let loadError = null;
let paused = false;

// Shows the matches saved by the last session (whatever their age) so a page switch in iCUE
// does not leave the widget on "Loading" until the API answers.
function showCached() {
    try {
        const todayStr = ymd(new Date());
        const tomorrowStr = ymd(new Date(Date.now() + DAY_MS));
        const tours = cacheGet('tours-' + new Date().getFullYear(), Infinity);
        if (!tours) return;
        tournaments = tours.data;
        paused = !tournaments.some(t => t.date_start <= tomorrowStr && todayStr <= t.date_end);
        const found = [];
        const [from, to] = fetchRange();
        tournaments.filter(t => t.date_start <= to && t.date_end >= from).forEach(t => {
            const start = t.date_start > from ? t.date_start : from;
            const end = t.date_end < to ? t.date_end : to;
            const hit = cacheGet('m-' + t.tournament_code + '-' + start + '-' + end, Infinity);
            if (hit) found.push(...hit.data.map(m => normMatch(m, t)));
        });
        matches = found;
        lastFetch = new Date(tours.ts);
        render();
        stamp();
    } catch (e) { /* no usable cache: normal loading */ }
}

// ── Boot ──────────────────────────────────────────────────────────────────────
function start() {
    if (started) return;
    started = true;

    showCached();
    loadAll(false);
    startTimer();

    document.querySelectorAll('#bt-controls .tab').forEach(t => t.addEventListener('click', () => {
        setView(t.dataset.view);
    }));

    document.querySelector('#sport-badminton main').addEventListener('click', e => {
        const el = e.target.closest('[data-url]');   // innermost wins: tournament link before the match tile
        if (el) copyLink(el.dataset.url, el.dataset.what || 'BWF');
    });

    document.getElementById('bt-refresh-btn').addEventListener('click', () => {
        loadAll(true);
        startTimer();
    });
}

// ── iCUE: re-apply when settings change ──────────────────────────────────────
function applyProps() {
    // The start view from the iCUE settings only applies when it is changed there
    let sv = prop('badmintonStartView', 'matches');
    if (sv !== lastStartView) {
        if (sv !== 'tournaments') sv = 'matches';   // legacy values (today, tomorrow, all)
        lastStartView = sv;
        view = sv;
    }
    updateTabs();
    render();
    if (started && tickTimer) scheduleNext();   // settings may have changed the refresh schedule
}

function setView(v) {
    view = v;
    updateTabs();
    render();
}

function updateTabs() {
    document.querySelectorAll('#bt-controls .tab').forEach(t => t.classList.toggle('active', t.dataset.view === view));
}

function refreshMs() {
    return Math.max(15, Number(prop('badmintonRefreshMinutes', 180)) || 180) * 60000;
}

function startTimer() {
    // Re-render every minute so the green header turns on when a match starts (no API calls)
    clearInterval(tickTimer);
    tickTimer = setInterval(render, 60000);
    scheduleNext();
}

// ── Filters ───────────────────────────────────────────────────────────────────
const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();

// Comma separated names from the settings; empty list = no player filter
function playerTerms() {
    return String(prop('badmintonPlayers', '')).split(',').map(fold).filter(Boolean);
}

// A side belongs to the country only by its own player codes, or by its country name when it has no codes
function sideInCountry(s, nat) {
    return s.nats.length ? s.nats.includes(nat) : fold(s.country) === fold(countryName(nat));
}

function matchesFilters(m, nat) {
    if (nat !== 'ALL' && !m.sides.some(s => sideInCountry(s, nat))) return false;
    const terms = playerTerms();
    if (terms.length === 0) return true;
    return m.sides.some(s => { const n = fold(s.name); return terms.some(t => n.includes(t)); });
}

const matchStart = m => new Date(m.time.replace(' ', 'T'));

// Schedules the next automatic load. Normally every refreshMs. With "Refresh optimise" on and a
// country selected: no refresh while none of that country's matches are active, a refresh at
// each match's start time, and the normal interval while one is active.
function scheduleNext() {
    clearTimeout(timer);
    let delay = refreshMs();
    let fresh = false;
    const nat = prop('badmintonNationality', 'ALL');
    if (prop('badmintonSmartRefresh', false) === true && nat !== 'ALL') {
        fresh = true;   // wake-ups are timed on purpose, so bypass the cache
        const now = Date.now();
        const open = matches
            .filter(m => m.status !== 'finished' && matchesFilters(m, nat))
            .map(m => ({ m, t: matchStart(m).getTime() }))
            .filter(x => !isNaN(x.t));
        const active = open.some(x => x.m.status === 'live' || x.t <= now);
        if (!active) {
            const next = open.filter(x => x.t > now).map(x => x.t).sort((a, b) => a - b)[0];
            if (next !== undefined) {
                delay = next - now;
            } else {
                // Nothing known: look again after midnight, when a new day's schedule is out
                const midnight = new Date(); midnight.setHours(24, 0, 30, 0);
                delay = midnight - now;
            }
        } else {
            const next = open.filter(x => x.t > now).map(x => x.t).sort((a, b) => a - b)[0];
            if (next !== undefined) delay = Math.min(delay, next - now);
        }
    }
    // setTimeout overflows above ~24.8 days; delays here are far below that
    timer = setTimeout(() => loadAll(false, fresh), Math.max(delay, 1000));
}

// ── Fetch ─────────────────────────────────────────────────────────────────────
// force: ignore the "no active tournament" pause and the cache; fresh: ignore the cache only
async function loadAll(force, fresh) {
    spin(true);
    try {
        loadError = null;
        tournaments = await getTournaments();
        const todayStr = ymd(new Date());
        // Active from the day before the start (the schedule is published then) until the last day
        const tomorrowStr = ymd(new Date(Date.now() + DAY_MS));
        paused = !tournaments.some(t => t.date_start <= tomorrowStr && todayStr <= t.date_end);
        if (paused && !force) {
            // No active tournament: no match calls (the refresh button still forces one)
            matches = [];
            lastFetch = new Date();
            render();
            stamp();
            return;
        }
        // Local today + tomorrow, padded by a day each side: venue times convert across midnight
        const [from, to] = fetchRange();
        // Tournaments overlapping [from, to]; the range is clipped to each tournament's dates
        const jobs = tournaments
            .filter(t => t.date_start <= to && t.date_end >= from)
            .map(t => ({ t, start: t.date_start > from ? t.date_start : from, end: t.date_end < to ? t.date_end : to }));
        // A tournament that has not started yet only needs its schedule once or twice a day
        const maxAge = j => j.t.date_start > todayStr ? Math.max(refreshMs(), 12 * 3600000) : refreshMs();
        const results = await Promise.allSettled(
            jobs.map(j => getMatches(j.t.tournament_code, j.start, j.end, maxAge(j), force || fresh)
                .then(list => list.map(m => normMatch(m, j.t))))
        );
        const ok = results.filter(r => r.status === 'fulfilled');
        if (jobs.length > 0 && ok.length === 0) throw results[0].reason;
        matches = ok.flatMap(r => r.value);
        lastFetch = new Date();
        render();
        stamp();
    } catch (err) {
        loadError = err.message;
        render();
    } finally {
        spin(false);
        scheduleNext();
    }
}

// ── Render ────────────────────────────────────────────────────────────────────
function render() {
    if (view === 'tournaments') { renderTournaments(); return; }
    if (loadError) { showError(loadError); return; }
    const nat = prop('badmintonNationality', 'ALL');
    const today = new Date();
    const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
    const todayStr = ymd(today), tomorrowStr = ymd(tomorrow);
    const terms = playerTerms();
    const filterName = (nat === 'ALL' ? 'All' : countryName(nat)) + (terms.length ? ' (players)' : '');

    const mine = matches.filter(m => matchesFilters(m, nat));
    const byTime = (a, b) => a.time.localeCompare(b.time);
    const onDay = d => m => m.time.slice(0, 10) === d;

    // Matches in progress stay in the main list (no live scores are shown)
    const todayList = mine.filter(onDay(todayStr)).filter(m => m.status !== 'finished').sort(byTime);
    const results = mine.filter(onDay(todayStr)).filter(m => m.status === 'finished').sort((a, b) => b.time.localeCompare(a.time));
    const tomorrowList = mine.filter(onDay(tomorrowStr)).sort(byTime);

    document.getElementById('bt-list-label').textContent = 'Active / Upcoming - ' + filterName;
    document.getElementById('bt-tomorrow-label').textContent = 'Tomorrow - ' + filterName;
    document.getElementById('bt-results-label').textContent = 'Results - ' + filterName;
    // The "today" section is always shown (with an explanation when it is empty)
    document.getElementById('bt-upcoming-section').classList.remove('hidden');
    document.getElementById('bt-upcoming-list').innerHTML = todayList.length
        ? todayList.map(m => rowHTML(m, nat)).join('') : emptyMsg(nat);
    fillSection('results', results, nat);
    fillSection('tomorrow', tomorrowList, nat);
}

function fillSection(name, list, nat) {
    const section = document.getElementById('bt-' + name + '-section');
    const el = document.getElementById('bt-' + name + '-list');
    section.classList.toggle('hidden', list.length === 0);
    el.innerHTML = list.map(m => rowHTML(m, nat)).join('');
}

function emptyMsg(nat) {
    const today = ymd(new Date());
    const next = tournaments.filter(t => t.date_end >= today).sort((a, b) => a.date_start.localeCompare(b.date_start))[0];
    let msg = 'No upcoming matches' + (nat === 'ALL' ? '' : ' for ' + countryName(nat)) + ' today';
    if (paused && next) msg += '. Next tournament: ' + esc(next.tournament_name) + ', ' + esc(next.location) + ', ' + fmtDate(next.date_start) + ' - ' + fmtDate(next.date_end);
    return '<div class="state-msg empty">' + msg + '</div>';
}

// ── Tournaments tab (uses the cached calendar, no extra API calls) ───────────
function renderTournaments() {
    document.getElementById('bt-results-section').classList.add('hidden');
    document.getElementById('bt-tomorrow-section').classList.add('hidden');
    document.getElementById('bt-upcoming-section').classList.remove('hidden');
    document.getElementById('bt-list-label').textContent = 'Tournaments';
    const el = document.getElementById('bt-upcoming-list');
    if (loadError && tournaments.length === 0) { showError(loadError); return; }
    const today = ymd(new Date());
    const list = tournaments
        .filter(t => t.date_end >= today)
        .sort((a, b) => a.date_start.localeCompare(b.date_start));
    if (list.length === 0) {
        el.innerHTML = '<div class="state-msg empty">No ongoing or upcoming tournaments</div>';
        return;
    }
    el.innerHTML = list.map(t => {
        const ongoing = t.date_start <= today;
        const category = String(t.tournament_category || '').replace(/^HSBC BWF World Tour\s*/i, '');
        const prize = t.prize_money ? ' \u00B7 Prize money $' + t.prize_money : '';
        return '<div class="row link' + (ongoing ? ' active' : '') + '" data-url="' + esc(tournamentUrl(t)) + '" data-what="Tournament" title="Click to copy tournament link">' +
            '<div class="meta">' +
            '<span class="time">' + esc(fmtDate(t.date_start) + ' - ' + fmtDate(t.date_end)) + '</span>' +
            '<span class="event" title="' + esc(t.tournament_category) + '">' + esc((ongoing ? 'Ongoing \u00B7 ' : '') + category) + '</span>' +
            '</div>' +
            '<div class="side"><span class="name strong" title="' + esc(t.tournament_name) + '">' + esc(t.tournament_name) + '</span></div>' +
            '<div class="side"><span class="name sub">' + esc(t.location + prize) + '</span></div>' +
            '</div>';
    }).join('');
}

// ── Match card: header line (time + event), then one line per side ───────────
function rowHTML(m, activeNat) {
    const finished = m.status === 'finished';
    const event = [m.tournament, m.round, m.court].filter(Boolean).join(' \u00B7 ');
    // Not finished and the start time has passed: presumed active, green header
    const start = new Date(m.time.replace(' ', 'T'));
    const active = !finished && !isNaN(start) && start <= new Date();
    const state = finished ? ' done' : active ? ' active' : ' upcoming';
    const timeText = (finished ? 'Done ' + fmtClock(m.time) : fmtTime(m.time)) + (m.venueTime && m.time ? ' (venue time)' : '');
    return '<div class="row link' + state + '" data-url="' + esc(m.url) + '" title="Click to copy BWF link' + (m.venueTime ? '. Time zone of the venue unknown: time shown is the local time at the venue' : '') + '">' +
        '<div class="meta">' +
        '<span class="time">' + esc(timeText) + '</span>' +
        '<span class="event" title="' + esc(event) + '">' + esc(event) + '</span>' +
        '</div>' +
        sideHTML(m, 0, activeNat) +
        sideHTML(m, 1, activeNat) +
        '</div>';
}

function sideHTML(m, i, activeNat) {
    const side = m.sides[i];
    const won = m.status === 'finished' && m.winner === i + 1;
    let scores = '';
    if (m.status === 'finished') {
        scores = m.games.map(g => '<span class="set' + (won ? ' won' : '') + '">' + g[i] + '</span>').join('');
    }
    return '<div class="side">' +
        '<span class="cc' + (won ? ' win' : '') + '">' + (side.nats.length ? side.nats.map(flagImg).join('') : flagImg()) + '<span class="cctext" title="' + esc(side.country) + '">' + esc(side.country) + '</span></span>' +
        (side.seed ? '<span class="seed">[' + esc(side.seed) + ']</span>' : '') +
        '<span class="name' + (won ? ' win' : '') + '" title="' + esc(side.name) + '">' + esc(side.name) + '</span>' +
        (scores ? '<span class="scores">' + scores + '</span>' : '') +
        '</div>';
}

// ── Utilities ─────────────────────────────────────────────────────────────────
// "YYYY-MM-DD HH:MM:SS" (tournament local time) -> "HH:MM"
function fmtClock(s) {
    return s && s.length >= 16 ? s.slice(11, 16) : '';
}

function fmtDate(ds) {
    const d = new Date(ds + 'T00:00:00');
    return isNaN(d) ? ds : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

function fmtTime(s) {
    if (!s) return '—';
    const date = s.slice(0, 10);
    const today = new Date();
    const tomorrow = new Date(today); tomorrow.setDate(today.getDate() + 1);
    const clock = fmtClock(s);
    if (date === ymd(today)) return 'Today ' + clock;
    if (date === ymd(tomorrow)) return 'Tomorrow ' + clock;
    return fmtDate(date) + ' ' + clock;
}

function stamp() {
    const t = lastFetch || new Date();
    document.getElementById('bt-updated').textContent =
        'Updated ' + t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) +
        ' · ' + creditsLabel() +
        (paused ? ' · auto refresh paused (no active tournament)' : '');
}

function showError(msg) {
    document.getElementById('bt-results-section').classList.add('hidden');
    document.getElementById('bt-tomorrow-section').classList.add('hidden');
    document.getElementById('bt-upcoming-section').classList.remove('hidden');
    document.getElementById('bt-upcoming-list').innerHTML =
        '<div class="state-msg error">Error: ' + esc(msg) + '</div>';
}

function spin(on) {
    document.querySelector('#bt-refresh-btn span').classList.toggle('spinning', on);
}

Sports.register({
    id: 'badminton',
    label: 'Badminton',
    enabledProp: 'enableBadminton',
    accentProp: 'badmintonAccentColor',
    mediaProp: 'badmintonBackgroundMedia',
    defaultAccent: '#4f8ef7',
    controls: document.getElementById('bt-controls'),
    start,
    applyProps,
    // For the inactivity switch: false only when data is loaded and nothing is live or upcoming
    // (today and tomorrow, with the country and player filters applied)
    hasUpcoming() {
        if (!lastFetch || loadError) return undefined;
        const nat = prop('badmintonNationality', 'ALL');
        return matches.some(m => m.status !== 'finished' && matchesFilters(m, nat));
    }
});
})();
