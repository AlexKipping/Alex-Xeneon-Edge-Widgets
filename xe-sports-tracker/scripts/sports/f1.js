(function () {
'use strict';

const BASE = "https://api.jolpi.ca/ergast/f1/current";
const API_NEXT = BASE + "/next.json";
const API_DRIVERS = BASE + "/driverStandings.json";
const API_TEAMS = BASE + "/constructorStandings.json";

// Primary source is OpenF1. Jolpica is kept as a fallback: its Cloudflare bot challenge blocked widget requests in Dec 2026.
const OF1 = "https://api.openf1.org/v1/";

// OpenF1 circuit_key -> Jolpica-style circuit id (used for the track outline lookups below).
const OF1_CIRCUITS = {
    10: "albert_park", 49: "shanghai", 46: "suzuka", 63: "bahrain", 149: "jeddah", 151: "miami",
    23: "villeneuve", 22: "monaco", 15: "catalunya", 19: "red_bull_ring", 2: "silverstone", 7: "spa",
    4: "hungaroring", 55: "zandvoort", 39: "monza", 153: "madring", 144: "baku", 12: "sepang",
    61: "marina_bay", 9: "americas", 65: "rodriguez", 14: "interlagos", 152: "vegas", 150: "losail",
    70: "yas_marina", 147: "portimao", 59: "istanbul"
};

// OpenF1 team name -> the team ids used for colours and bundled logos.
function teamIdOf(name) {
    const n = String(name || "").toLowerCase();
    if (n.includes("red bull")) return "red_bull";
    if (n.includes("racing bulls") || /\brb\b/.test(n)) return "rb";
    const known = ["mercedes", "ferrari", "mclaren", "williams", "alpine", "haas", "audi", "cadillac"];
    for (const k of known) if (n.includes(k)) return k;
    if (n.includes("aston")) return "aston_martin";
    return n.replace(/[^a-z0-9]+/g, "_");
}

// OpenF1 allows 3 requests per second, so every call goes through one queue with a gap between calls.
let ofQueue = Promise.resolve();
function ofGet(path) {
    const run = async () => {
        for (let attempt = 0; attempt < 3; attempt++) {
            await new Promise(r => setTimeout(r, 400));
            const res = await fetch(OF1 + path);
            if (res.status === 429) { await new Promise(r => setTimeout(r, 1200)); continue; }
            if (res.status === 404) return [];   // OpenF1 answers 404 when a query matches nothing
            if (!res.ok) throw new Error("OpenF1 HTTP " + res.status);
            return res.json();
        }
        throw new Error("OpenF1 rate limited");
    };
    const p = ofQueue.then(run);
    ofQueue = p.catch(() => {});
    return p;
}
const byStart = (a, b) => (a.date_start < b.date_start ? -1 : a.date_start > b.date_start ? 1 : 0);

const TRACK_PATHS = {
    "bahrain": "M30,70 L25,65 L25,60 L30,55 L40,55 L45,50 L55,50 L60,55 L65,50 L75,50 L80,55 L80,65 L75,70 L65,70 L60,75 L50,75 L45,80 L30,80 Z",
    "jeddah": "M20,20 Q30,15 40,20 T60,30 T80,40 Q85,50 80,60 T60,80 T40,85 Q20,80 20,70 Z",
    "albert_park": "M30,30 L70,30 L80,40 L70,60 L60,60 L50,70 L40,70 L30,60 Z",
    "suzuka": "M20,60 C20,40 40,40 50,50 C60,60 80,60 80,40 C80,20 60,20 50,30 C40,40 20,40 20,60 Z",
    "miami": "M20,50 L30,40 L50,40 L60,30 L70,30 L80,40 L80,60 L70,70 L60,70 L50,80 L40,80 L30,70 L20,70 Z",
    "monaco": "M40,30 L60,30 L65,40 L60,50 L65,60 L60,70 L50,70 L45,60 L40,60 L35,50 L40,40 Z",
    "villeneuve": "M20,40 L80,40 L85,50 L80,60 L20,60 L15,50 Z",
    "silverstone": "M40,20 L60,20 L70,30 L75,50 L70,70 L60,80 L40,80 L30,70 L25,50 L30,30 Z",
    "red_bull_ring": "M30,60 L40,40 L60,40 L70,50 L60,70 L40,70 Z",
    "spa": "M30,70 L40,60 L50,60 L60,50 L70,50 L80,60 L70,80 L50,80 L30,70 Z",
    "monza": "M20,50 L80,50 L85,60 L80,70 L20,70 L15,60 Z",
    "marina_bay": "M20,30 L80,30 L80,70 L60,70 L60,60 L40,60 L40,70 L20,70 Z",
    "americas": "M20,50 L30,30 L50,30 L60,40 L70,40 L80,50 L70,70 L50,70 L40,60 L30,60 Z",
    "vegas": "M20,20 L80,20 L80,40 L60,40 L60,60 L80,60 L80,80 L20,80 Z",
    "yas_marina": "M20,40 L40,40 L40,30 L60,30 L60,40 L80,40 L80,60 L60,60 L60,70 L40,70 L40,60 L20,60 Z",
    "generic": "M20,50 Q20,20 50,20 T80,50 T50,80 T20,50"
};

// Round the corners of a straight-segment path (M/L/Z only) so it reads as a smooth circuit.
// Paths that already contain curves are returned unchanged.
function smoothPath(d, radius = 7) {
    if (/[^MLZ\d.,\s-]/i.test(d)) return d;
    const pts = (d.match(/-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?/g) || []).map(p => p.split(',').map(Number));
    const n = pts.length;
    if (n < 3) return d;
    const closed = /Z/i.test(d);
    const toward = (a, b, dist) => {
        const dx = b[0] - a[0], dy = b[1] - a[1], len = Math.hypot(dx, dy) || 1;
        const t = Math.min(dist, len / 2) / len;
        return [a[0] + dx * t, a[1] + dy * t];
    };
    const f = p => p[0].toFixed(2) + ',' + p[1].toFixed(2);
    let out = '';
    for (let i = 0; i < n; i++) {
        const prev = pts[(i - 1 + n) % n], cur = pts[i], next = pts[(i + 1) % n];
        if (!closed && (i === 0 || i === n - 1)) {
            out += (i === 0 ? 'M' : 'L') + f(cur);
            continue;
        }
        const a = toward(cur, prev, radius), b = toward(cur, next, radius);
        out += (out ? 'L' : 'M') + f(a) + 'Q' + f(cur) + ' ' + f(b);
    }
    return out + (closed ? 'Z' : '');
}

// Real circuit outlines from https://github.com/bacinger/f1-circuits (Jolpica circuitId -> dataset id).
const CIRCUIT_GEOJSON = "https://raw.githubusercontent.com/bacinger/f1-circuits/master/f1-circuits.geojson";
const CIRCUIT_IDS = {
    albert_park: "au-1953", bahrain: "bh-2002", shanghai: "cn-2004", catalunya: "es-1991",
    monaco: "mc-1929", villeneuve: "ca-1978", ricard: "fr-1969", red_bull_ring: "at-1969",
    silverstone: "gb-1948", hockenheimring: "de-1932", hungaroring: "hu-1986", spa: "be-1925",
    monza: "it-1922", marina_bay: "sg-2008", sochi: "ru-2014", suzuka: "jp-1962",
    americas: "us-2012", rodriguez: "mx-1962", interlagos: "br-1940", yas_marina: "ae-2009",
    imola: "it-1953", nurburgring: "de-1927", portimao: "pt-2008", mugello: "it-1914",
    sepang: "my-1999", istanbul: "tr-2005", zandvoort: "nl-1948", magny_cours: "fr-1960",
    jeddah: "sa-2021", miami: "us-2022", losail: "qa-2004", madring: "es-2026",
    baku: "az-2016", vegas: "us-2023"
};
let circuitData = null;

// Project lon/lat points into the 100x100 SVG box, preserving aspect ratio.
function projectTrack(coords) {
    const lat0 = coords.reduce((s, c) => s + c[1], 0) / coords.length;
    const k = Math.cos(lat0 * Math.PI / 180);
    const pts = coords.map(c => [c[0] * k, -c[1]]);
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
    const size = Math.max(maxX - minX, maxY - minY) || 1;
    const scale = 70 / size;
    const ox = 50 - ((maxX - minX) * scale) / 2, oy = 50 - ((maxY - minY) * scale) / 2;
    const out = pts.map(p => ((p[0] - minX) * scale + ox).toFixed(1) + "," + ((p[1] - minY) * scale + oy).toFixed(1));
    const closed = Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) < size * 0.02;
    return "M" + out.join(" L") + (closed ? " Z" : "");
}

async function realTrackPath(circuitId) {
    const id = CIRCUIT_IDS[circuitId];
    if (!id) return null;
    try {
        const cached = localStorage.getItem('f1trk:' + id);
        if (cached) return cached;
    } catch (e) { /* storage unavailable */ }
    try {
        if (!circuitData) {
            const res = await fetch(CIRCUIT_GEOJSON);
            if (!res.ok) throw new Error(res.status);
            circuitData = await res.json();
        }
        const f = circuitData.features.find(ft => ft.properties.id === id);
        if (!f) return null;
        const d = projectTrack(f.geometry.coordinates);
        try { localStorage.setItem('f1trk:' + id, d); } catch (e) { /* ignore */ }
        return d;
    } catch (e) {
        return null;
    }
}

// Official 2026 team colours (team = accent, badge = darker shade for the logo circle), from mark-boots/f1-2026-assets.
const TEAM_COLORS = {
    "mercedes": "#27f4d2", "ferrari": "#e8002d", "mclaren": "#ff8000", "red_bull": "#3671c6",
    "williams": "#1868db", "aston_martin": "#229971", "alpine": "#00a1e8", "rb": "#6692ff",
    "haas": "#dee1e2", "audi": "#ff2d00", "cadillac": "#aaaaad"
};
const TEAM_BADGE = {
    "mercedes": "#067e6a", "ferrari": "#5c0012", "mclaren": "#804000", "red_bull": "#142948",
    "williams": "#082145", "aston_martin": "#0f4331", "alpine": "#004e70", "rb": "#0038c2",
    "haas": "#667175", "audi": "#751500", "cadillac": "#58585b"
};
const teamColor = id => TEAM_COLORS[id] || "#777777";
const teamBadge = id => TEAM_BADGE[id] || "#444444";

const UI = {
    path: document.getElementById('f1-track-path'),
    svg: document.getElementById('f1-track-svg'),
    loading: document.getElementById('f1-loading'),
    preRace: document.getElementById('f1-pre-race'),
    liveBox: document.getElementById('f1-live-box'),
    name: document.getElementById('f1-race-name'),
    loc: document.getElementById('f1-race-loc'),
    date: document.getElementById('f1-race-date'),
    round: document.getElementById('f1-round'),
    timerRow: document.querySelector('#sport-f1 .timer-row'),
    timer: { d: document.getElementById('f1-d'), h: document.getElementById('f1-h'), m: document.getElementById('f1-m') },
    lap: { cur: document.getElementById('f1-cur-lap'), tot: document.getElementById('f1-tot-lap') },
    tabs: Array.from(document.querySelectorAll('#f1-controls .tab')),
    viewRace: document.getElementById('f1-view-race'),
    viewStandings: document.getElementById('f1-view-standings'),
    stTitle: document.getElementById('f1-st-title'),
    stSub: document.getElementById('f1-st-sub'),
    stList: document.getElementById('f1-st-list')
};

let raceTime = null, raceTitle = "", tickTimer = null;
let shownRaceJson = null, shownStandingsJson = null;   // what is on screen, to skip redraws of unchanged data
let standings = { drivers: null, teams: null, error: false };
let currentView = 'race';
let lastStartView = null;
let started = false;

/* ---------------- Views ---------------- */

const VIEWS = ['race', 'drivers', 'teams'];

function setView(v) {
    if (!VIEWS.includes(v)) v = 'race';
    currentView = v;
    UI.tabs.forEach(t => t.classList.toggle('active', t.dataset.view === v));
    const isRace = v === 'race';
    UI.viewRace.classList.toggle('active', isRace);
    UI.viewStandings.classList.toggle('active', !isRace);
    if (!isRace) renderStandings(); else fitTrack();
}

UI.tabs.forEach(t => t.addEventListener('click', () => {
    setView(t.dataset.view);
}));

function applyProps() {
    UI.stList.classList.toggle('no-pics-opt', prop('f1ShowPictures', true) === false);

    const sv = prop('f1StartView', 'race');
    if (sv !== lastStartView) {
        lastStartView = sv;
        setView(sv);
    } else if (currentView !== 'race') {
        renderStandings();
    }
}

/* ---------------- Race ---------------- */

// Both fetchers return { title, locality, circuitName, date, round, circuitId }, or null when no race is scheduled.
async function fetchRaceOpenF1() {
    // Include races that started up to 3 hours ago so the live state still shows.
    const since = new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 19);
    const up = (await ofGet(`sessions?session_name=Race&date_start>=${since}`)).filter(x => !x.is_cancelled).sort(byStart);
    if (!up.length) return null;
    const s = up[0];
    const meeting = (await ofGet(`meetings?meeting_key=${s.meeting_key}`))[0] || {};
    const year = (await ofGet(`sessions?year=${s.year}&session_name=Race`)).filter(x => !x.is_cancelled).sort(byStart);
    const round = year.findIndex(x => x.session_key === s.session_key) + 1;
    return {
        title: String(meeting.meeting_name || s.country_name || "Grand Prix").replace("Grand Prix", "GP"),
        locality: meeting.location || s.location || "",
        circuitName: meeting.circuit_short_name || s.circuit_short_name || "",
        date: new Date(s.date_start),
        round: round || "-",
        circuitId: OF1_CIRCUITS[s.circuit_key] || ""
    };
}

