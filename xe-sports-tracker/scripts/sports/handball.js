(function () {
'use strict';

// ── API-Sports Handball adapter ───────────────────────────────────────────────
// Free plan: 100 requests per day. One call returns every game of a date (all leagues), so a refresh
// costs 1 call for today, and tomorrow is only re-fetched every few hours. Responses are cached in
// localStorage and the widget stops refreshing by itself when the daily budget is nearly used.
const API_BASE = 'https://v1.handball.api-sports.io/';
const DAY_LIMIT = 100;
const AUTO_STOP_AT = 90;           // automatic refreshes stop here; the refresh button can still use the rest
const TOMORROW_MAX_AGE = 6 * 3600000;

const LIVE = ['1H', '2H', 'HT', 'ET', 'BT', 'PT', 'INT'];
const DONE = ['FT', 'AET', 'AP', 'AWD', 'WO'];
const OFF = { POST: 'Postponed', CANC: 'Cancelled', ABD: 'Abandoned', SUSP: 'Suspended' };

function cacheGet(key, maxAgeMs) {
    try {
        const raw = localStorage.getItem('hb:' + key);
        if (!raw) return null;
        const e = JSON.parse(raw);
        if (Date.now() - e.ts > maxAgeMs) return null;
        return e;
    } catch (e) { return null; }
}
function cacheSet(key, data) {
    try { localStorage.setItem('hb:' + key, JSON.stringify({ ts: Date.now(), data })); } catch (e) { /* ignore */ }
}

// Requests made today. The API's own counter is the source of truth: it is read from the
// /status endpoint (does not count against the quota) at start and from the rate-limit headers
// after each call. The local tally is only a fallback while neither has been read yet.
// Note: API-Sports resets its day at 00:00 UTC, the local tally uses the local day.
const todayKey = () => 'calls-' + ymd(new Date());
let usage = null;   // { current, limit } as reported by API-Sports
function setUsage(current, limit) {
    current = Number(current); limit = Number(limit);
    if (isNaN(current)) return;
    usage = { current, limit: isNaN(limit) || limit <= 0 ? DAY_LIMIT : limit };
}
function countCall(res) {
    try {
        localStorage.setItem('hb:' + todayKey(), String((Number(localStorage.getItem('hb:' + todayKey())) || 0) + 1));
    } catch (e) { /* ignore */ }
    let remaining = null, limit = null;
    try {
        remaining = res.headers.get('x-ratelimit-requests-remaining');
        limit = res.headers.get('x-ratelimit-requests-limit');
    } catch (e) { /* header not readable */ }
    if (remaining !== null && remaining !== '' && !isNaN(Number(remaining))) {
        const l = Number(limit) > 0 ? Number(limit) : DAY_LIMIT;
        setUsage(l - Number(remaining), l);
    } else {
        refreshUsage();   // headers not exposed to the widget: ask the status endpoint instead
    }
}
let usageInflight = null;
function refreshUsage() {
    const key = String(prop('handballApiKey', '')).trim();
    if (!key) return Promise.resolve();
    if (usageInflight) return usageInflight;
    usageInflight = (async () => {
        try {
            const res = await fetch(API_BASE + 'status', { headers: { 'x-apisports-key': key, 'Accept': 'application/json' } });
            if (!res.ok) return;
            const json = await res.json();
            const r = json && json.response;
            const req = r && (Array.isArray(r) ? r[0] : r).requests;
            if (req) { setUsage(req.current, req.limit_day); stamp(); }
        } catch (e) { /* keep the previous value */ }
        finally { usageInflight = null; }
    })();
    return usageInflight;
}
function callsToday() {
    if (usage) return usage.current;
    try { return Number(localStorage.getItem('hb:' + todayKey())) || 0; } catch (e) { return 0; }
}
const budgetLeft = () => (usage ? usage.limit : DAY_LIMIT) - callsToday();

function timezone() {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; }
}

async function apiGet(endpoint, params) {
    const key = String(prop('handballApiKey', '')).trim();
    if (!key) throw new Error('Enter your API-Sports key in the widget settings');
    const url = API_BASE + endpoint + '?' + new URLSearchParams(params);
    const res = await fetch(url, { headers: { 'x-apisports-key': key, 'Accept': 'application/json' } });
    if (res.status === 401 || res.status === 403) throw new Error('Invalid API key (' + res.status + ')');
    if (res.status === 429) throw new Error('Too many requests to API-Sports (429), try again shortly');
    if (!res.ok) throw new Error('API-Sports ' + res.status);
    const json = await res.json();
    countCall(res);
    // Errors (bad key, plan limits, daily limit) come back as 200 with an "errors" object or array
    const errs = json.errors;
    const list = Array.isArray(errs) ? errs : Object.values(errs || {});
    if (list.length) throw new Error(list.map(String).join('; '));
    return json.response || [];
}

// Local date as YYYY-MM-DD
function ymd(d) {
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
}

// All games of one local date. Concurrent callers share one request.
const inflight = {};
async function getGames(dateStr, maxAgeMs, force) {
    const key = 'g-' + dateStr;
    if (!force) {
        const hit = cacheGet(key, maxAgeMs);
        if (hit) return hit.data;
    }
    if (inflight[key]) return inflight[key];
    inflight[key] = (async () => {
        try {
            console.debug('[handball] games', dateStr);
            const tz = timezone();
            const list = await apiGet('games', tz ? { date: dateStr, timezone: tz } : { date: dateStr });
            cacheSet(key, list);
            return list;
        } finally {
            delete inflight[key];
        }
    })();
    return inflight[key];
}

// Team countries. The API gives the competition's country, not each team's, so:
//  - in a country's own competition both teams get that country (club leagues)
//  - in World/Europe/Asia... competitions the country is read from the team name (national teams)
const MEDIA = 'https://media.api-sports.io/';
const REGIONS = ['world', 'europe', 'asia', 'africa', 'north america', 'south america', 'oceania', 'international', ''];
const NATIONS = {
    bangladesh: 'bd', bhutan: 'bt', nepal: 'np', 'sri lanka': 'lk', pakistan: 'pk', afghanistan: 'af', syria: 'sy', lebanon: 'lb', palestine: 'ps', yemen: 'ye', mongolia: 'mn', myanmar: 'mm', cambodia: 'kh', laos: 'la', brunei: 'bn', maldives: 'mv', turkmenistan: 'tm', kyrgyzstan: 'kg', tajikistan: 'tj', 'north korea': 'kp', macao: 'mo', 'east timor': 'tl', nigeria: 'ng', senegal: 'sn', cameroon: 'cm', congo: 'cg', 'dr congo': 'cd', gabon: 'ga', ghana: 'gh', 'ivory coast': 'ci', 'cape verde': 'cv', kenya: 'ke', guinea: 'gn', benin: 'bj', niger: 'ne', 'burkina faso': 'bf', togo: 'tg', mauritania: 'mr', libya: 'ly', 'south africa': 'za', namibia: 'na', uganda: 'ug', rwanda: 'rw', madagascar: 'mg', mozambique: 'mz', zambia: 'zm', zimbabwe: 'zw', ethiopia: 'et', sudan: 'sd', venezuela: 've', paraguay: 'py', peru: 'pe', ecuador: 'ec', bolivia: 'bo', 'costa rica': 'cr', panama: 'pa', 'puerto rico': 'pr', 'dominican republic': 'do', guatemala: 'gt', nicaragua: 'ni', honduras: 'hn', 'el salvador': 'sv', haiti: 'ht', jamaica: 'jm', bahamas: 'bs', suriname: 'sr', malta: 'mt', andorra: 'ad', 'san marino': 'sm', liechtenstein: 'li', monaco: 'mc', azerbaijan: 'az', armenia: 'am', scotland: 'gb-sct', wales: 'gb-wls', 'northern ireland': 'gb-nir', gibraltar: 'gi', turkiye: 'tr',
    oman: 'om', mali: 'ml',
    albania: 'al', 'hong kong': 'hk', taiwan: 'tw', singapore: 'sg', indonesia: 'id', malaysia: 'my', philippines: 'ph', macau: 'mo', algeria: 'dz', angola: 'ao', argentina: 'ar', australia: 'au', austria: 'at', bahrain: 'bh',
    belarus: 'by', belgium: 'be', 'bosnia and herzegovina': 'ba', bosnia: 'ba', brazil: 'br', bulgaria: 'bg', canada: 'ca',
    chile: 'cl', china: 'cn', 'chinese taipei': 'tw', colombia: 'co', croatia: 'hr', cuba: 'cu', cyprus: 'cy',
    'czech republic': 'cz', czechia: 'cz', denmark: 'dk', egypt: 'eg', england: 'gb-eng', estonia: 'ee',
    'faroe islands': 'fo', finland: 'fi', france: 'fr', georgia: 'ge', germany: 'de', greece: 'gr', hungary: 'hu',
    iceland: 'is', india: 'in', iran: 'ir', iraq: 'iq', ireland: 'ie', israel: 'il', italy: 'it', japan: 'jp',
    jordan: 'jo', kazakhstan: 'kz', kosovo: 'xk', kuwait: 'kw', latvia: 'lv', lithuania: 'lt', luxembourg: 'lu',
    macedonia: 'mk', 'north macedonia': 'mk', mexico: 'mx', moldova: 'md', montenegro: 'me', morocco: 'ma',
    netherlands: 'nl', 'new zealand': 'nz', norway: 'no', poland: 'pl', portugal: 'pt', qatar: 'qa', romania: 'ro',
    russia: 'ru', 'saudi arabia': 'sa', serbia: 'rs', slovakia: 'sk', slovenia: 'si', 'south korea': 'kr', korea: 'kr',
    spain: 'es', sweden: 'se', switzerland: 'ch', thailand: 'th', tunisia: 'tn', turkey: 'tr', ukraine: 'ua',
    'united arab emirates': 'ae', uruguay: 'uy', usa: 'us', 'united states': 'us', uzbekistan: 'uz', vietnam: 'vn',
};
const NATION_NAMES = {};
Object.keys(NATIONS).forEach(n => { if (!NATION_NAMES[NATIONS[n]]) NATION_NAMES[NATIONS[n]] = n.replace(/\b\w/g, c => c.toUpperCase()); });
NATION_NAMES.gb = 'Great Britain'; NATION_NAMES.us = 'USA'; NATION_NAMES.kr = 'South Korea'; NATION_NAMES.cz = 'Czechia'; NATION_NAMES.mk = 'North Macedonia';

// "Denmark W", "Spain U20", "France Women" -> "denmark"
const teamNation = name => NATIONS[fold(name).replace(/\s+(w|m|women|men|u\d{2})$/, '').trim()] || '';

// Club countries from the teams endpoint: one request per competition and season lists every team
// with its country, cached for 30 days. teamCountries maps team id -> { name, flag }.
const teamCountries = {};
const TEAMS_MAX_AGE = 30 * 86400000;
const TEAMS_RETRY_AFTER = 12 * 3600000;
const teamFlag = (code, flag) => flag || (code ? MEDIA + 'flags/' + String(code).toLowerCase() + '.svg' : '');

function learnTeams(list) {
    (list || []).forEach(t => { if (t.id && t.name) teamCountries[t.id] = { name: t.name, flag: t.flag || '' }; });
}

async function getLeagueTeams(leagueId, season) {
    const key = 't-' + leagueId + '-' + season;
    const hit = cacheGet(key, TEAMS_MAX_AGE);
    if (hit) { learnTeams(hit.data); return; }
    // A failed lookup (plan limit, unknown field) is not repeated for 12 hours; low budget skips it
    if (cacheGet(key + '-fail', TEAMS_RETRY_AFTER) || budgetLeft() <= 12) return;
    try {
        console.debug('[handball] teams', leagueId, season);
        const rows = await apiGet('teams', { league: leagueId, season });
        const list = rows.filter(t => t.country && t.country.name)
            .map(t => ({ id: t.id, name: t.country.name, flag: teamFlag(t.country.code, t.country.flag) }));
        cacheSet(key, list);
        learnTeams(list);
    } catch (e) {
        cacheSet(key + '-fail', true);
    }
}

// Looks up the competitions in raw whose teams have no known country (continental cups)
async function enrichTeams(raw) {
    const need = new Map();
    raw.forEach(g => {
        const l = g.league || {};
        if (!REGIONS.includes(fold((g.country || {}).name)) || !l.id || !l.season) return;
        const unknown = ['home', 'away'].some(k => {
            const t = (g.teams || {})[k];
            return t && !teamCountries[t.id] && !teamNation(t.name) && !ehfNationFor(l.name, t.name);
        });
        if (unknown) need.set(l.id + '-' + l.season, { id: l.id, season: l.season });
    });
    for (const n of need.values()) await getLeagueTeams(n.id, n.season);
}

function teamCountry(g, t) {
    if (teamCountries[t.id]) return teamCountries[t.id];
    const teamName = t.name;
    const c = g.country || {};
    if (!REGIONS.includes(fold(c.name))) {
        const code = String(c.code || '').toLowerCase();
        return { name: c.name, flag: c.flag || (code ? MEDIA + 'flags/' + code + '.svg' : '') };
    }
    const iso = teamNation(teamName) || ehfNationFor((g.league || {}).name, teamName);
    return iso ? { name: NATION_NAMES[iso] || iso.toUpperCase(), flag: MEDIA + 'flags/' + iso + '.svg' } : { name: '', flag: '' };
}

function normGame(g) {
    const short = (g.status && g.status.short) || 'NS';
    const status = DONE.includes(short) ? 'finished' : LIVE.includes(short) ? 'live' : OFF[short] ? 'off' : 'upcoming';
    const ts = Number(g.timestamp) ? Number(g.timestamp) * 1000 : Date.parse(g.date);
    const teams = g.teams || {}, scores = g.scores || {};
    const side = k => {
        const t = teams[k] || {};
        return {
            id: t.id,
            name: t.name || '?',
            // The API's logo, or the same image from its media server when only the id is given
            logo: t.logo || (t.id ? MEDIA + 'handball/teams/' + t.id + '.png' : ''),
            country: teamCountry(g, t),
            score: scores[k] === null || scores[k] === undefined ? null : scores[k],
        };
    };
    const league = g.league || {};
    return {
        id: String(g.id),
        ts,
        status,
        offLabel: OFF[short] || '',
        league: league.name || '',
        leagueId: league.id,
        season: league.season,
        country: (g.country && g.country.name) || '',
        sides: [side('home'), side('away')],
    };
}

// ── Filters ───────────────────────────────────────────────────────────────────
const fold = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
const terms = name => String(prop(name, '')).split(',').map(fold).filter(Boolean);

// Excluded tournaments: a game is dropped when its competition name contains any of the terms
// (for example "1. division"). Applies to the Matches and the Tournaments views.
function isExcluded(g) {
    const ex = terms('handballExclude');
    if (!ex.length) return false;
    const league = fold(g.league);
    return ex.some(t => league.includes(t));
}

// Country: matches the league's country, a national team of that name (Denmark, Denmark W),
// or either team's resolved country (club teams in continental cups)
// Teams: matches either team name. Empty field = no filter. Both filters must pass.
function matchesFilters(g) {
    if (isExcluded(g)) return false;
    const country = fold(prop('handballCountry', ''));
    const teams = terms('handballTeams');
    const names = g.sides.map(s => fold(s.name));
    if (country) {
        // Compare by ISO code where known so "Czech Republic" and "Czechia" are the same country
        const key = n => NATIONS[fold(n)] || fold(n);
        const want = key(country);
        const hit = [g.country, ...g.sides.map(s => s.country && s.country.name), ...g.sides.map(s => s.name)]
            .some(n => n && key(n.replace(/\s+(W|M|Women|Men|U\d{2})$/i, '')) === want);
        if (!hit) return false;
    }
    if (teams.length && !names.some(n => teams.some(t => n.includes(t)))) return false;
    return true;
}

// ── EHF links ─────────────────────────────────────────────────────────────────
// EHF competition sites follow https://<site>.eurohandball.com/<men|women>/<2026-27>/ (matches under /matches/).
// An exact match page needs EHF's own match number, which the API does not have, so a match links to the
// competition's matches page. Competitions that are not EHF club cups have no link.
function ehfCompetitionUrl(g, page) {
    if (fold(g.country) !== 'europe' || !g.season) return '';
    const site = /european league/i.test(g.league) ? 'ehfel' : /european cup/i.test(g.league) ? 'ehfec'
        : /champions league/i.test(g.league) ? 'ehfcl' : '';
    if (!site) return '';
    const gender = /women|feminin|femenin|damen|dames/i.test(g.league) ? 'women' : 'men';
    const year = Number(g.season);
    return 'https://' + site + '.eurohandball.com/' + gender + '/' + year + '-' + String(year + 1).slice(2) + '/' + (page || '');
}

// ── Exact EHF match pages ─────────────────────────────────────────────────────
// EHF's live-score feed lists the next three days of EHF matches with their page address. The feed sends no
// CORS headers, so it is read through the public reader r.jina.ai (a third-party service; if it fails, cards
// fall back to the competition link above). Nothing from the user is sent except the request itself.
const EHF_FEED = 'https://www.eurohandball.com/umbraco/api/livescoreapi/GetLiveScoreMatches/1069';
const EHF_FEED_TTL = 60 * 60000;
const EHF_FEED_RETRY = 30 * 60000;
let ehfFeed = [];            // [{ g: 'M'|'F', home: [names], away: [names], url }]
let ehfFeedVersion = 0;

function normEhfFeed(json) {
    const out = [];
    ((json && json.days) || []).forEach(day => (day.liveScoreMatches || []).forEach(x => {
        const m = x.match || {};
        if (!m.url || !m.homeTeam || !m.guestTeam) return;
        let url = String(m.url);
        if (url.startsWith('/')) url = 'https://www.eurohandball.com' + url;
        url = url.replace(/^http:\/\//i, 'https://');
        try { url = new URL(url).href; } catch (e) { return; }
        const tail = String(m.competitionShortName || '').split('-').pop().trim();   // "EHF CL - M", "EHF EURO - W17"
        out.push({
            g: /^W/i.test(tail) ? 'F' : 'M',
            home: [m.homeTeam.name, m.homeTeam.fullName].filter(Boolean),
            away: [m.guestTeam.name, m.guestTeam.fullName].filter(Boolean),
            url,
        });
    }));
    return out;
}

function parseFeedText(text) {
    // The reader wraps the JSON: "Title: ... Markdown Content:\n{json}"
    const i = text.indexOf('{', Math.max(0, text.indexOf('Markdown Content:')));
    const j = text.lastIndexOf('}');
    return i >= 0 && j > i ? JSON.parse(text.slice(i, j + 1)) : null;
}

// Shown in the footer so a missing exact link can be diagnosed
let ehfStatus = '';

async function loadEhfFeed() {
    const hit = cacheGet('ehf-feed', EHF_FEED_TTL);
    if (hit) { ehfStatus = 'EHF feed: ' + hit.data.length + ' matches'; setEhfFeed(hit.data); stamp(); return; }
    if (!ehfFeed.length) {   // stale data is better than none while the reader is unreachable
        const old = cacheGet('ehf-feed', Infinity);
        if (old) setEhfFeed(old.data);
    }
    const failed = cacheGet('ehf-feed-fail', EHF_FEED_RETRY);
    if (failed) { ehfStatus = 'EHF feed unavailable (' + failed.data + ')'; stamp(); return; }
    try {
        const ctl = new AbortController();
        const to = setTimeout(() => ctl.abort(), 25000);
        const res = await fetch('https://r.jina.ai/' + EHF_FEED, { signal: ctl.signal });
        clearTimeout(to);
        if (!res.ok) throw new Error('reader ' + res.status);
        const list = normEhfFeed(parseFeedText(await res.text()));
        if (!list.length) throw new Error('empty feed');
        cacheSet('ehf-feed', list);
        ehfStatus = 'EHF feed: ' + list.length + ' matches';
        setEhfFeed(list);
    } catch (e) {
        const why = e.name === 'AbortError' ? 'timeout' : e.message;
        cacheSet('ehf-feed-fail', why);
        ehfStatus = 'EHF feed unavailable (' + why + ')';
    }
    stamp();
}

function setEhfFeed(list) {
    if (JSON.stringify(list) === JSON.stringify(ehfFeed)) return;
    ehfFeed = list;
    ehfFeedVersion++;
    if (started) render();
}

// An API word matches an EHF word when equal, or when it is the start of it (not the other way round:
// "Kielce" must not match "Kiel")
const tokMatch = (a, b) => a === b || (a.length >= 4 && b.startsWith(a));
function nameMatches(apiName, ehfNames) {
    const clean = String(apiName).replace(/\s+(W|U\d{2})$/, '');
    const words = ehfTokens(clean);
    const abbr = new Set(fold(clean).match(/[a-z]{3,}(?=\.)/g) || []);   // "Din." may be a prefix of "Dinamo"
    return words.length > 0 && ehfNames.some(n => {
        const toks = ehfTokens(n);
        return words.every(w => toks.some(t => tokMatch(w, t) || (abbr.has(w) && t.startsWith(w))));
    });
}

// The EHF match page for a game: both teams found in the feed, or (clubs often go by short names such as
// "PSG") one team found when that is the only candidate of an EHF club cup. '' when EHF does not list it.
const matchLinkCache = new Map();
function ehfMatchUrl(g) {
    const key = g.id + '|' + ehfFeedVersion;
    if (matchLinkCache.has(key)) return matchLinkCache.get(key);
    const gender = /women|feminin|femenin|damen|dames|kvinn|kvinde/i.test(g.league) || g.sides.some(s => /\sW$/.test(s.name)) ? 'F' : 'M';
    const [a, b] = [g.sides[0].name, g.sides[1].name];
    const cands = ehfFeed.filter(m => m.g === gender);
    let found = '';
    const both = cands.find(m => (nameMatches(a, m.home) && nameMatches(b, m.away)) || (nameMatches(a, m.away) && nameMatches(b, m.home)));
    if (both) found = both.url;
    else if (ehfCompetitionUrl(g, '')) {
        const one = cands.filter(m => [a, b].some(n => nameMatches(n, m.home) || nameMatches(n, m.away)));
        if (one.length === 1) found = one[0].url;
    }
    matchLinkCache.set(key, found);
    return found;
}

// iCUE's embedded browser cannot open links, so a click copies the link. Same method as Toolbox Pro:
// the synchronous execCommand first, the async clipboard API as backup.
let toastTimer = null;
function toast(msg) {
    let el = $('hb-toast');
    if (!el) {
        el = document.createElement('div');
        el.id = 'hb-toast';
        $('sport-handball').appendChild(el);
    }
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 1800);
}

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

// ── State ─────────────────────────────────────────────────────────────────────
let games = [];
let timer = null;
let tickTimer = null;
let started = false;
let lastFetch = null;
let view = 'matches';        // matches | tournaments
let lastStartView = null;
let loadError = null;

const $ = id => document.getElementById(id);

// Shows the games saved by the last session (today and tomorrow, whatever their age) so a page
// switch in iCUE does not leave the widget on "Loading" until the API answers.
function showCached() {
    try {
        const hits = [ymd(new Date()), ymd(new Date(Date.now() + 86400000))]
            .map(d => cacheGet('g-' + d, Infinity)).filter(Boolean);
        if (!hits.length) return;
        games = hits.flatMap(e => e.data).map(normGame);
        lastFetch = new Date(Math.max(...hits.map(e => e.ts)));
        render();
        stamp();
    } catch (e) { /* no usable cache: normal loading */ }
}

// ── Boot ──────────────────────────────────────────────────────────────────────
function start() {
    if (started) return;
    started = true;

    showCached();     // last known games straight away (any age), replaced when the fresh data arrives
    refreshUsage();   // real request counter (free call); not awaited so it never delays the data
    loadAll(false);
    startTimer();

    document.querySelectorAll('#hb-controls .tab').forEach(t => t.addEventListener('click', () => setView(t.dataset.view)));

    // A click on a card copies its EHF link (only cards with a data-url)
    document.querySelector('#sport-handball main').addEventListener('click', e => {
        const el = e.target.closest('[data-url]');
        if (el) copyLink(el.dataset.url, el.dataset.what || 'EHF');
    });

    // A logo that fails to load (404, blocked) becomes an initials badge. 'error' does not bubble: capture it.
    document.querySelector('#sport-handball main').addEventListener('error', e => {
        const t = e.target;
        if (t && t.tagName === 'IMG' && t.classList.contains('logo')) {
            const tmp = document.createElement('div');
            tmp.innerHTML = badgeHTML(t.dataset.name);
            t.replaceWith(tmp.firstChild);
        }
    }, true);

    $('hb-refresh-btn').addEventListener('click', () => {
        loadAll(true);
        startTimer();
    });
}

function applyProps() {
    let sv = prop('handballStartView', 'matches');
    if (sv !== lastStartView) {
        if (sv !== 'tournaments') sv = 'matches';
        lastStartView = sv;
        view = sv;
    }
    updateTabs();
    render();
    if (started && tickTimer) scheduleNext();   // the refresh interval may have changed
}

function setView(v) {
    view = v;
    updateTabs();
    render();
}

function updateTabs() {
    document.querySelectorAll('#hb-controls .tab').forEach(t => t.classList.toggle('active', t.dataset.view === view));
}

function refreshMs() {
    return Math.max(10, Number(prop('handballRefreshMinutes', 30)) || 30) * 60000;
}

function startTimer() {
    // Re-render every minute so the status colours follow the clock (no API calls)
    clearInterval(tickTimer);
    tickTimer = setInterval(render, 60000);
    scheduleNext();
}

function scheduleNext() {
    clearTimeout(timer);
    timer = setTimeout(() => loadAll(false), refreshMs());
}

// ── Fetch ─────────────────────────────────────────────────────────────────────
// force: ignore the cache and the daily budget stop (refresh button)
async function loadAll(force) {
    spin(true);
    try {
        loadError = null;
        if (!force && budgetLeft() <= DAY_LIMIT - AUTO_STOP_AT) {
            // Budget nearly used: keep showing the cached data until tomorrow or a manual refresh
            const cached = [ymd(new Date()), ymd(new Date(Date.now() + 86400000))]
                .map(d => cacheGet('g-' + d, Infinity)).filter(Boolean).flatMap(e => e.data);
            await enrichTeams(cached);   // cache only: skips the request when the budget is low
            games = cached.map(normGame);
            render();
            stamp();
            return;
        }
        const today = new Date();
        const tomorrow = new Date(today.getTime() + 86400000);
        const [a, b] = await Promise.allSettled([
            getGames(ymd(today), refreshMs(), force),
            getGames(ymd(tomorrow), Math.max(refreshMs(), TOMORROW_MAX_AGE), force),
        ]);
        if (a.status === 'rejected') throw a.reason;
        const raw = [...a.value, ...(b.status === 'fulfilled' ? b.value : [])];
        await enrichTeams(raw);
        games = raw.map(normGame);
        lastFetch = new Date();
        render();
        stamp();
        checkLogos(games.flatMap(g => g.sides.map(x => x.logo))).then(() => findWikiLogos(games));
        loadEhfFeed();
    } catch (err) {
        loadError = err.message;
        render();
    } finally {
        spin(false);
        scheduleNext();
    }
}

// ── Render ────────────────────────────────────────────────────────────────────
const dayOf = g => ymd(new Date(g.ts));

function render() {
    if (view === 'tournaments') { renderTournaments(); return; }
    if (loadError) { showError(loadError); return; }
    const todayStr = ymd(new Date());
    const tomorrowStr = ymd(new Date(Date.now() + 86400000));
    const shown = [String(prop('handballCountry', '')).trim(), ...terms('handballTeams')].filter(Boolean);
    const filterName = shown.length ? shown.join(', ') : 'All';

    const mine = games.filter(matchesFilters);
    const byTime = (a, b) => a.ts - b.ts;
    const onDay = d => g => dayOf(g) === d;

    const todayList = mine.filter(onDay(todayStr)).filter(g => g.status !== 'finished').sort(byTime);
    const results = mine.filter(onDay(todayStr)).filter(g => g.status === 'finished').sort((a, b) => b.ts - a.ts);
    const tomorrowList = mine.filter(onDay(tomorrowStr)).sort(byTime);

    $('hb-list-label').textContent = 'Active / Upcoming - ' + filterName;
    $('hb-tomorrow-label').textContent = 'Tomorrow - ' + filterName;
    $('hb-results-label').textContent = 'Results - ' + filterName;
    $('hb-upcoming-section').classList.remove('hidden');
    $('hb-upcoming-list').innerHTML = todayList.length
        ? todayList.map(rowHTML).join('')
        : '<div class="state-msg empty">No upcoming matches' + (shown.length ? ' for ' + esc(filterName) : '') + ' today</div>';
    fillSection('results', results);
    fillSection('tomorrow', tomorrowList);
}

function fillSection(name, list) {
    const section = $('hb-' + name + '-section');
    section.classList.toggle('hidden', list.length === 0);
    $('hb-' + name + '-list').innerHTML = list.map(rowHTML).join('');
}

// Competitions that have games today or tomorrow (taken from the games already fetched, no extra calls)
function renderTournaments() {
    $('hb-results-section').classList.add('hidden');
    $('hb-tomorrow-section').classList.add('hidden');
    $('hb-upcoming-section').classList.remove('hidden');
    $('hb-list-label').textContent = 'Tournaments - today and tomorrow';
    const el = $('hb-upcoming-list');
    if (loadError && games.length === 0) { showError(loadError); return; }
    const todayStr = ymd(new Date());
    const byLeague = new Map();
    games.filter(g => !isExcluded(g)).forEach(g => {
        const key = g.leagueId + '|' + g.league;
        if (!byLeague.has(key)) byLeague.set(key, { name: g.league, country: g.country, url: ehfCompetitionUrl(g, ''), today: 0, tomorrow: 0, live: false });
        const e = byLeague.get(key);
        if (dayOf(g) === todayStr) e.today++; else e.tomorrow++;
        if (g.status === 'live') e.live = true;
    });
    const list = [...byLeague.values()].sort((a, b) => (b.live - a.live) || (b.today - a.today) || a.name.localeCompare(b.name));
    if (list.length === 0) {
        el.innerHTML = '<div class="state-msg empty">No competitions with games today or tomorrow</div>';
        return;
    }
    el.innerHTML = list.map(t =>
        '<div class="row' + (t.live ? ' active' : '') + (t.url ? ' link" data-url="' + esc(t.url) + '" data-what="EHF competition" title="Click to copy EHF competition link' : '') + '">' +
        '<div class="meta">' +
        '<span class="time">' + esc(t.today + ' today · ' + t.tomorrow + ' tomorrow') + '</span>' +
        '<span class="event">' + esc(t.live ? 'Ongoing' : '') + '</span>' +
        '</div>' +
        '<div class="side"><span class="name strong" title="' + esc(t.name) + '">' + esc(t.name) + '</span></div>' +
        '<div class="side"><span class="name sub">' + esc(t.country) + '</span></div>' +
        '</div>'
    ).join('');
}

// ── Team logos ────────────────────────────────────────────────────────────────
// For teams without a logo, the image server returns one "image not available" picture (a fixed size).
// A HEAD request reads that size (the server allows it), and such teams get an initials badge instead.
// Verdicts are cached, so each logo is checked once. If the check fails, the image is shown as is.
const PLACEHOLDER_BYTES = 90381;
const LOGO_TTL = 30 * 86400000;
const LOGO_CACHE_MAX_ENTRIES = 500;
let logoState = Object.create(null); // url -> 'ok' | 'none'
let logoTimes = Object.create(null); // url -> last checked timestamp

function trimTimedEntries(values, timestamps, maxEntries, isFresh) {
    const valid = Object.keys(values)
        .filter(key => Number.isFinite(timestamps[key]) && isFresh(values[key], timestamps[key]))
        .sort((a, b) => timestamps[a] - timestamps[b]);
    const keep = new Set(valid.slice(-maxEntries));
    Object.keys(values).forEach(key => {
        if (!keep.has(key)) {
            delete values[key];
            delete timestamps[key];
        }
    });
}

function saveTimedEntries(storageKey, values, timestamps) {
    try {
        const out = Object.create(null);
        Object.keys(values).forEach(key => { out[key] = [values[key], timestamps[key]]; });
        localStorage.setItem(storageKey, JSON.stringify(out));
    } catch (e) { /* storage unavailable */ }
}

try {
    const raw = JSON.parse(localStorage.getItem('hb:logos') || '{}');
    const cachedCount = Object.keys(raw).length;
    Object.keys(raw).forEach(u => {
        const entry = raw[u];
        if (!Array.isArray(entry) || (entry[0] !== 'ok' && entry[0] !== 'none')) return;
        const ts = Number(entry[1]);
        if (Number.isFinite(ts) && Date.now() - ts < LOGO_TTL) {
            logoState[u] = entry[0];
            logoTimes[u] = ts;
        }
    });
    trimTimedEntries(logoState, logoTimes, LOGO_CACHE_MAX_ENTRIES, (value, ts) => Date.now() - ts < LOGO_TTL);
    if (Object.keys(logoState).length < cachedCount) saveTimedEntries('hb:logos', logoState, logoTimes);
} catch (e) { logoState = Object.create(null); logoTimes = Object.create(null); }
const logoChecking = new Set();

async function checkLogos(urls) {
    const todo = [...new Set(urls)].filter(u => u && !(u in logoState) && !logoChecking.has(u));
    if (!todo.length) return;
    todo.forEach(u => logoChecking.add(u));
    let changed = false;
    for (let i = 0; i < todo.length; i += 6) {
        await Promise.all(todo.slice(i, i + 6).map(async u => {
            let verdict = 'ok';
            try {
                const res = await fetch(u, { method: 'HEAD', referrerPolicy: 'no-referrer' });
                const len = Number(res.headers.get('content-length'));
                if (res.status === 404 || len === PLACEHOLDER_BYTES) verdict = 'none';
            } catch (e) { /* cannot tell: show the image */ }
            logoState[u] = verdict;
            logoTimes[u] = Date.now();
            logoChecking.delete(u);
            if (verdict === 'none') changed = true;
        }));
    }
    trimTimedEntries(logoState, logoTimes, LOGO_CACHE_MAX_ENTRIES, (value, ts) => Date.now() - ts < LOGO_TTL);
    saveTimedEntries('hb:logos', logoState, logoTimes);
    if (changed) render();
}

// "Aalborg Handbold" -> "AH", "Skjern" -> "SK"
function initials(name) {
    const w = String(name || '').replace(/[^\p{L}\p{N} ]/gu, '').trim().split(/\s+/);
    const a = w[0] || '?';
    return (a[0] + (w[1] ? w[1][0] : (a[1] || ''))).toUpperCase();
}
const badgeHTML = name => '<span class="logo badge">' + esc(initials(name)) + '</span>';

// ── EHF club logos ────────────────────────────────────────────────────────────
// scripts/data/ehf-clubs.js is a snapshot of the club list on eurohandball.com (about 890 clubs with a logo).
// Matching is offline: same gender, every significant word of the API's team name found in the EHF name,
// and the same country when it is known. Newest EHF season first, then the shortest name.
// Club-type words that carry no identity (hc, rk, ...) are dropped. The handball word itself is kept, in one
// spelling ("hball"), because "Aarhus Handbold" and "SAH - Aarhus" are different clubs: if the API name has it,
// the EHF name must have it too.
const EHF_SKIP = ['hc', 'hk', 'rk', 'bm', 'ik', 'sk', 'sc', 'fc', 'kc', 'sg', 'tv', 'vfl', 'tsv', 'hsg', 'club', 'team',
    'the', 'and', 'del', 'der', 'von', 'sad'];
const HB_WORDS = ['handball', 'handbal', 'handbol', 'handboll', 'handbold', 'haandbold', 'haandball', 'andebol', 'balonmano', 'handboldklub'];
const ehfTokens = name => fold(name).split(/[^a-z0-9]+/).filter(w => w.length >= 3 && !EHF_SKIP.includes(w))
    .map(w => HB_WORDS.includes(w) ? 'hball' : w);
const EHF = (window.EHF_CLUBS || []).map(r => ({ name: r[0], g: r[1], nat: r[2], season: r[3], path: r[4], toks: ehfTokens(r[0]) }));
const ehfCache = new Map();

const genderOf = (league, teamName) =>
    /\s(W|Women)$/i.test(teamName) || /women|feminin|femenin|damen|dames|kvinn|kvinde/i.test(league) ? 'F' : 'M';

// EHF clubs whose name fits an API team name, closest first. A word written with a dot ("Din. Bucuresti")
// counts as an abbreviation and may be a prefix of 3 or more letters.
function ehfCandidates(name, gender, iso) {
    const clean = String(name).replace(/\s+(W|U\d{2})$/, '');
    const words = ehfTokens(clean);
    if (!words.length || !EHF.length) return [];
    const abbr = new Set(fold(clean).match(/[a-z]{3,}(?=\.)/g) || []);
    const match = (a, b) => tokMatch(a, b) || (abbr.has(a) && b.startsWith(a));
    let hits = EHF.filter(c => c.g === gender && words.every(w => c.toks.some(t => match(w, t))));
    if (iso) hits = hits.filter(c => c.nat === iso || !c.nat);
    // The closest name first (fewest words the API name does not have), then the newest EHF season
    const extra = c => c.toks.filter(t => !words.some(w => match(w, t))).length;
    return hits.sort((a, b) => (extra(a) - extra(b)) || (b.season - a.season) || (a.name.length - b.name.length));
}

// Country of a club (ISO2) from the EHF list when every candidate agrees, else ''
const ehfNationCache = new Map();
function ehfNationFor(league, teamName) {
    const gender = genderOf(league, teamName);
    const key = teamName + '|' + gender;
    if (ehfNationCache.has(key)) return ehfNationCache.get(key);
    const nats = new Set(ehfCandidates(teamName, gender, '').map(c => c.nat).filter(Boolean));
    const iso = nats.size === 1 ? [...nats][0] : '';
    ehfNationCache.set(key, iso);
    return iso;
}

function ehfLogoFor(g, side) {
    const gender = genderOf(g.league, side.name);
    const iso = ((String(side.country && side.country.flag || '').match(/flags\/([a-z-]+)\.svg/i) || [])[1] || '').toLowerCase();
    const key = side.name + '|' + gender + '|' + iso;
    if (ehfCache.has(key)) return ehfCache.get(key);
    const hits = ehfCandidates(side.name, gender, iso);
    // Without a known country only an unambiguous name is accepted
    const found = hits.length && (iso || new Set(hits.map(c => c.path)).size === 1) ? window.EHF_LOGO_BASE + hits[0].path : '';
    ehfCache.set(key, found);
    return found;
}

// Teams without a logo: look for a Wikipedia lead image (usually the club crest). One search request per
// team, cached (found for 30 days, not found for 7). Wikipedia needs no key and does not touch the API budget.
const WIKI_TTL = 30 * 86400000;
const WIKI_MISS_TTL = 7 * 86400000;
const WIKI_CACHE_MAX_ENTRIES = 500;
let wikiLogos = Object.create(null); // team id -> image url, or '' when none was found
let wikiTimes = Object.create(null); // team id -> time of the lookup
try {
    const raw = JSON.parse(localStorage.getItem('hb:wiki') || '{}');
    const cachedCount = Object.keys(raw).length;
    Object.keys(raw).forEach(id => {
        const entry = raw[id];
        if (!Array.isArray(entry) || typeof entry[0] !== 'string') return;
        const [url, ts] = entry;
        if (!Number.isFinite(ts)) return;
        if (Date.now() - ts < (url ? WIKI_TTL : WIKI_MISS_TTL)) { wikiLogos[id] = url; wikiTimes[id] = ts; }
    });
    trimTimedEntries(wikiLogos, wikiTimes, WIKI_CACHE_MAX_ENTRIES,
        (url, ts) => Date.now() - ts < (url ? WIKI_TTL : WIKI_MISS_TTL));
    if (Object.keys(wikiLogos).length < cachedCount) saveTimedEntries('hb:wiki', wikiLogos, wikiTimes);
} catch (e) { wikiLogos = Object.create(null); wikiTimes = Object.create(null); }
const wikiBusy = new Set();
const FILLER = ['handball', 'club', 'team', 'women', 'national', 'handbold', 'hk', 'sc', 'fc'];

async function wikiLogoFor(side) {
    const plain = side.name.replace(/\s+(W|U\d{2})$/, '').trim();
    const nation = teamNation(side.name);
    const query = nation ? plain + ' national handball team' : plain + ' handball club';
    // One request: the top search hits with their lead section, which holds the infobox. (The "page image"
    // feature skips club crests because they are non-free files, so the infobox is read instead.)
    const url = 'https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*&redirects=1' +
        '&generator=search&gsrlimit=3&gsrsearch=' + encodeURIComponent(query) +
        '&prop=revisions&rvprop=content&rvslots=main&rvsection=0';
    const res = await fetch(url);
    if (res.status === 429) throw new Error('rate');
    if (!res.ok) throw new Error('Wikipedia ' + res.status);
    const pages = Object.values(((await res.json()).query || {}).pages || {}).sort((a, b) => a.index - b.index);
    // Accept the first hit whose title shares a real word with the team name, whose text mentions handball
    // (so a town of the same name is skipped) and whose infobox names an image file. Otherwise: no logo.
    const words = fold(plain).split(/[^a-z0-9]+/).filter(w => w.length >= 4 && !FILLER.includes(w));
    const field = (text, names) => {
        const m = text.match(new RegExp('\\|\\s*(?:' + names + ')\\s*=\\s*(?:\\[\\[\\s*(?:File|Image)\\s*:\\s*)?([^\\n|\\]]+)', 'i'));
        const f = m && m[1].trim().replace(/^(File|Image):/i, '');
        if (!f || !/\.(svg|png|jpe?g|gif|webp)$/i.test(f) || /flag[ _]of/i.test(f)) return '';
        return /\.jpe?g$/i.test(f) && !/logo|crest|badge|emblem/i.test(f) ? '' : f;   // a plain .jpg is a photo
    };
    // The infobox must be for a club, team or federation, not for a person or a place
    const isClub = text => /\{\{\s*Infobox[^|\n}]*(club|team|federation|organi[sz]ation|association)/i.test(text) &&
        !/\{\{\s*Infobox[^|\n}]*(biograph|person|player|settlement|sportsperson)/i.test(text);
    for (const p of pages) {
        const text = (((p.revisions || [])[0] || {}).slots || {}).main;
        const body = text ? text['*'] || '' : '';
        if (!words.some(w => fold(p.title).includes(w)) || !isClub(body) ||
            !/handball|håndbold|handbal|balonmano|handboll/i.test(body)) continue;
        const file = field(body, 'logo|logo_image|image_logo|badge|crest') || field(body, 'image');
        if (file) return 'https://en.wikipedia.org/wiki/Special:FilePath/' + encodeURIComponent(file.replace(/_/g, ' ')) + '?width=150';
    }
    return '';
}

async function findWikiLogos(list) {
    const todo = [];
    list.forEach(g => g.sides.forEach(s => {
        const none = (!s.logo || logoState[s.logo] === 'none') && !ehfLogoFor(g, s);
        if (none && s.id && !(s.id in wikiLogos) && !wikiBusy.has(s.id) && !todo.some(x => x.id === s.id)) todo.push(s);
    }));
    if (!todo.length) return;
    // Gentle on Wikipedia: one request at a time, at most 12 teams per refresh, stop when it says slow down
    const batch = todo.slice(0, 12);
    batch.forEach(s => wikiBusy.add(s.id));
    let changed = false;
    for (const s of batch) {
        try {
            const found = await wikiLogoFor(s);
            wikiLogos[s.id] = found;
            wikiTimes[s.id] = Date.now();
            if (found) changed = true;
        } catch (e) {
            wikiBusy.delete(s.id);
            if (e.message === 'rate') break;   // the rest wait for the next refresh
            continue;                           // offline or blocked: try again at the next refresh
        }
        wikiBusy.delete(s.id);
        await new Promise(r => setTimeout(r, 500));
    }
    batch.forEach(s => wikiBusy.delete(s.id));
    trimTimedEntries(wikiLogos, wikiTimes, WIKI_CACHE_MAX_ENTRIES,
        (url, ts) => Date.now() - ts < (url ? WIKI_TTL : WIKI_MISS_TTL));
    saveTimedEntries('hb:wiki', wikiLogos, wikiTimes);
    if (changed) render();
}

// ── Match card: header line (time + competition), then one line per team ─────
function rowHTML(g) {
    const finished = g.status === 'finished';
    const event = [g.league, g.country].filter(Boolean).join(' · ');
    // Live, or not finished and the start time has passed (within 3 hours): green header
    const sinceStart = Date.now() - g.ts;
    const active = g.status === 'live' || (g.status === 'upcoming' && sinceStart >= 0 && sinceStart < 3 * 3600000);
    const state = finished || g.status === 'off' ? ' done' : active ? ' active' : ' upcoming';
    const label = finished ? 'Done ' + fmtClock(g.ts) : g.status === 'off' ? g.offLabel : fmtTime(g.ts);
    // The exact EHF match page when the feed has it, else the competition's matches page for EHF club cups
    const exact = ehfMatchUrl(g);
    const link = exact || ehfCompetitionUrl(g, 'matches/');
    const what = exact ? 'EHF match' : 'EHF matches';
    return '<div class="row' + state + (link ? ' link" data-url="' + esc(link) + '" data-what="' + what + '" title="Click to copy ' + what + ' link' : '') + '">' +
        '<div class="meta">' +
        '<span class="time">' + esc(label) + '</span>' +
        '<span class="event" title="' + esc(event) + '">' + esc(event) + '</span>' +
        '</div>' +
        sideHTML(g, 0) +
        sideHTML(g, 1) +
        '</div>';
}

function sideHTML(g, i) {
    const s = g.sides[i], o = g.sides[1 - i];
    const finished = g.status === 'finished';
    const won = finished && s.score !== null && o.score !== null && s.score > o.score;
    // Order: the EHF logo (cleaner, no white background), the API's logo, a Wikipedia crest, then the initials badge
    const src = ehfLogoFor(g, s) || (s.logo && logoState[s.logo] !== 'none' ? s.logo : '') || wikiLogos[s.id] || '';
    const logo = src
        ? '<img class="logo" src="' + esc(src) + '" data-name="' + esc(s.name) + '" alt="" referrerpolicy="no-referrer">'
        : badgeHTML(s.name);
    const c = s.country;
    const flag = c.flag
        ? '<img class="flag" src="' + esc(c.flag) + '" alt="" referrerpolicy="no-referrer" onerror="this.style.visibility=\'hidden\'">'
        : '<span class="flag"></span>';
    return '<div class="side">' +
        '<span class="cc' + (won ? ' win' : '') + '">' + flag + '<span class="cctext" title="' + esc(c.name) + '">' + esc(c.name) + '</span></span>' +
        logo +
        '<span class="name' + (won ? ' win' : '') + '" title="' + esc(s.name) + '">' + esc(s.name) + '</span>' +
        (finished && s.score !== null ? '<span class="scores"><span class="set' + (won ? ' won' : '') + '">' + esc(s.score) + '</span></span>' : '') +
        '</div>';
}

// ── Utilities ─────────────────────────────────────────────────────────────────
function fmtClock(ts) {
    const d = new Date(ts);
    return isNaN(d) ? '' : d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });
}

function fmtTime(ts) {
    if (!ts) return '—';
    const date = ymd(new Date(ts));
    const now = new Date();
    if (date === ymd(now)) return 'Today ' + fmtClock(ts);
    if (date === ymd(new Date(now.getTime() + 86400000))) return 'Tomorrow ' + fmtClock(ts);
    return new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) + ' ' + fmtClock(ts);
}

