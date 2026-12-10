'use strict';

// Reads an iCUE control value (global variable injected by iCUE), with a fallback for browser previews.
function prop(name, fallback) {
    try {
        if (Object.prototype.hasOwnProperty.call(window, name)) {
            const v = window[name];
            if (v !== undefined && v !== null && v !== '') return v;
        }
        const v2 = Function('return typeof ' + name + ' !== "undefined" ? ' + name + ' : undefined')();
        if (v2 !== undefined && v2 !== null && v2 !== '') return v2;
    } catch (e) { /* ignore */ }
    return fallback;
}

// Weather data (Open-Meteo, no API key) and the mapping from weather codes to scene parameters.
const Weather = (() => {
    const CACHE_KEY = 'xeWeatherPro.cache.v1';
    const GEO_KEY = 'xeWeatherPro.geo.v1';

    // WMO weather code -> label, icon kind, base scene values
    const CODES = {
        0:  { t: 'Clear sky',            k: 'clear',   cloud: 0.04 },
        1:  { t: 'Mostly clear',         k: 'clear',   cloud: 0.18 },
        2:  { t: 'Partly cloudy',        k: 'partly',  cloud: 0.50 },
        3:  { t: 'Overcast',             k: 'cloud',   cloud: 0.95 },
        45: { t: 'Fog',                  k: 'fog',     cloud: 0.70, fog: 0.85 },
        48: { t: 'Freezing fog',         k: 'fog',     cloud: 0.70, fog: 0.95 },
        51: { t: 'Light drizzle',        k: 'drizzle', cloud: 0.85, rain: 0.22 },
        53: { t: 'Drizzle',              k: 'drizzle', cloud: 0.90, rain: 0.34 },
        55: { t: 'Heavy drizzle',        k: 'drizzle', cloud: 0.92, rain: 0.46 },
        56: { t: 'Freezing drizzle',     k: 'sleet',   cloud: 0.90, rain: 0.30, snow: 0.15 },
        57: { t: 'Freezing drizzle',     k: 'sleet',   cloud: 0.92, rain: 0.40, snow: 0.20 },
        61: { t: 'Light rain',           k: 'rain',    cloud: 0.88, rain: 0.42 },
        63: { t: 'Rain',                 k: 'rain',    cloud: 0.92, rain: 0.66 },
        65: { t: 'Heavy rain',           k: 'rain',    cloud: 0.97, rain: 0.92 },
        66: { t: 'Freezing rain',        k: 'sleet',   cloud: 0.92, rain: 0.55, snow: 0.20 },
        67: { t: 'Heavy freezing rain',  k: 'sleet',   cloud: 0.97, rain: 0.80, snow: 0.30 },
        71: { t: 'Light snow',           k: 'snow',    cloud: 0.85, snow: 0.35 },
        73: { t: 'Snow',                 k: 'snow',    cloud: 0.92, snow: 0.62 },
        75: { t: 'Heavy snow',           k: 'snow',    cloud: 0.97, snow: 0.95 },
        77: { t: 'Snow grains',          k: 'snow',    cloud: 0.88, snow: 0.45 },
        80: { t: 'Light showers',        k: 'rain',    cloud: 0.75, rain: 0.45 },
        81: { t: 'Showers',              k: 'rain',    cloud: 0.85, rain: 0.70 },
        82: { t: 'Violent showers',      k: 'rain',    cloud: 0.95, rain: 1.00 },
        85: { t: 'Snow showers',         k: 'snow',    cloud: 0.80, snow: 0.50 },
        86: { t: 'Heavy snow showers',   k: 'snow',    cloud: 0.92, snow: 0.90 },
        95: { t: 'Thunderstorm',         k: 'thunder', cloud: 0.97, rain: 0.70, thunder: 1 },
        96: { t: 'Thunderstorm, hail',   k: 'thunder', cloud: 0.98, rain: 0.85, thunder: 1 },
        99: { t: 'Severe thunderstorm',  k: 'thunder', cloud: 1.00, rain: 0.95, thunder: 1 }
    };
    // Settings preview: pretend weather
    const PREVIEW = {
        clear: 0, partly: 2, overcast: 3, fog: 45, drizzle: 53, rain: 63, storm: 65,
        thunder: 95, snow: 73, blizzard: 75
    };

    const info = code => CODES[code] || CODES[(code >= 95 ? 95 : code >= 80 ? 81 : code >= 70 ? 73 : code >= 60 ? 63 : code >= 50 ? 53 : code >= 40 ? 45 : code >= 3 ? 3 : 0)];

    function loadJson(key) {
        try { const s = localStorage.getItem(key); return s ? JSON.parse(s) : null; } catch (e) { return null; }
    }
    function saveJson(key, v) {
        try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* ignore */ }
    }

    async function getJson(url) {
        const ctl = new AbortController();
        const to = setTimeout(() => ctl.abort(), 15000);
        try {
            const r = await fetch(url, { signal: ctl.signal, cache: 'no-store' });
            if (!r.ok) throw new Error('HTTP ' + r.status);
            return await r.json();
        } finally { clearTimeout(to); }
    }

    // City name or "lat,lon" -> { name, lat, lon }
    async function geocode(query) {
        const q = String(query || '').trim();
        const m = q.match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);
        if (m) return { name: '', lat: +m[1], lon: +m[2] };
        const cache = loadJson(GEO_KEY);
        if (cache && cache.q === q && cache.place) return cache.place;
        const j = await getJson('https://geocoding-api.open-meteo.com/v1/search?count=1&language=en&format=json&name=' + encodeURIComponent(q));
        const r = j && j.results && j.results[0];
        if (!r) throw new Error('Location not found');
        const place = { name: r.name + (r.country_code ? ', ' + r.country_code : ''), lat: r.latitude, lon: r.longitude };
        saveJson(GEO_KEY, { q, place });
        return place;
    }

    async function fetchWeather(place, opts) {
        const u = new URLSearchParams({
            latitude: place.lat, longitude: place.lon,
            current: 'temperature_2m,apparent_temperature,relative_humidity_2m,precipitation,weather_code,cloud_cover,pressure_msl,wind_speed_10m,wind_direction_10m,is_day',
            hourly: 'temperature_2m,weather_code,precipitation_probability,visibility,uv_index',
            daily: 'temperature_2m_max,temperature_2m_min,sunrise,sunset,precipitation_probability_max',
            forecast_days: 3, timezone: 'auto',
            temperature_unit: opts.imperial ? 'fahrenheit' : 'celsius',
            wind_speed_unit: opts.windUnit,
            precipitation_unit: opts.imperial ? 'inch' : 'mm'
        });
        const j = await getJson('https://api.open-meteo.com/v1/forecast?' + u.toString());
        if (!j || !j.current) throw new Error('Bad response');
        return { place, fetched: Date.now(), opts, raw: j };
    }

    function loadCache(key) {
        const c = loadJson(CACHE_KEY);
        return c && c.key === key ? c.data : null;
    }
    function saveCache(key, data) { saveJson(CACHE_KEY, { key, data }); }

    // ---- derived values for the UI and the scene ----

    const parseLocal = s => Date.parse(s + (s.length === 16 ? ':00Z' : 'Z'));  // location-local string -> pseudo-UTC ms

    // Moon phase from the date (mean synodic month, good to about a day).
    // c = cos(phase angle): 1 new moon, 0 half, -1 full. s = side of the disc that is lit: +1 right, -1 left
    // (right while waxing in the northern hemisphere, mirrored in the southern one).
    const SYNODIC = 29.530588853, NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);
    const MOON_PREVIEW = { new: 0, wxc: 3.69, fq: 7.38, wxg: 11.07, full: 14.77, wng: 18.46, lq: 22.15, wnc: 25.84 };   // days since new moon
    function moonPhase(lat, preview) {
        const age = MOON_PREVIEW[preview] !== undefined ? MOON_PREVIEW[preview] : (((Date.now() - NEW_MOON) / 86400000) % SYNODIC + SYNODIC) % SYNODIC;
        const f = age / SYNODIC, south = lat < 0 ? -1 : 1;   // f = position in the cycle, 0 new .. 0.5 full .. 1 new
        return { f, south, c: Math.cos(2 * Math.PI * f), s: (f < 0.5 ? 1 : -1) * south };
    }

    // Outline of the lit part of a unit-radius moon disc: lit limb top to bottom, then the terminator back up.
    function moonShape(c, s, n) {
        n = n || 24;
        const pts = [];
        for (let i = 0; i <= n; i++) { const t = -Math.PI / 2 + Math.PI * i / n; pts.push([s * Math.cos(t), Math.sin(t)]); }
        for (let i = n; i >= 0; i--) { const t = -Math.PI / 2 + Math.PI * i / n; pts.push([s * c * Math.cos(t), Math.sin(t)]); }
        return pts;
    }

    // Everything the UI and scene need, computed for "now" (so it stays right between refreshes)
    function derive(data, preview, previewTime, previewMoon) {
        const r = data.raw, c = r.current, off = (r.utc_offset_seconds || 0) * 1000;
        const nowLoc = Date.now() + off;
        const today = new Date(nowLoc).toISOString().slice(0, 10);
        let di = r.daily.time.indexOf(today);
        if (di < 0) di = 0;
        const rise = parseLocal(r.daily.sunrise[di]), set = parseLocal(r.daily.sunset[di]);
        const DAY = 86400000;

        let isDay = nowLoc >= rise && nowLoc < set;
        let arc;
        if (isDay) arc = (nowLoc - rise) / (set - rise);
        else if (nowLoc >= set) arc = (nowLoc - set) / (rise + DAY - set);
        else arc = (nowLoc - (set - DAY)) / (rise - (set - DAY));
        let twilight = Math.max(0, 1 - Math.abs(nowLoc - rise) / 2700000, 1 - Math.abs(nowLoc - set) / 2700000);

        if (previewTime === 'day') { isDay = true; twilight = 0; arc = 0.5; }
        else if (previewTime === 'night') { isDay = false; twilight = 0; arc = 0.5; }
        else if (previewTime === 'twilight') { isDay = true; twilight = 1; arc = 0.04; }

        // hourly index: current hour
        let hi = 0;
        const hourStart = Math.floor(nowLoc / 3600000) * 3600000;
        const ht = r.hourly.time;
        for (let i = 0; i < ht.length; i++) { if (parseLocal(ht[i]) >= hourStart) { hi = i; break; } }

        let code = c.weather_code, cloud = c.cloud_cover, precip = c.precipitation || 0;
        const base = {
            code, cloud, precip, wind: c.wind_speed_10m, windDir: c.wind_direction_10m,
            vis: r.hourly.visibility ? r.hourly.visibility[hi] : null
        };
        if (preview && PREVIEW[preview] !== undefined) {
            code = PREVIEW[preview]; cloud = null; precip = 0; base.vis = null;
        }
        const ci = info(code);

        // Scene parameters
        let cl = cloud == null ? ci.cloud : Math.max(ci.cloud * 0.6, Math.min(1, cloud / 100));
        if (ci.cloud >= 0.85) cl = Math.max(cl, ci.cloud * 0.9);
        let rain = ci.rain || 0, snow = ci.snow || 0;
        const mm = precip * (data.opts.imperial ? 25.4 : 1);
        if (rain > 0 && mm > 0 && !preview) rain = Math.min(1, (rain + Math.min(1, mm / 6)) / 2 + 0.05);
        let fog = ci.fog || 0;
        if (!preview && !fog && base.vis != null) {
            const vkm = base.vis / 1000;
            fog = vkm < 1 ? 0.8 : vkm < 3 ? 0.45 : vkm < 8 ? 0.15 : 0;
        }
        const wind = preview && base.wind == null ? 10 : (data.opts.windUnit === 'ms' ? base.wind * 3.6 : data.opts.windUnit === 'mph' ? base.wind * 1.609 : data.opts.windUnit === 'kn' ? base.wind * 1.852 : base.wind);
        const dirRad = (base.windDir || 270) * Math.PI / 180;

        const lat = r.latitude != null ? r.latitude : data.place.lat;
        const moon = moonPhase(lat, previewMoon);

        return {
            code, kind: ci.k, text: ci.t, isDay, hi, di, moon,
            scene: {
                moonF: moon.f, moonSouth: moon.south,
                cloud: cl, rain, snow, fog, thunder: ci.thunder || 0,
                wind: Math.min(90, wind || 0), windX: -Math.sin(dirRad) >= 0 ? 1 : -1,
                night: isDay ? 0 : 1, twilight, arc: Math.max(0, Math.min(1, arc))
            }
        };
    }

    return { geocode, fetchWeather, loadCache, saveCache, derive, info, parseLocal, moonShape };
})();