async function fetchRaceJolpica() {
    const res = await fetch(API_NEXT);
    if (!res.ok) throw new Error("Jolpica HTTP " + res.status);
    const data = await res.json();
    const r = data.MRData && data.MRData.RaceTable.Races[0];
    if (!r) return null;
    return {
        title: r.raceName.replace("Grand Prix", "GP"),
        locality: r.Circuit.Location.locality,
        circuitName: r.Circuit.circuitName,
        date: new Date(`${r.date}T${r.time || "12:00:00Z"}`),
        round: r.round,
        circuitId: r.Circuit.circuitId
    };
}

async function loadRace() {
    try {
        let race;
        try {
            race = await fetchRaceOpenF1();
        } catch (e1) {
            console.warn("OpenF1 race data unavailable", e1);
            try {
                race = await fetchRaceJolpica();
            } catch (e2) {
                throw new Error(`${e1.message}; ${e2.message}`);
            }
        }
        if (!race) {
            if (!raceTime) UI.loading.textContent = "Season Finished";
            return;
        }
        const json = JSON.stringify(Object.assign({}, race, { date: race.date.toISOString() }));
        if (raceTime && json === shownRaceJson) return;   // same as what is on screen: leave it untouched
        try { localStorage.setItem('f1:race', json); } catch (e) { /* ignore */ }
        shownRaceJson = json;
        setupRace(race);
    } catch (e) {
        console.warn("Race data unavailable", e);
        // Show the real error text so the cause is visible on the widget, and retry soon.
        if (!raceTime) UI.loading.textContent = "Connection Lost (" + (e && e.message ? e.message : e) + ")";
        setTimeout(loadRace, 30000);
    }
}