function stamp() {
    const t = lastFetch || new Date();
    $('hb-updated').textContent =
        'Updated ' + t.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) +
        ' · ' + callsToday() + ' API calls today (free tier: ' + DAY_LIMIT + ')' +
        (budgetLeft() <= DAY_LIMIT - AUTO_STOP_AT ? ' · auto refresh paused (daily budget)' : '') +
        (ehfStatus ? ' · ' + ehfStatus : '');
}

function showError(msg) {
    $('hb-results-section').classList.add('hidden');
    $('hb-tomorrow-section').classList.add('hidden');
    $('hb-upcoming-section').classList.remove('hidden');
    $('hb-upcoming-list').innerHTML = '<div class="state-msg error">Error: ' + esc(msg) + '</div>';
}

function spin(on) {
    document.querySelector('#hb-refresh-btn span').classList.toggle('spinning', on);
}

Sports.register({
    id: 'handball',
    label: 'Handball',
    enabledProp: 'enableHandball',
    accentProp: 'handballAccentColor',
    mediaProp: 'handballBackgroundMedia',
    defaultAccent: '#ff7a1a',
    controls: $('hb-controls'),
    start,
    applyProps,
    // For the inactivity switch: false only when data is loaded and nothing is live or upcoming
    // (today and tomorrow, with the country and team filters applied)
    hasUpcoming() {
        if ((!lastFetch && !games.length) || loadError) return undefined;
        return games.some(g => (g.status === 'live' || g.status === 'upcoming') && matchesFilters(g));
    }
});
})();
