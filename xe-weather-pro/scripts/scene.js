'use strict';

// Animated weather scene drawn on a 2D canvas: sky, stars, sun/moon, clouds, fog, rain, snow, lightning.
// All visual strength follows the live values (cloud cover, precipitation, wind, fog, time of day).
const Scene = (() => {
    const cv = document.getElementById('scene');
    const ctx = cv.getContext('2d');
    const cc = document.createElement('canvas');          // cloud layer, tinted before it is drawn
    const cctx = cc.getContext('2d');
    const cloudCopy = document.createElement('canvas');
    const cloudCopyCtx = cloudCopy.getContext('2d');

    const QUALITY = {
        off:    { fps: 0,  maxW: 960,  count: 0 },
        low:    { fps: 20, maxW: 640,  count: 0.5 },
        normal: { fps: 30, maxW: 960,  count: 1 },
        high:   { fps: 60, maxW: 1600, count: 1.5 }
    };

    let W = 640, H = 360, K = 1, cssW = 640, cssH = 360;
    let quality = 'normal', intensity = 1, speed = 0.6;
    let target = { cloud: 0.2, rain: 0, snow: 0, fog: 0, thunder: 0, wind: 8, windX: 1, moonF: 0.5, moonSouth: 1, night: 0, twilight: 0, arc: 0.5 };
    let cur = Object.assign({}, target);
    let first = true, running = false, raf = 0, last = 0, time = 0;

    const rnd = (a, b) => a + Math.random() * (b - a);
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    const lerp = (a, b, t) => a + (b - a) * t;
    const mix = (c1, c2, t) => [lerp(c1[0], c2[0], t), lerp(c1[1], c2[1], t), lerp(c1[2], c2[2], t)];
    const rgb = (c, a) => 'rgba(' + (c[0] | 0) + ',' + (c[1] | 0) + ',' + (c[2] | 0) + ',' + (a == null ? 1 : a) + ')';
    const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

    // ---------- sprites ----------
    let cloudSprites = [], fogSprite = null, clouds = [], stars = [], rain = [], snow = [], splashes = [], drops = [];

    function makeCloudSprite(seed) {
        const w = 460, h = 220, c = document.createElement('canvas');
        c.width = w; c.height = h;
        const g = c.getContext('2d');
        const n = 16 + (seed % 4) * 2;
        for (let i = 0; i < n; i++) {
            const t = i / (n - 1);
            const x = w * (0.16 + 0.68 * t) + rnd(-14, 14);
            const hump = Math.sin(Math.PI * t);
            const r = rnd(34, 58) * (0.7 + 0.5 * hump);
            const y = h * 0.66 - hump * h * 0.2 + rnd(-10, 10) - r * 0.15;
            const gr = g.createRadialGradient(x, y - r * 0.2, r * 0.1, x, y, r);
            gr.addColorStop(0, 'rgba(255,255,255,0.95)');
            gr.addColorStop(0.55, 'rgba(236,241,248,0.65)');
            gr.addColorStop(1, 'rgba(225,232,242,0)');
            g.fillStyle = gr;
            g.beginPath(); g.arc(x, y, r, 0, 7); g.fill();
        }
        // flat, darker underside
        g.globalCompositeOperation = 'source-atop';
        const sh = g.createLinearGradient(0, h * 0.35, 0, h * 0.85);
        sh.addColorStop(0, 'rgba(120,135,160,0)');
        sh.addColorStop(1, 'rgba(95,108,135,0.55)');
        g.fillStyle = sh; g.fillRect(0, 0, w, h);
        return c;
    }

    function makeFogSprite() {
        const w = 1400, h = 320, c = document.createElement('canvas');
        c.width = w; c.height = h;
        const g = c.getContext('2d');
        for (let i = 0; i < 34; i++) {
            const x = rnd(0, w), y = rnd(h * 0.2, h * 0.8), rx = rnd(120, 300), ry = rnd(34, 90);
            g.save();
            g.translate(x, y); g.scale(1, ry / rx);
            const gr = g.createRadialGradient(0, 0, 0, 0, 0, rx);
            gr.addColorStop(0, 'rgba(255,255,255,0.55)');
            gr.addColorStop(1, 'rgba(255,255,255,0)');
            g.fillStyle = gr;
            g.beginPath(); g.arc(0, 0, rx, 0, 7); g.fill();
            g.restore();
            // wrap so the sprite tiles horizontally
            if (x < 300) { g.save(); g.translate(x + w, y); g.scale(1, ry / rx); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rx, 0, 7); g.fill(); g.restore(); }
            if (x > w - 300) { g.save(); g.translate(x - w, y); g.scale(1, ry / rx); g.fillStyle = gr; g.beginPath(); g.arc(0, 0, rx, 0, 7); g.fill(); g.restore(); }
        }
        return c;
    }

    function buildAll() {
        const q = QUALITY[quality], af = (W * H) / (960 * 360) * q.count * intensity;
        if (!cloudSprites.length) { for (let i = 0; i < 6; i++) cloudSprites.push(makeCloudSprite(i)); fogSprite = makeFogSprite(); }
        cc.width = W; cc.height = H;
        cloudCopy.width = W; cloudCopy.height = H;

        const N = 14;
        const order = Array.from({ length: N }, (_, i) => i).sort(() => Math.random() - 0.5);
        clouds = order.map((o, i) => {
            const layer = Math.random();
            return {
                t: o / N, layer, spr: i % cloudSprites.length,
                x: rnd(-0.2, 1.1) * W, y: lerp(-0.05, 0.42, 1 - layer) * H + rnd(-0.05, 0.1) * H,
                w: W * lerp(0.34, 0.8, layer), a: lerp(0.55, 0.95, layer)
            };
        });
        stars = Array.from({ length: Math.round(140 * (W * H) / (960 * 360)) }, () => ({ x: Math.random() * W, y: Math.random() * H * 0.75, r: rnd(0.4, 1.5), p: rnd(0, 6.3), s: rnd(0.6, 2.2) }));
        rain = Array.from({ length: Math.round(480 * af) }, () => ({ x: Math.random() * W * 1.4 - W * 0.2, y: Math.random() * H, z: Math.random(), l: rnd(0.8, 1.2) }));
        snow = Array.from({ length: Math.round(640 * af) }, () => ({ x: Math.random() * W * 1.4 - W * 0.2, y: Math.random() * H, z: Math.random(), ph: rnd(0, 6.3) }));
        splashes = [];
        drops = Array.from({ length: Math.round(26 * Math.min(1.5, af)) }, () => newDrop(true));
    }

    function newDrop(init) {
        return { x: Math.random() * W, y: init ? Math.random() * H : rnd(-10, H * 0.3), r: rnd(1.6, 4.2) * K, v: 0, ty: 0, wait: rnd(0.5, 6), trail: [] };
    }

    // ---------- sizing / settings ----------
    let built = false;
    function resize(w, h, force) {
        w = Math.max(40, w); h = Math.max(40, h);
        if (built && !force && w === cssW && h === cssH) return;     // unchanged: keep the running scene (no reset, no flash)
        built = true;
        cssW = w; cssH = h;
        const q = QUALITY[quality];
        const s = Math.min(1, q.maxW / cssW);
        W = Math.round(cssW * s); H = Math.round(cssH * s);
        K = H / 360;
        cv.width = W; cv.height = H;
        buildAll();
        if (!running) draw();
    }

    function setQuality(q, inten) {
        const nq = QUALITY[q] ? q : 'normal';
        const ni = clamp((inten || 100) / 100, 0.3, 1.8);
        const rebuild = nq !== quality || Math.abs(ni - intensity) > 0.01;
        const changedQ = nq !== quality;
        quality = nq; intensity = ni;
        if (rebuild) resize(cssW, cssH, true);
        if (changedQ || !raf && !running) restart();
    }

    function setSpeed(v) { speed = clamp((Number(v) || 60) / 100, 0.1, 4); }

    function setState(s, instant) {
        target = Object.assign({}, target, s);
        if (instant || first) { cur = Object.assign({}, target); first = false; }
        if (!running) draw();
    }

    // ---------- lightning ----------
    const lt = { next: 3, flash: 0, bolt: null, life: 0, again: 0 };
    function makeBolt() {
        let x = rnd(0.25, 0.9) * W, y = 0;
        const pts = [[x, y]], branches = [], end = rnd(0.55, 0.95) * H;
        while (y < end) {
            y += rnd(0.04, 0.1) * H; x += rnd(-0.05, 0.05) * W; pts.push([x, y]);
            if (Math.random() < 0.28) {
                let bx = x, by = y; const b = [[bx, by]], dir = Math.random() < 0.5 ? -1 : 1;
                for (let i = 0; i < 4; i++) { by += rnd(0.03, 0.07) * H; bx += dir * rnd(0.01, 0.05) * W; b.push([bx, by]); }
                branches.push(b);
            }
        }
        return { pts, branches };
    }
    function strike() { lt.bolt = makeBolt(); lt.life = 0.28; lt.flash = 1; lt.again = Math.random() < 0.5 ? 0.14 : 0; }

    // ---------- drawing ----------
    const SKY = {
        dayTop: [34, 104, 196], dayBot: [138, 198, 240],
        nightTop: [5, 9, 28], nightBot: [22, 36, 74],
        twiTop: [62, 74, 140], twiBot: [246, 150, 92],
        ovTop: [112, 122, 138], ovBot: [168, 176, 188],
        ovNightTop: [20, 24, 36], ovNightBot: [38, 44, 58],
        stTop: [44, 50, 64], stBot: [78, 86, 100],
        snTop: [118, 132, 152], snBot: [186, 198, 212]
    };

    function drawSky() {
        const c = cur;
        let top = mix(SKY.dayTop, SKY.nightTop, c.night), bot = mix(SKY.dayBot, SKY.nightBot, c.night);
        const tw = c.twilight * (1 - c.cloud * 0.5);
        top = mix(top, SKY.twiTop, tw); bot = mix(bot, SKY.twiBot, tw);
        const ov = smooth(0.25, 0.95, c.cloud) * 0.9;
        top = mix(top, mix(SKY.ovTop, SKY.ovNightTop, c.night), ov); bot = mix(bot, mix(SKY.ovBot, SKY.ovNightBot, c.night), ov);
        const sn = Math.min(1, c.snow * 0.8) * (1 - c.night * 0.7);
        top = mix(top, SKY.snTop, sn * 0.6); bot = mix(bot, SKY.snBot, sn * 0.6);
        const st = Math.max(c.rain * 0.35, c.thunder * 0.55);
        top = mix(top, SKY.stTop, st); bot = mix(bot, SKY.stBot, st);
        const g = ctx.createLinearGradient(0, 0, 0, H);
        g.addColorStop(0, rgb(top)); g.addColorStop(1, rgb(bot));
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    }

    function drawStars() {
        const a = cur.night * (1 - cur.cloud * 0.95) * (1 - cur.fog * 0.8) * (1 - cur.twilight);
        if (a < 0.02) return;
        ctx.fillStyle = '#fff';
        for (const s of stars) {
            const tw = 0.55 + 0.45 * Math.sin(time * s.s + s.p);
            ctx.globalAlpha = a * tw;
            ctx.fillRect(s.x, s.y, s.r * K + 0.3, s.r * K + 0.3);
        }
        ctx.globalAlpha = 1;
    }

    function drawCelestial() {
        const c = cur, arc = c.arc;
        const sx = W * lerp(0.5, 0.92, arc), sy = H * (0.6 - 0.38 * Math.sin(Math.PI * arc));
        const vis = (1 - Math.pow(c.cloud, 1.6) * 0.92) * (1 - c.rain * 0.6) * (1 - c.fog * 0.6) * (1 - c.snow * 0.5);
        const R = H * 0.085;
        // sun
        const sunA = (1 - c.night) * vis;
        if (sunA > 0.02) {
            const warm = c.twilight;
            const col = mix([255, 244, 200], [255, 160, 90], warm);
            let g = ctx.createRadialGradient(sx, sy, 0, sx, sy, H * 0.9);
            g.addColorStop(0, rgb(col, 0.55 * sunA)); g.addColorStop(0.18, rgb(col, 0.18 * sunA)); g.addColorStop(1, rgb(col, 0));
            ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
            ctx.save(); ctx.translate(sx, sy); ctx.rotate(time * 0.04);
            g = ctx.createLinearGradient(0, 0, H * 0.8, 0);
            g.addColorStop(0, rgb(col, 0.1 * sunA)); g.addColorStop(1, rgb(col, 0));
            ctx.fillStyle = g;
            for (let i = 0; i < 12; i++) {
                ctx.rotate(Math.PI / 6);
                ctx.beginPath(); ctx.moveTo(0, -R * 0.35); ctx.lineTo(H * 0.8, -H * 0.045); ctx.lineTo(H * 0.8, H * 0.045); ctx.lineTo(0, R * 0.35); ctx.fill();
            }
            ctx.restore();
            g = ctx.createRadialGradient(sx, sy, 0, sx, sy, R);
            g.addColorStop(0, 'rgba(255,255,245,' + sunA + ')'); g.addColorStop(0.85, rgb(col, sunA)); g.addColorStop(1, rgb(col, 0));
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, R * 1.05, 0, 7); ctx.fill();
        }
        // moon
        const moonA = c.night * vis;
        if (moonA > 0.02) {
            const r = R * 0.8;
            let g = ctx.createRadialGradient(sx, sy, r * 0.6, sx, sy, H * 0.5);
            const mc = Math.cos(2 * Math.PI * c.moonF), ms = (c.moonF < 0.5 ? 1 : -1) * c.moonSouth;
            const lit = (1 - mc) / 2;                            // illuminated fraction 0..1
            g.addColorStop(0, 'rgba(190,210,255,' + 0.28 * moonA * (0.3 + 0.7 * lit) + ')'); g.addColorStop(1, 'rgba(190,210,255,0)');
            ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
            // unlit side, faint
            ctx.fillStyle = 'rgba(44,54,80,' + 0.6 * moonA + ')'; ctx.beginPath(); ctx.arc(sx, sy, r, 0, 7); ctx.fill();
            // lit part: the usual disc and craters, clipped to the phase shape
            ctx.save();
            ctx.beginPath();
            Weather.moonShape(mc, ms, 32).forEach((p, i) => { if (i) ctx.lineTo(sx + p[0] * r, sy + p[1] * r); else ctx.moveTo(sx + p[0] * r, sy + p[1] * r); });
            ctx.closePath(); ctx.clip();
            g = ctx.createRadialGradient(sx - r * 0.3, sy - r * 0.3, r * 0.1, sx, sy, r);
            g.addColorStop(0, 'rgba(252,250,236,' + moonA + ')'); g.addColorStop(1, 'rgba(206,212,224,' + moonA + ')');
            ctx.fillStyle = g; ctx.beginPath(); ctx.arc(sx, sy, r, 0, 7); ctx.fill();
            ctx.fillStyle = 'rgba(150,160,180,' + 0.22 * moonA + ')';
            [[-0.3, 0.1, 0.22], [0.25, -0.25, 0.16], [0.15, 0.35, 0.13], [-0.1, -0.4, 0.1]].forEach(m => {
                ctx.beginPath(); ctx.arc(sx + m[0] * r, sy + m[1] * r, m[2] * r, 0, 7); ctx.fill();
            });
            ctx.restore();
        }
    }

    function drawClouds(dt) {
        const c = cur;
        if (c.cloud < 0.03) return;
        // overcast ceiling
        const ceil = smooth(0.55, 1, c.cloud);
        if (ceil > 0.01) {
            const dark = c.night ? [30, 36, 52] : mix([150, 158, 170], [64, 70, 86], Math.max(c.rain * 0.6, c.thunder));
            const g = ctx.createLinearGradient(0, 0, 0, H * 0.75);
            g.addColorStop(0, rgb(dark, ceil * 0.8)); g.addColorStop(1, rgb(dark, 0));
            ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        }
        cctx.clearRect(0, 0, W, H);
        const sign = c.windX >= 0 ? 1 : -1;
        for (const cl of clouds) {
            cl.x += sign * (5 + c.wind * 0.9) * (0.35 + cl.layer) * K * dt;
            const h = cl.w * 220 / 460;
            if (sign > 0 && cl.x > W + cl.w * 0.2) cl.x = -cl.w * 1.1;
            if (sign < 0 && cl.x < -cl.w * 1.1) cl.x = W + cl.w * 0.2;
            const vis = smooth(cl.t - 0.08, cl.t + 0.12, c.cloud * 1.08);
            if (vis < 0.01) continue;
            cctx.globalAlpha = vis * cl.a;
            cctx.drawImage(cloudSprites[cl.spr], cl.x, cl.y, cl.w, h);
        }
        cctx.globalAlpha = 1;
        // tint (overcast grey, storm slate, night blue, warm twilight)
        let col = [255, 255, 255], a = 0;
        const add = (cc2, al) => { if (al <= 0) return; const na = a + al * (1 - a); col = mix(col, cc2, al / (a + al)); a = na; };
        add([142, 150, 164], 0.55 * Math.pow(c.cloud, 1.3));
        add([52, 58, 74], 0.8 * Math.max(c.rain * 0.8, c.thunder));
        add([24, 32, 60], 0.78 * c.night);
        add([255, 168, 110], 0.3 * c.twilight);
        cctx.globalCompositeOperation = 'source-atop';
        cctx.fillStyle = rgb(col, a); cctx.fillRect(0, 0, W, H);
        cctx.globalCompositeOperation = 'source-over';
        if (c.night > 0.01) {
            cloudCopyCtx.clearRect(0, 0, W, H);
            cloudCopyCtx.drawImage(cc, 0, 0);
            cctx.globalAlpha = c.night * 0.85;
            cctx.drawImage(cloudCopy, 0, 0);
            cctx.globalAlpha = 1;

            const sx = W * lerp(0.5, 0.92, c.arc);
            const sy = H * (0.6 - 0.38 * Math.sin(Math.PI * c.arc));
            const rim = cctx.createRadialGradient(sx, sy, 0, sx, sy, H * 0.22);
            rim.addColorStop(0, 'rgba(190,210,250,0)');
            rim.addColorStop(0.28, 'rgba(190,210,250,' + 0.06 * c.night + ')');
            rim.addColorStop(0.48, 'rgba(220,230,255,' + 0.16 * c.night + ')');
            rim.addColorStop(0.7, 'rgba(190,210,250,' + 0.04 * c.night + ')');
            rim.addColorStop(1, 'rgba(190,210,250,0)');
            cctx.globalCompositeOperation = 'source-atop';
            cctx.fillStyle = rim;
            cctx.fillRect(0, 0, W, H);
            cctx.globalCompositeOperation = 'source-over';
        }
        ctx.drawImage(cc, 0, 0);
    }

    function drawFog(dt) {
        const f = cur.fog;
        if (f < 0.02) return;
        const col = mix([226, 232, 240], [64, 72, 92], cur.night);
        ctx.fillStyle = rgb(col, f * 0.3); ctx.fillRect(0, 0, W, H);
        // tint the white sprite by drawing it, then overlaying the colour only where it was drawn
        cctx.clearRect(0, 0, W, H);
        [[0.5, 0.35, 0.0, 1.0], [0.8, 0.7, 0.25, 0.8]].forEach((l, i) => {
            const sw = H * 1.9 * (1400 / 320) * 0.45 * 1.0;
            const sp = (time * (4 + cur.wind * 0.5) * K * l[1] * cur.windX) % sw;
            const y = H * (0.3 + l[2]) - sw * 320 / 1400 * 0.2;
            cctx.globalAlpha = Math.min(1, f * l[3] * 0.9);
            for (let x = ((sp % sw) + sw) % sw - sw; x < W; x += sw) cctx.drawImage(fogSprite, x, y, sw, sw * 320 / 1400);
        });
        cctx.globalAlpha = 1;
        cctx.globalCompositeOperation = 'source-atop';
        cctx.fillStyle = rgb(col, 0.95); cctx.fillRect(0, 0, W, H);
        cctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(cc, 0, 0);
        // low ground haze
        const g = ctx.createLinearGradient(0, H * 0.45, 0, H);
        g.addColorStop(0, rgb(col, 0)); g.addColorStop(1, rgb(col, f * 0.55));
        ctx.fillStyle = g; ctx.fillRect(0, H * 0.45, W, H * 0.55);
    }

    function drawRain(dt) {
        const c = cur, r = c.rain;
        if (r < 0.02) return;
        const n = Math.min(rain.length, Math.floor(rain.length * Math.pow(r, 1.5)));
        const wx = c.windX * (0.1 + c.wind * 0.009);                // horizontal / vertical ratio
        const night = c.night;
        const buckets = [[], [], []];
        for (let i = 0; i < n; i++) {
            const d = rain[i];
            const sp = (440 + 360 * d.z) * K * (0.85 + r * 0.2);
            d.y += sp * dt; d.x += sp * wx * dt;
            const ly = H * (0.72 + 0.28 * d.z);
            if (d.y > ly) {
                if (splashes.length < 90 * (W / 960) && Math.random() < 0.3) splashes.push({ x: d.x, y: ly, age: 0, z: d.z });
                d.y = -rnd(0, 0.15) * H; d.x = Math.random() * W * 1.4 - W * 0.2;
            }
            if (d.x > W * 1.2) d.x -= W * 1.4; else if (d.x < -W * 0.2) d.x += W * 1.4;
            buckets[d.z < 0.33 ? 0 : d.z < 0.66 ? 1 : 2].push(d);
        }
        const col = night ? [170, 190, 230] : [200, 220, 245];
        const defs = [[0.14, 0.7, 0.02], [0.22, 0.95, 0.026], [0.32, 1.25, 0.034]];
        for (let b = 0; b < 3; b++) {
            ctx.strokeStyle = rgb(col, defs[b][0] * (0.5 + r * 0.5));
            ctx.lineWidth = defs[b][1] * K * (0.75 + r * 0.3);
            ctx.lineCap = 'round';
            ctx.beginPath();
            for (const d of buckets[b]) {
                const sp = (440 + 360 * d.z) * K, len = sp * defs[b][2] * d.l * (0.7 + r * 0.4);
                ctx.moveTo(d.x, d.y); ctx.lineTo(d.x - len * wx, d.y - len);
            }
            ctx.stroke();
        }
        // splashes
        ctx.lineWidth = 1 * K;
        for (let i = splashes.length - 1; i >= 0; i--) {
            const s = splashes[i]; s.age += dt;
            const life = 0.32;
            if (s.age > life) { splashes.splice(i, 1); continue; }
            const p = s.age / life, rx = (3 + 9 * p) * K * (0.6 + s.z * 0.6);
            ctx.strokeStyle = rgb(col, (1 - p) * 0.22 * (0.5 + s.z));
            ctx.beginPath(); ctx.ellipse(s.x, s.y, rx, rx * 0.32, 0, 0, 7); ctx.stroke();
        }
    }

    function drawSnow(dt) {
        const c = cur, s = c.snow;
        if (s < 0.02) return;
        const n = Math.min(snow.length, Math.floor(snow.length * Math.pow(s, 1.05)));
        const wx = c.windX * (6 + c.wind * 2.2);
        ctx.fillStyle = '#fff';
        for (let i = 0; i < n; i++) {
            const f = snow[i];
            f.y += (22 + 46 * f.z) * K * dt * (0.8 + s * 0.5);
            f.x += (wx * (0.3 + f.z) + Math.sin(time * 0.9 + f.ph) * 14 * (0.4 + f.z)) * K * dt;
            if (f.y > H + 6) { f.y = -6; f.x = Math.random() * W * 1.4 - W * 0.2; }
            if (f.x > W * 1.2) f.x -= W * 1.4; else if (f.x < -W * 0.2) f.x += W * 1.4;
            ctx.globalAlpha = 0.35 + 0.6 * f.z;
            ctx.beginPath(); ctx.arc(f.x, f.y, (1 + 2.6 * f.z) * Math.max(0.9, Math.sqrt(K)), 0, 7); ctx.fill();
        }
        ctx.globalAlpha = 1;
    }

    function drawGlass(dt) {
        const r = cur.rain;
        if (r < 0.3) return;
        const n = Math.min(drops.length, Math.floor(drops.length * Math.min(1, (r - 0.2) * 1.1)));
        for (let i = 0; i < n; i++) {
            const d = drops[i];
            d.wait -= dt;
            if (d.wait <= 0 && d.v === 0) { d.v = rnd(14, 60) * K; d.ty = d.y + rnd(0.06, 0.25) * H; d.trail = [[d.x, d.y]]; }
            if (d.v > 0) {
                d.y += d.v * dt; d.x += Math.sin(d.y * 0.05) * 0.15 * K;
                if (d.y >= d.ty) { d.v = 0; d.wait = rnd(1, 8); }
            }
            if (d.y > H + 10) { drops[i] = newDrop(false); continue; }
            if (d.trail.length) {
                ctx.strokeStyle = 'rgba(210,225,245,0.10)'; ctx.lineWidth = d.r * 0.55;
                ctx.beginPath(); ctx.moveTo(d.trail[0][0], d.trail[0][1]); ctx.lineTo(d.x, d.y); ctx.stroke();
            }
            const g = ctx.createRadialGradient(d.x - d.r * 0.3, d.y - d.r * 0.3, 0, d.x, d.y, d.r);
            g.addColorStop(0, 'rgba(255,255,255,0.55)'); g.addColorStop(0.6, 'rgba(190,210,235,0.16)'); g.addColorStop(1, 'rgba(190,210,235,0.04)');
            ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(d.x, d.y, d.r, d.r * 1.25, 0, 0, 7); ctx.fill();
        }
    }

    function drawLightning(dt) {
        if (cur.thunder > 0.3) {
            lt.next -= dt;
            if (lt.next <= 0) { strike(); lt.next = rnd(2.5, 8); }
        }
        if (lt.again > 0) { lt.again -= dt; if (lt.again <= 0) { lt.flash = Math.max(lt.flash, 0.8); lt.life = Math.max(lt.life, 0.15); } }
        if (lt.life > 0 && lt.bolt) {
            lt.life -= dt;
            const a = clamp(lt.life / 0.28, 0, 1);
            const path = pts => { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.stroke(); };
            ctx.save();
            ctx.lineJoin = 'round'; ctx.shadowColor = 'rgba(170,190,255,0.9)'; ctx.shadowBlur = 22 * K;
            ctx.strokeStyle = 'rgba(190,205,255,' + 0.55 * a + ')'; ctx.lineWidth = 5 * K; path(lt.bolt.pts);
            ctx.shadowBlur = 0; ctx.strokeStyle = 'rgba(255,255,255,' + a + ')'; ctx.lineWidth = 2 * K; path(lt.bolt.pts);
            ctx.lineWidth = 1 * K; lt.bolt.branches.forEach(path);
            ctx.restore();
        }
        if (lt.flash > 0.01) {
            ctx.fillStyle = 'rgba(205,218,255,' + (lt.flash * 0.32) + ')'; ctx.fillRect(0, 0, W, H);
            lt.flash *= Math.exp(-dt * 7);
        }
    }

    function draw(dt) {
        dt = dt || 0;
        drawSky(); drawStars(); drawCelestial();
        drawClouds(dt);
        drawFog(dt);
        drawRain(dt); drawSnow(dt);
        drawGlass(dt);
        drawLightning(dt);
    }

    function step(dt) {
        time += dt;
        const k = 1 - Math.exp(-dt * 0.9);
        const mf = cur.moonF;
        for (const key in cur) cur[key] += (target[key] - cur[key]) * k;
        // moon phase eases the short way round the cycle, so it passes through full / new instead of mirroring
        const dm = ((target.moonF - mf + 1.5) % 1 + 1) % 1 - 0.5;
        cur.moonF = ((mf + dm * k) % 1 + 1) % 1;
        cur.moonSouth = target.moonSouth;
        cur.windX = target.windX; cur.wind = lerp(cur.wind, target.wind, k);
    }

    function loop(ts) {
        raf = requestAnimationFrame(loop);
        const fps = QUALITY[quality].fps, el = ts - last;
        if (el < 1000 / fps - 3) return;
        last = ts;
        const dt = Math.min(el / 1000, 0.1) * speed;
        step(dt); draw(dt);
    }

    function restart() {
        cancelAnimationFrame(raf); running = false;
        if (QUALITY[quality].fps > 0) { running = true; last = performance.now(); raf = requestAnimationFrame(loop); }
        else draw(0);
    }

    function start() { restart(); }

    return { resize, setQuality, setSpeed, setState, start };
})();