function setTrack(d) {
    UI.path.setAttribute("d", d);
    fitTrack();
}

// Outlines come from GPS data with north up, so a north-south circuit is tall in a wide widget.
// Orientation (degrees clockwise): CIRCUIT_ROTATION[circuitId] when set, otherwise the best fit,
// which is 0 or 90 depending on which fills the widget better.
const CIRCUIT_ROTATION = {
    // Any angle in degrees clockwise, fitted to two printed 2026 calendar graphics.
    // Circuits not listed here (older venues) use the automatic fit.
    albert_park: 309, shanghai: 123, suzuka: 132, bahrain: 270,
    jeddah: 273, miami: 0, villeneuve: 102, monaco: 66, catalunya: 60,
    red_bull_ring: 339, silverstone: 261, spa: 264, hungaroring: 324, zandvoort: 21,
    monza: 264, madring: 90, baku: 9, marina_bay: 0, americas: 351,
    rodriguez: 318, interlagos: 270, vegas: 267, losail: 297, yas_marina: 66
};

function autoRotation(bw, bh, cw, ch) {
    if (!(bw > 0 && bh > 0 && cw > 0 && ch > 0)) return 0;
    const s0 = Math.min(cw / bw, ch / bh);     // as drawn
    const s90 = Math.min(cw / bh, ch / bw);    // turned a quarter
    return s90 > s0 * 1.1 ? 90 : 0;            // only turn when it is a clear gain
}

let trackCircuit = '';

// Zoom the SVG to the outline's own bounding box so wide or tall circuits fill the available space.
// Needs the SVG to be rendered, so it is skipped while the race view is hidden and re-run when it is shown.
function fitTrack() {
    try {
        const bb = UI.path.getBBox();
        if (!bb.width && !bb.height) return;
        const box = UI.svg.getBoundingClientRect();
        const rot = CIRCUIT_ROTATION[trackCircuit] !== undefined
            ? CIRCUIT_ROTATION[trackCircuit]
            : autoRotation(bb.width, bb.height, box.width, box.height);
        const cx = bb.x + bb.width / 2, cy = bb.y + bb.height / 2;
        let w = bb.width, h = bb.height, mx = 0, my = 0;   // size and centre offset of the turned outline
        if (rot % 180 === 90) { w = bb.height; h = bb.width; }
        else if (rot % 180 !== 0) {
            // Any other angle: extent of the outline's points after turning them about the centre
            const pts = (UI.path.getAttribute("d").match(/-?\d+(?:\.\d+)?,-?\d+(?:\.\d+)?/g) || []).map(p => p.split(',').map(Number));
            const a = rot * Math.PI / 180, co = Math.cos(a), si = Math.sin(a);
            let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
            pts.forEach(([x, y]) => {
                const dx = x - cx, dy = y - cy, rx = dx * co - dy * si, ry = dx * si + dy * co;
                if (rx < x0) x0 = rx; if (rx > x1) x1 = rx; if (ry < y0) y0 = ry; if (ry > y1) y1 = ry;
            });
            if (pts.length) { w = x1 - x0; h = y1 - y0; mx = (x0 + x1) / 2; my = (y0 + y1) / 2; }
        }
        const pad = Math.max(w, h) * 0.04;
        UI.path.setAttribute("transform", rot ? `rotate(${rot} ${cx} ${cy})` : "");
        UI.svg.setAttribute("viewBox", [cx + mx - w / 2 - pad, cy + my - h / 2 - pad, w + pad * 2, h + pad * 2].join(" "));
    } catch (e) { /* not rendered yet */ }
}

function setupRace(race) {
    UI.loading.style.display = 'none';
    raceTitle = race.title;
    UI.name.textContent = raceTitle;

    const d = race.date;
    const dateStr = d.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
    const timeStr = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
    UI.loc.textContent = `${race.locality} | ${race.circuitName}`;
    UI.date.textContent = `${dateStr} ${timeStr}`;
    UI.round.textContent = `RD ${race.round}`;
    const circuitId = race.circuitId;
    trackCircuit = circuitId;
    // A real outline saved earlier is used straight away; otherwise show the hand-drawn fallback
    // and swap in the real outline once loaded.
    let savedTrack = null;
    try { savedTrack = CIRCUIT_IDS[circuitId] && localStorage.getItem('f1trk:' + CIRCUIT_IDS[circuitId]); } catch (e) { /* ignore */ }
    setTrack(savedTrack || smoothPath(TRACK_PATHS[circuitId] || TRACK_PATHS["generic"]));
    realTrackPath(circuitId).then(d => {
        if (d && raceTitle === race.title) setTrack(d);
    });

    raceTime = d;
    clearInterval(tickTimer);
    tickTimer = setInterval(tick, 1000);
    tick();
    fitTrack();
}

function tick() {
    if (!raceTime) return;
    const diff = raceTime - new Date();

    UI.preRace.style.display = 'flex';
    UI.preRace.classList.toggle('live', diff <= 0 && diff > -9000000);

    if (diff > 0) {
        UI.liveBox.style.display = 'none';
        UI.timerRow.style.display = 'flex';
        UI.name.textContent = raceTitle;

        UI.timer.d.textContent = Math.floor(diff / 86400000);
        UI.timer.h.textContent = Math.floor((diff % 86400000) / 3600000);
        UI.timer.m.textContent = Math.floor((diff % 3600000) / 60000);
    } else if (diff > -9000000) {
        UI.liveBox.style.display = 'flex';
        const est = Math.ceil(Math.abs(diff) / 95000);
        UI.lap.cur.textContent = Math.min(est, 60);
        UI.lap.tot.textContent = 60;
    } else {
        UI.liveBox.style.display = 'none';
        UI.name.textContent = "FINISHED";
        UI.timerRow.style.display = 'none';
    }
}

/* ---------------- Standings ---------------- */

// Both fetchers return { drivers, teams }, each { season, round, rows } with normalised rows:
//   drivers: { pos, pts, num, code, given, family, team, teamId, wiki, head, prevPos, prevPts }
//   teams:   { pos, pts, name, teamId, sub, wiki, prevPos, prevPts }
// prevPos / prevPts describe the standings before the latest round (prevPts null = unknown).

// Driver details are cached per season: OpenF1 only lists the drivers of one session, but the standings
// also include drivers who have since left or only appeared in other rounds.
function drvCacheLoad(year) {
    try { return JSON.parse(localStorage.getItem('f1drv:' + year)) || {}; } catch (e) { return {}; }
}
function drvCacheSave(year, c) {
    try { localStorage.setItem('f1drv:' + year, JSON.stringify(c)); } catch (e) { /* ignore */ }
}

async function fetchStandingsOpenF1() {
    let year = new Date().getUTCFullYear(), races = [], done = [];
    for (let i = 0; i < 2 && !done.length; i++, year--) {   // before round 1 of a new year, use last year's standings
        races = (await ofGet(`sessions?year=${year}&session_name=Race`)).filter(x => !x.is_cancelled).sort(byStart);
        done = races.filter(s => new Date(s.date_end) <= Date.now());
    }
    year++;
    if (!done.length) return { drivers: { rows: [] }, teams: { rows: [] } };
    const last = done[done.length - 1];
    const round = races.indexOf(last) + 1;
    const key = last.session_key;
    const [cd, ct, dr] = await Promise.all([
        ofGet(`championship_drivers?session_key=${key}`),
        ofGet(`championship_teams?session_key=${key}`),
        ofGet(`drivers?session_key=${key}`)
    ]);

    const cache = drvCacheLoad(year);
    const slim = d => ({ code: d.name_acronym, given: d.first_name, family: d.last_name, team: d.team_name, head: d.headshot_url });
    dr.forEach(d => { cache[d.driver_number] = slim(d); });
    // Drivers missing from the latest race (left the grid, or only drove in other rounds): look them up across the season.
    // Session keys grow with time, so a lower bound just before round 1 keeps last year's rows out of the way.
    for (const r of cd) {
        if (cache[r.driver_number] || !races.length) continue;
        const rows = (await ofGet(`drivers?driver_number=${r.driver_number}&session_key>=${races[0].session_key - 100}`))
            .sort((a, b) => a.session_key - b.session_key);
        const pick = rows.slice().reverse().find(d => d.headshot_url) || rows[rows.length - 1];
        if (pick) cache[r.driver_number] = slim(pick);
    }
    drvCacheSave(year, cache);

    const rank = (a, b) => a.position_current - b.position_current;
    const driverRows = cd.slice().sort(rank).map(r => {
        const d = cache[r.driver_number] || {};
        return {
            pos: String(r.position_current), pts: r.points_current, num: r.driver_number,
            code: d.code || "#" + r.driver_number, given: d.given || "Driver", family: d.family || "#" + r.driver_number,
            team: d.team || "", teamId: teamIdOf(d.team), wiki: "", head: d.head || "",
            wn: d.given && d.family ? `${d.given} ${d.family}`.replace(/ /g, "_") : "",
            prevPos: r.position_start == null ? null : r.position_start, prevPts: r.points_start == null ? 0 : r.points_start
        };
    });
    const teamRows = ct.slice().sort(rank).map(r => ({
        pos: String(r.position_current), pts: r.points_current, name: r.team_name, teamId: teamIdOf(r.team_name),
        sub: driverRows.filter(d => d.team === r.team_name).map(d => d.code).join(", "), wiki: "",
        prevPos: r.position_start == null ? null : r.position_start, prevPts: r.points_start == null ? 0 : r.points_start
    }));
    return { drivers: { season: year, round, rows: driverRows }, teams: { season: year, round, rows: teamRows } };
}

async function fetchStandingsJolpica() {
    const [dRes, tRes] = await Promise.all([fetch(API_DRIVERS), fetch(API_TEAMS)]);
    if (!dRes.ok || !tRes.ok) throw new Error("Jolpica HTTP " + (dRes.ok ? tRes.status : dRes.status));
    const [dData, tData] = await Promise.all([dRes.json(), tRes.json()]);
    const dList = dData.MRData.StandingsTable.StandingsLists[0];
    const tList = tData.MRData.StandingsTable.StandingsLists[0];
    const [dPrev, tPrev] = await Promise.all([
        dList ? loadPrev(dList.round, 'driverStandings', 'DriverStandings', r => r.Driver.driverId) : null,
        tList ? loadPrev(tList.round, 'constructorStandings', 'ConstructorStandings', r => r.Constructor.constructorId) : null
    ]);
    const prevOf = (prev, id) => !prev ? { prevPos: null, prevPts: null } : { prevPos: (prev[id] || {}).pos == null ? null : prev[id].pos, prevPts: (prev[id] || { pts: 0 }).pts };
    return {
        drivers: dList ? {
            season: dList.season, round: dList.round,
            rows: dList.DriverStandings.map(r => {
                const team = (r.Constructors && r.Constructors[r.Constructors.length - 1]) || {};
                return Object.assign({
                    pos: r.position || r.positionText || "-", pts: r.points, num: r.Driver.permanentNumber,
                    code: r.Driver.code || r.Driver.familyName.slice(0, 3), given: r.Driver.givenName, family: r.Driver.familyName,
                    team: team.name, teamId: team.constructorId, wiki: r.Driver.url, head: ""
                }, prevOf(dPrev, r.Driver.driverId));
            })
        } : { rows: [] },
        teams: tList ? {
            season: tList.season, round: tList.round,
            rows: tList.ConstructorStandings.map(r => Object.assign({
                pos: r.position || r.positionText || "-", pts: r.points, name: r.Constructor.name, teamId: r.Constructor.constructorId,
                sub: `${r.wins} ${r.wins === '1' ? 'win' : 'wins'}`, wiki: r.Constructor.url
            }, prevOf(tPrev, r.Constructor.constructorId)))
        } : { rows: [] }
    };
}

async function loadStandings() {
    try {
        let res;
        try {
            res = await fetchStandingsOpenF1();
        } catch (e1) {
            console.warn("OpenF1 standings unavailable", e1);
            try {
                res = await fetchStandingsJolpica();
            } catch (e2) {
                throw new Error(`${e1.message}; ${e2.message}`);
            }
        }
        const json = JSON.stringify(res);
        if (json === shownStandingsJson && !standings.error) return;   // unchanged: no redraw
        shownStandingsJson = json;
        standings.drivers = res.drivers;
        standings.teams = res.teams;
        standings.error = false;
        try { localStorage.setItem('f1:standings', json); } catch (e) { /* ignore */ }
    } catch (e) {
        console.warn("Standings unavailable", e);
        standings.error = (e && e.message) || true;   // keep last known data, if any
        setTimeout(loadStandings, 30000);
    }
    if (currentView !== 'race') renderStandings();
}

// Standings after the previous round, keyed by id. Null when unavailable (e.g. round 1).
async function loadPrev(round, endpoint, listKey, idOf) {
    const prevRound = Number(round) - 1;
    if (prevRound < 1) return null;
    try {
        const res = await fetch(`${BASE}/${prevRound}/${endpoint}.json`);
        const data = await res.json();
        const list = data.MRData.StandingsTable.StandingsLists[0];
        if (!list) return null;
        const map = {};
        list[listKey].forEach(r => { map[idOf(r)] = { pos: Number(r.position), pts: Number(r.points) }; });
        return map;
    } catch (e) {
        return null;
    }
}

// Points gained and places moved in the most recent round, as HTML for the right-hand column.
function deltaHtml(r) {
    if (r.prevPts == null) return "";
    const gain = Number(r.pts) - r.prevPts;
    const move = r.prevPos == null ? 0 : r.prevPos - Number(r.pos);
    const gainTxt = gain > 0 ? `<span class="gain">+${gain}</span>` : `<span class="gain zero">+0</span>`;
    const mvTxt = move > 0 ? `<span class="mv up">&#9650;${move}</span>`
        : move < 0 ? `<span class="mv down">&#9660;${-move}</span>`
        : `<span class="mv same">&#9644;</span>`;
    return `<div class="delta">${gainTxt}${mvTxt}</div>`;
}

function layoutStandings(n) {
    const list = UI.stList;
    const W = list.clientWidth, H = list.clientHeight;
    if (!W || !H || !n) return;
    const gap = 8, minRow = 60, maxRow = 130, minCol = 300;

    const rowsFit = Math.max(1, Math.floor((H + gap) / (minRow + gap)));
    const maxCols = Math.max(1, Math.floor((W + gap) / (minCol + gap)));
    let cols = Math.ceil(n / rowsFit);
    cols = Math.max(cols, Math.min(maxCols, Math.round(W / 560)));
    cols = Math.max(1, Math.min(cols, maxCols, n));
    const rows = Math.ceil(n / cols);
    const rh = Math.max(minRow, Math.min(maxRow, Math.floor((H - gap * (rows - 1)) / rows)));

    list.style.setProperty('--rh', rh + 'px');
    // Same picture size in every view: sized as if the list had 10 rows (the 20-driver layout), never larger than the row itself.
    const refRh = Math.max(minRow, Math.min(maxRow, Math.floor((H - gap * 9) / 10)));
    list.style.setProperty('--ps', (Math.min(rh, refRh) - 10) + 'px');
    list.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
    list.style.gridTemplateRows = `repeat(${rows}, ${rh}px)`;
    list.classList.toggle('compact', rh < 56);
    list.classList.toggle('tight', rh < 44);
    list.classList.toggle('no-pics', rh < 36 || list.classList.contains('no-pics-opt'));
}

let standingsDrawn = '';   // view + rows currently in the list; reset whenever the list shows a message instead
function renderStandings() {
    const isDrivers = currentView === 'drivers';
    UI.stTitle.textContent = isDrivers ? "Drivers' Championship" : "Constructors' Championship";
    const data = isDrivers ? standings.drivers : standings.teams;

    if (!data || !data.rows.length) standingsDrawn = '';
    if (!data) {
        UI.stSub.textContent = "";
        UI.stList.style.gridTemplateColumns = "1fr";
        UI.stList.style.gridTemplateRows = "auto";
        UI.stList.innerHTML = `<div class="message">${standings.error ? "Connection Lost" + (typeof standings.error === 'string' ? " (" + esc(standings.error) + ")" : "") : "Loading standings..."}</div>`;
        return;
    }
    if (!data.rows.length) {
        UI.stSub.textContent = "";
        UI.stList.style.gridTemplateColumns = "1fr";
        UI.stList.style.gridTemplateRows = "auto";
        UI.stList.innerHTML = `<div class="message">No standings available yet</div>`;
        return;
    }

    UI.stSub.textContent = `${data.season} season | After round ${data.round}` + (standings.error ? " | offline" : "");

    // Redraw only when the content differs: a repeated settings update or an unchanged refresh would
    // otherwise rebuild every row and make the pictures flash back to initials.
    const html = data.rows.map(r => {
        const pos = r.pos;
        const pts = esc(r.pts);
        if (isDrivers) {
            const init = esc(String(r.code).toUpperCase());
            return `<div class="row ${pos === '1' ? 'p1' : ''}" style="--tc:${teamColor(r.teamId)}">
                <div class="pos">${esc(pos)}</div>
                <div class="pic" data-photo="resources/drivers/${esc(r.num)}.png" data-wiki="${esc(r.wiki)}" data-head="${esc(r.head)}" data-wn="${esc(r.wn)}">${init}</div>
                <div class="who"><span class="nm">${esc(r.family)}</span><span class="tm">${esc(r.given)} | ${esc(r.team)}</span></div>
                <div class="pts"><div>${pts}<small>PTS</small></div>${deltaHtml(r)}</div>
            </div>`;
        }
        return `<div class="row ${pos === '1' ? 'p1' : ''}" style="--tc:${teamColor(r.teamId)}">
            <div class="pos">${esc(pos)}</div>
            <div class="pic logo" style="--tb:${teamBadge(r.teamId)}" data-logo="resources/teams/${esc(r.teamId)}.svg" data-wiki="${esc(r.wiki)}">${esc(r.name.slice(0, 3).toUpperCase())}</div>
            <div class="who"><span class="nm">${esc(r.name)}</span><span class="tm">${esc(r.sub)}</span></div>
            <div class="pts"><div>${pts}<small>PTS</small></div>${deltaHtml(r)}</div>
        </div>`;
    }).join("");
    const key = currentView + '|' + html;
    const changed = key !== standingsDrawn;
    if (changed) { standingsDrawn = key; UI.stList.innerHTML = html; }

    layoutStandings(data.rows.length);
    if (changed) loadPictures();
}

if (typeof ResizeObserver !== 'undefined') {
    new ResizeObserver(() => {
        if (currentView === 'race') return;
        const data = currentView === 'drivers' ? standings.drivers : standings.teams;
        if (data && data.rows.length) layoutStandings(data.rows.length);
    }).observe(UI.stList);
}

/* ---------------- Pictures (Wikipedia thumbnails) ---------------- */

const PIC_TTL = 7 * 24 * 3600 * 1000;
const PIC_CACHE_MAX_ENTRIES = 100;
const picMem = new Map();

function wikiTitle(url) {
    try { return new URL(url).pathname.split('/').pop(); } catch (e) { return null; }
}

function picCacheGet(title) {
    const now = Date.now();
    const memoryEntry = picMem.get(title);
    if (memoryEntry) {
        if (now - memoryEntry.t < PIC_TTL) {
            picMem.delete(title);
            picMem.set(title, memoryEntry);
            return memoryEntry.u;
        }
        picMem.delete(title);
    }
    try {
        const key = 'f1pic:' + title;
        const raw = localStorage.getItem(key);
        if (raw) {
            const o = JSON.parse(raw);
            if (o && Number.isFinite(o.t) && now - o.t < PIC_TTL &&
                (o.u === null || typeof o.u === 'string')) {
                rememberPic(title, o.u, o.t);
                return o.u;
            }
            localStorage.removeItem(key);
        }
    } catch (e) { /* storage unavailable */ }
    return undefined;
}

function rememberPic(title, url, timestamp) {
    picMem.delete(title);
    picMem.set(title, { u: url, t: timestamp });
    while (picMem.size > PIC_CACHE_MAX_ENTRIES) picMem.delete(picMem.keys().next().value);
}

function prunePicCache() {
    const keys = [];
    try {
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key && key.startsWith('f1pic:')) keys.push(key);
        }
        const entries = [];
        const now = Date.now();
        keys.forEach(key => {
            try {
                const entry = JSON.parse(localStorage.getItem(key));
                if (!entry || !Number.isFinite(entry.t) || now - entry.t >= PIC_TTL ||
                    (entry.u !== null && typeof entry.u !== 'string')) {
                    localStorage.removeItem(key);
                } else {
                    entries.push({ key, timestamp: entry.t });
                }
            } catch (e) {
                localStorage.removeItem(key);
            }
        });
        entries.sort((a, b) => a.timestamp - b.timestamp);
        entries.slice(0, Math.max(0, entries.length - PIC_CACHE_MAX_ENTRIES))
            .forEach(entry => localStorage.removeItem(entry.key));
    } catch (e) { /* storage unavailable */ }
}

prunePicCache();

function picCacheSet(title, url) {
    const timestamp = Date.now();
    rememberPic(title, url, timestamp);
    try {
        prunePicCache();
        localStorage.setItem('f1pic:' + title, JSON.stringify({ u: url, t: timestamp }));
        prunePicCache();
    } catch (e) { /* ignore */ }
}

async function fetchPic(title) {
    const cached = picCacheGet(title);
    if (cached !== undefined) return cached;
    try {
        const res = await fetch('https://en.wikipedia.org/api/rest_v1/page/summary/' + title);
        if (!res.ok) throw new Error(res.status);
        const j = await res.json();
        const u = (j.thumbnail && j.thumbnail.source) || null;
        picCacheSet(title, u);
        return u;
    } catch (e) {
        return null;
    }
}

function loadPictures() {
    UI.stList.querySelectorAll('.pic').forEach(async el => {
        const bundled = el.dataset.logo || el.dataset.photo;
        if (bundled) {
            // Bundled team logo / driver portrait; fall back to the Wikipedia image if the file is missing.
            const local = new Image();
            local.alt = "";
            local.onload = () => { if (el.isConnected) { el.textContent = ""; el.appendChild(local); } };
            local.onerror = () => loadWikiPic(el, !!el.dataset.logo);
            local.src = bundled;
            return;
        }
        loadWikiPic(el, false);
    });
}

async function loadWikiPic(el, mono) {
    // Wikipedia thumbnail when a link is known (Jolpica data), otherwise the OpenF1 headshot (drivers only).
    const title = wikiTitle(el.dataset.wiki);
    let src = title ? await fetchPic(title) : null;
    if (!src && !mono) src = el.dataset.head || null;
    // No headshot either (OpenF1 has none for some drivers): try Wikipedia by name.
    if (!src && !mono && el.dataset.wn) src = await fetchPic(encodeURIComponent(el.dataset.wn));
    if (!src || !el.isConnected) return;
    const img = new Image();
    img.alt = "";
    img.referrerPolicy = "no-referrer";
    if (mono) img.className = "mono";   // Wikipedia logos are dark artwork, so flatten them to white
    img.onload = () => { if (el.isConnected) { el.textContent = ""; el.appendChild(img); } };
    img.src = src;
}

/* ---------------- Boot ---------------- */

function start() {
    if (started) return;
    started = true;
    // Last known race and standings straight away, replaced when the fresh data arrives
    try {
        const raw = localStorage.getItem('f1:race');
        const r = JSON.parse(raw);
        if (r) {
            r.date = new Date(r.date);
            if (!isNaN(r.date) && r.date - Date.now() > -9000000) { shownRaceJson = raw; setupRace(r); }   // skip a race that is long over
        }
    } catch (e) { /* ignore */ }
    try {
        const raw = localStorage.getItem('f1:standings');
        const s = JSON.parse(raw);
        if (s && s.drivers && s.teams) { shownStandingsJson = raw; standings.drivers = s.drivers; standings.teams = s.teams; }
    } catch (e) { /* ignore */ }
    loadRace();
    loadStandings();
    setInterval(loadStandings, 10 * 60 * 1000);
    setInterval(loadRace, 30 * 60 * 1000);
}

Sports.register({
    id: 'f1',
    label: 'F1',
    enabledProp: 'enableF1',
    accentProp: 'f1AccentColor',
    mediaProp: 'f1BackgroundMedia',
    defaultAccent: '#e10600',
    controls: document.getElementById('f1-controls'),
    start,
    applyProps,
    // The lists need a visible container to measure, so lay them out again when the sport is shown
    onShow() { if (currentView === 'race') fitTrack(); else renderStandings(); }
});
})();
