const E = window.CalcEngine;

const RATES_URL = 'https://open.er-api.com/v6/latest/USD';
const RATES_MAX_AGE = 6 * 60 * 60 * 1000;
const DEFAULT_FAV_CUR = ['EUR', 'USD', 'GBP', 'DKK', 'SEK', 'NOK'];
const ALL_TABS = ['calculator', 'currency', 'units', 'timer', 'clock', 'energy'];
const OPS = { '+': '+', '-': '−', '*': '×', '/': '÷' };
const STAR_SVG = '<svg viewBox="0 0 24 24"><path d="M12 3.2l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 17l-5.4 2.9 1.1-6.1L3.2 9.6l6.1-.8z"/></svg>';

/* ---------------- Helpers ---------------- */

const $ = id => document.getElementById(id);

function load(key, fallback) {
    try {
        const raw = localStorage.getItem('xecalc:' + key);
        return raw ? JSON.parse(raw) : fallback;
    } catch (e) { return fallback; }
}
function save(key, value) {
    try { localStorage.setItem('xecalc:' + key, JSON.stringify(value)); } catch (e) { /* ignore */ }
}

// iCUE exposes each property as a global variable of the same name.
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

// Shrinks the font so the text fits its box in one line.
function fit(el) {
    el.style.fontSize = '';
    const cw = el.clientWidth, sw = el.scrollWidth;
    if (cw > 0 && sw > cw) {
        const base = parseFloat(getComputedStyle(el).fontSize);
        el.style.fontSize = Math.max(10, base * cw / sw * 0.97) + 'px';
    }
}

// Sizes the calculator result to the room in its panel (up to 16 units), then shrinks it to fit the width.
function fitResult() {
    const el = UI.calcResult;
    el.style.fontSize = '';
    const box = el.parentElement;
    const cs = getComputedStyle(box);
    const u = Math.min(window.innerWidth, window.innerHeight) / 100;
    let room = box.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - UI.calcExpr.offsetHeight;
    const hb = $('hist-toggle');
    if (hb && hb.offsetParent) room -= u * 6; // keep clear of the History button
    if (room > 0) {
        const base = parseFloat(getComputedStyle(el).fontSize);
        const size = Math.min(u * 16, Math.max(base, room / 1.15));
        el.style.fontSize = size + 'px';
    }
    const cw = el.clientWidth, sw = el.scrollWidth;
    if (cw > 0 && sw > cw) {
        el.style.fontSize = Math.max(10, parseFloat(getComputedStyle(el).fontSize) * cw / sw * 0.97) + 'px';
    }
}

let colorCtx = null;
function parseColor(c) {
    try {
        if (!colorCtx) { colorCtx = document.createElement('canvas').getContext('2d'); }
        colorCtx.fillStyle = '#000000';
        colorCtx.fillStyle = c;
        colorCtx.clearRect(0, 0, 1, 1);
        colorCtx.fillRect(0, 0, 1, 1);
        const d = colorCtx.getImageData(0, 0, 1, 1).data;
        return [d[0], d[1], d[2]];
    } catch (e) { return [0, 0, 0]; }
}

/* ---------------- State ---------------- */

const S = {
    tab: 'calculator',
    cur: Object.assign({ from: 'EUR', to: 'USD' }, load('cur', {}), { active: 'from', entry: '100', fresh: true }),
    unit: Object.assign({ cat: 'length', pairs: {} }, load('unit', {}), { active: 'from', entry: '1', fresh: true }),
    favCur: load('favCur', DEFAULT_FAV_CUR),
    favUnit: load('favUnit', {}),
    rates: null,
    ratesTime: 0,
    ratesStale: false,
    ratesState: 'loading', // loading | ok | error
    keyboard: true,
    enabled: { calculator: true, currency: true, units: true, timer: true, clock: true, energy: true },
    autoHome: 30,
    histOpen: load('histOpen', false)
};

// Units keep their from/to pair per category; S.unit.from/to hold the pair of the current category.
(function initUnits() {
    if (!E.UNIT_MAP[S.unit.cat]) S.unit.cat = 'length';
    const cat = E.UNIT_MAP[S.unit.cat];
    const p = S.unit.pairs[cat.id] || cat.pair;
    S.unit.from = p[0];
    S.unit.to = p[1];
})();

const calc = {
    expr: '', sub: '', fresh: false, err: false, ans: null, lastBig: '0',
    hist: load('hist', [])
};

/* ---------------- Calculator ---------------- */

const UI = {};

function calcPress(k) {
    const c = calc;
    c.err = false;
    let e = c.expr;
    const last = e.slice(-1);
    const startNew = () => { if (c.fresh) { e = ''; c.fresh = false; c.sub = ''; } };
    const endsValue = () => /[0-9.)%]$/.test(e);
    const count = ch => (e.split(ch).length - 1);

    if (/^[0-9]$/.test(k)) {
        startNew();
        if (/[)%]$/.test(e)) e += '×';
        if (/(^|[^0-9.])0$/.test(e)) e = e.slice(0, -1);
        e += k;
    } else if (k === '.') {
        startNew();
        if (/[)%]$/.test(e)) e += '×';
        const m = e.match(/[0-9.]*$/)[0];
        if (m.includes('.')) return;
        e += m === '' ? '0.' : '.';
    } else if (OPS[k]) {
        const o = OPS[k];
        if (c.fresh) { c.fresh = false; c.sub = ''; }
        const lastIsOp = '+−×÷'.includes(last) && last !== '';
        if (e === '') {
            e = o === '−' ? '−' : '0' + o;
        } else if (lastIsOp) {
            if (o === '−' && (last === '×' || last === '÷')) e += o;
            else {
                const stripped = e.replace(/[+−×÷]+$/, '');
                if (stripped === '' || stripped.endsWith('(')) return;
                e = stripped + o;
            }
        } else if (last === '(') {
            if (o === '−') e += o; else return;
        } else e += o;
    } else if (k === '(') {
        startNew();
        if (/[0-9.)%]$/.test(e)) e += '×';
        e += '(';
    } else if (k === ')') {
        if (count('(') - count(')') <= 0 || e === '' || /[+−×÷(]$/.test(e)) return;
        e += ')';
    } else if (k === '%') {
        if (!endsValue()) return;
        if (c.fresh) { c.fresh = false; c.sub = ''; }
        e += '%';
    } else if (k === 'back') {
        if (c.fresh) { c.fresh = false; c.sub = ''; }
        e = e.slice(0, -1);
    } else if (k === 'ac') {
        e = ''; c.fresh = false; c.sub = '';
    } else if (k === 'ans') {
        if (c.ans === null) return;
        startNew();
        if (/[0-9.)%]$/.test(e)) e += '×';
        e += E.plain(c.ans).replace('-', '−');
    } else if (k === 'eq') {
        calcEquals();
        renderCalc();
        return;
    } else return;

    c.expr = e;
    renderCalc();
}

function calcEquals() {
    const c = calc;
    if (!c.expr || c.fresh) return;
    try {
        const r = E.evaluateLoose(c.expr);
        const isPlainNumber = /^[−-]?[0-9.]*$/.test(r.expr);
        if (!isPlainNumber) {
            c.hist.unshift({ e: prettyExpr(r.expr), r: E.plain(r.value) });
            if (c.hist.length > 40) c.hist.length = 40;
            save('hist', c.hist);
            renderHistory();
        }
        c.sub = prettyExpr(r.expr) + ' =';
        c.ans = r.value;
        c.expr = E.plain(r.value).replace('-', '−');
        c.fresh = true;
    } catch (e) {
        c.err = true;
    }
}

function prettyExpr(s) {
    return s.replace(/[0-9]+\.?[0-9]*/g, m => E.fmtEntry(m));
}

function renderCalc() {
    const c = calc;
    const exprSpan = UI.calcExpr.firstChild;
    let big;
    if (c.err) {
        big = 'Error';
    } else if (c.fresh) {
        big = E.fmtNum(c.ans, 10);
    } else if (c.expr === '') {
        big = '0';
    } else if (/^[−-]?[0-9.]*$/.test(c.expr)) {
        big = c.expr === '−' ? '−0' : E.fmtEntry(c.expr);
    } else {
        try { big = E.fmtNum(E.evaluateLoose(c.expr).value, 10); }
        catch (e) { big = c.lastBig; }
    }
    c.lastBig = big;
    exprSpan.textContent = c.fresh ? c.sub : prettyExpr(c.expr);
    UI.calcResult.textContent = big;
    UI.calcResult.classList.toggle('error', c.err);
    fitResult();
}

function renderHistory() {
    const el = UI.history;
    el.textContent = '';
    if (!calc.hist.length) {
        const d = document.createElement('div');
        d.className = 'history-empty';
        d.textContent = 'No calculations yet';
        el.appendChild(d);
        return;
    }
    calc.hist.forEach((h, i) => {
        const item = document.createElement('div');
        item.className = 'h-item';
        item.dataset.i = i;
        const a = document.createElement('button');
        a.className = 'h-expr';
        a.textContent = h.e + ' =';
        const r = document.createElement('button');
        r.className = 'h-res';
        r.textContent = E.fmtNum(parseFloat(h.r), 10);
        item.appendChild(a);
        item.appendChild(r);
        el.appendChild(item);
    });
}

function setHistory(open) {
    S.histOpen = !!open;
    save('histOpen', S.histOpen);
    $('view-calculator').classList.toggle('show-history', S.histOpen);
    renderCalc();
}

/* ---------------- Copy ---------------- */

let toastTimer = 0;
function showToast(msg) {
    UI.toast.textContent = msg;
    UI.toast.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { UI.toast.hidden = true; }, 1400);
}

// Copies a displayed number (without thousands separators).
function copyText(raw) {
    const text = String(raw).split(E.NF.group).join('').trim();
    if (!text || text === '\u2014' || text === 'Error') return;
    const fallback = () => {
        let ok = false;
        try {
            const ta = document.createElement('textarea');
            ta.value = text;
            ta.style.cssText = 'position:fixed;left:-100px;top:0;opacity:0';
            document.body.appendChild(ta);
            ta.select();
            ok = document.execCommand('copy');
            ta.remove();
        } catch (e) { /* ignore */ }
        if (UI.focusSink) UI.focusSink();
        return ok;
    };
    const done = ok => showToast(ok ? 'Copied ' + text : 'Copy failed');
    // The synchronous method is the most reliable inside embedded web views; the async API is the backup.
    if (fallback()) { done(true); return; }
    if (navigator.clipboard && navigator.clipboard.writeText) {
        let settled = false;
        const finish = ok => { if (!settled) { settled = true; done(ok); } };
        setTimeout(() => finish(false), 1500);
        navigator.clipboard.writeText(text).then(() => finish(true), () => finish(false));
    } else {
        done(false);
    }
}

/* ---------------- Converter ---------------- */

function curName(code) {
    try {
        if (!curName.dn) curName.dn = new Intl.DisplayNames(clockLocale(), { type: 'currency' });
        const n = curName.dn.of(code);
        return n && n !== code ? n : '';
    } catch (e) { return ''; }
}

// Called when the language setting changes so the currency names are looked up again.
function resetCurNames() {
    curName.dn = null;
    rebuildCurrencies();
    renderConv();
}

let curItems = [];
let curMap = {};
function rebuildCurrencies() {
    curItems = [];
    curMap = {};
    if (!S.rates) return;
    Object.keys(S.rates).sort().forEach(code => {
        const it = { id: code, badge: code, name: curName(code) };
        curItems.push(it);
        curMap[code] = it;
    });
    if (!curMap[S.cur.from]) S.cur.from = curMap.EUR ? 'EUR' : curItems[0].id;
    if (!curMap[S.cur.to]) S.cur.to = curMap.USD ? 'USD' : curItems[0].id;
    S.favCur = S.favCur.filter(id => curMap[id]);
}

function ctx() {
    if (S.tab === 'currency') {
        return {
            mode: 'cur', st: S.cur, items: curItems, map: curMap, maxFrac: 2,
            favs: () => S.favCur,
            setFavs: a => { S.favCur = a; save('favCur', a); },
            conv: (v, f, t) => E.convertCurrency(S.rates, v, f, t),
            title: 'Currency'
        };
    }
    const cat = E.UNIT_MAP[S.unit.cat];
    return {
        mode: 'unit', st: S.unit, items: cat.items, map: cat.map, maxFrac: 5,
        favs: () => S.favUnit[cat.id] || cat.fav,
        setFavs: a => { S.favUnit[cat.id] = a; save('favUnit', S.favUnit); },
        conv: (v, f, t) => E.convertUnit(cat, v, f, t),
        title: cat.name
    };
}

function persistSelection() {
    save('cur', { from: S.cur.from, to: S.cur.to });
    const cat = E.UNIT_MAP[S.unit.cat];
    S.unit.pairs[cat.id] = [S.unit.from, S.unit.to];
    save('unit', { cat: S.unit.cat, pairs: S.unit.pairs });
}

function other(side) { return side === 'from' ? 'to' : 'from'; }

function setItem(side, id) {
    const c = ctx();
    const st = c.st;
    if (id === st[other(side)]) st[other(side)] = st[side]; // picking the other side's item flips them
    st[side] = id;
    persistSelection();
    renderConv();
    scheduleConvHist();
}

function swapItems() {
    const st = ctx().st;
    const t = st.from; st.from = st.to; st.to = t;
    persistSelection();
    renderConv();
    scheduleConvHist();
}

function toggleFav(id) {
    const c = ctx();
    const favs = c.favs().slice();
    const i = favs.indexOf(id);
    if (i >= 0) favs.splice(i, 1);
    else favs.push(id);
    // keep the list in the same order as the full item list
    const order = {};
    c.items.forEach((it, n) => { order[it.id] = n; });
    favs.sort((a, b) => order[a] - order[b]);
    c.setFavs(favs);
}

function activate(side) {
    const c = ctx();
    const st = c.st;
    if (st.active === side) return;
    // Switch to the other card, starting from the number it currently shows.
    const shown = E.entryFromDisplay(UI.cards[side].amount.textContent);
    st.active = side;
    st.entry = shown === '0' ? '' : shown;
    st.fresh = true;
    renderConv();
}

function numPress(k) {
    const st = ctx().st;
    let e = st.entry;
    if (/^[0-9]$/.test(k)) {
        if (st.fresh) e = '';
        if (e.replace('-', '').replace('.', '').length >= 15) return;
        if (e === '0') e = k;
        else if (e === '-0') e = '-' + k;
        else e += k;
    } else if (k === '.') {
        if (st.fresh) e = '';
        if (e.includes('.')) return;
        e = (e === '' || e === '-') ? e + '0.' : e + '.';
    } else if (k === 'back') {
        e = st.fresh ? '' : e.slice(0, -1);
        if (e === '-') e = '';
    } else if (k === 'clear') {
        e = '';
    } else if (k === 'neg') {
        e = e[0] === '-' ? e.slice(1) : '-' + (e || '0');
    }
    st.fresh = false;
    st.entry = e;
    renderConv();
    scheduleConvHist();
}

function renderCats() {
    UI.catRow.textContent = '';
    if (S.tab === 'currency') {
        // Same row as the unit categories, so both views have identical proportions
        const s = document.createElement('span');
        s.className = 'cat on static';
        s.textContent = 'Exchange rates';
        UI.catRow.appendChild(s);
        return;
    }
    E.UNIT_CATS.forEach(cat => {
        const b = document.createElement('button');
        b.className = 'cat' + (cat.id === S.unit.cat ? ' on' : '');
        b.dataset.cat = cat.id;
        b.textContent = cat.name;
        UI.catRow.appendChild(b);
    });
}

function setCategory(id) {
    if (id === S.unit.cat) return;
    persistSelection();
    S.unit.cat = id;
    const cat = E.UNIT_MAP[id];
    const p = S.unit.pairs[id] || cat.pair;
    S.unit.from = p[0];
    S.unit.to = p[1];
    S.unit.active = 'from';
    S.unit.entry = '1';
    S.unit.fresh = true;
    persistSelection();
    renderCats();
    renderConv();
}

function renderConv() {
    if (S.tab !== 'currency' && S.tab !== 'units') return;
    const c = ctx();
    const st = c.st;
    UI.convert.dataset.mode = c.mode === 'cur' ? 'currency' : 'units';

    // Message overlay while currency rates are not available
    if (c.mode === 'cur' && !S.rates) {
        UI.convMsg.hidden = false;
        UI.convMsg.textContent = S.ratesState === 'error'
            ? 'Exchange rates are unavailable. Check your internet connection and tap the refresh icon.'
            : 'Loading exchange rates...';
        UI.rateLine.textContent = '';
        UI.rateMeta.textContent = '';
        return;
    }
    UI.convMsg.hidden = true;

    const a = st.active, b = other(a);
    const val = E.entryValue(st.entry);
    const out = c.conv(val, st[a], st[b]);
    const texts = {};
    texts[a] = E.fmtEntry(st.entry);
    texts[b] = E.fmtNum(out, c.maxFrac);

    const favs = c.favs();
    ['from', 'to'].forEach(side => {
        const card = UI.cards[side];
        const item = c.map[st[side]] || { badge: '?', name: '' };
        card.root.classList.toggle('active', st.active === side);
        card.badge.textContent = item.badge;
        card.name.textContent = item.name;
        card.star.classList.toggle('on', favs.indexOf(st[side]) >= 0);
        card.amountText.textContent = texts[side];

        card.chips.textContent = '';
        if (!favs.length) {
            const h = document.createElement('span');
            h.className = 'chip-hint';
            h.textContent = 'Tap the star to add favourites';
            card.chips.appendChild(h);
        }
        favs.forEach(id => {
            const it = c.map[id];
            if (!it) return;
            const chip = document.createElement('button');
            chip.className = 'chip' + (id === st[side] ? ' on' : '');
            chip.dataset.side = side;
            chip.dataset.id = id;
            chip.textContent = it.badge;
            card.chips.appendChild(chip);
        });
    });

    const f = c.map[st.from], t = c.map[st.to];
    UI.rateLine.textContent = '1 ' + f.badge + ' = ' + E.fmtNum(c.conv(1, st.from, st.to), 6) + ' ' + t.badge;
    if (c.mode === 'cur') {
        let meta = 'Rates by ExchangeRate-API';
        if (S.ratesTime) {
            meta += ' · ' + (S.ratesStale ? 'offline, ' : '') + 'updated ' +
                new Date(S.ratesTime).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
        }
        UI.rateMeta.textContent = meta;
    }
    fitAmounts();
}

function fitAmounts() {
    fit(UI.cards.from.amount);
    fit(UI.cards.to.amount);
}

/* ---------------- Converter history ---------------- */

const convHist = { cur: load('curHist', []), unit: load('unitHist', []), open: false, timer: 0 };

// A conversion is added to the history once the input has been left alone for two seconds.
function scheduleConvHist() {
    clearTimeout(convHist.timer);
    const mode = ctx().mode;
    convHist.timer = setTimeout(() => commitConvHist(mode), 2000);
}

function commitConvHist(mode) {
    const shown = S.tab === 'currency' ? 'cur' : (S.tab === 'units' ? 'unit' : null);
    if (shown !== mode) return;
    const c = ctx();
    const st = c.st;
    if (mode === 'cur' && !S.rates) return;
    const val = E.entryValue(st.entry);
    if (!val) return;
    const a = st.active, b = other(a);
    const rec = { cat: mode === 'unit' ? S.unit.cat : '', from: st[a], to: st[b], amount: st.entry, result: c.conv(val, st[a], st[b]) };
    const list = convHist[mode];
    const top = list[0];
    if (top && top.cat === rec.cat && top.from === rec.from && top.to === rec.to && top.amount === rec.amount) return;
    list.unshift(rec);
    if (list.length > 40) list.length = 40;
    save(mode === 'cur' ? 'curHist' : 'unitHist', list);
    renderConvHist();
}

function histItems(mode, h) {
    const map = mode === 'cur' ? curMap : (E.UNIT_MAP[h.cat] ? E.UNIT_MAP[h.cat].map : {});
    return { f: map[h.from], t: map[h.to] };
}

function renderConvHist() {
    const open = convHist.open && (S.tab === 'currency' || S.tab === 'units');
    UI.convert.classList.toggle('show-hist', open);
    $('conv-hist').hidden = !open;
    $('conv-hist-btn').classList.toggle('on', open);
    if (!open) return;
    const mode = S.tab === 'currency' ? 'cur' : 'unit';
    const list = convHist[mode];
    $('conv-hist-name').textContent = mode === 'cur' ? 'Currency history' : 'Units history';
    const el = $('conv-hist-list');
    el.textContent = '';
    let shown = 0;
    list.forEach((h, i) => {
        const { f, t } = histItems(mode, h);
        if (!f || !t) return;
        shown++;
        const resText = E.fmtNum(h.result, mode === 'cur' ? 2 : 5);
        const item = document.createElement('div');
        item.className = 'h-item';
        item.dataset.i = i;
        const a = document.createElement('button');
        a.className = 'h-expr';
        a.textContent = E.fmtEntry(h.amount) + ' ' + f.badge + ' =';
        const r = document.createElement('button');
        r.className = 'h-res';
        r.textContent = resText + ' ' + t.badge;
        r.dataset.copy = resText;
        item.appendChild(a);
        item.appendChild(r);
        el.appendChild(item);
    });
    if (!shown) {
        const d = document.createElement('div');
        d.className = 'history-empty';
        d.textContent = 'No conversions yet';
        el.appendChild(d);
    }
}

function restoreConvHist(h) {
    const mode = S.tab === 'currency' ? 'cur' : 'unit';
    if (mode === 'unit' && h.cat !== S.unit.cat) { setCategory(h.cat); }
    const st = ctx().st;
    st.from = h.from;
    st.to = h.to;
    st.active = 'from';
    st.entry = h.amount;
    st.fresh = true;
    persistSelection();
    convHist.open = false;
    renderConvHist();
    renderConv();
}
/* ---------------- Picker ---------------- */

const P = { side: 'from', q: '' };

function openPicker(side) {
    P.side = side;
    P.q = '';
    UI.pickerSearch.value = '';
    UI.pickerTitle.textContent = (side === 'from' ? 'From' : 'To') + ' · ' + ctx().title;
    UI.picker.hidden = false;
    renderPicker(true);
}

function closePicker() { UI.picker.hidden = true; if (UI.focusSink) UI.focusSink(); }

function renderPicker(resetScroll) {
    const c = ctx();
    const favSet = new Set(c.favs());
    const q = P.q.trim().toLowerCase();
    const match = it => !q || it.badge.toLowerCase().includes(q) || it.name.toLowerCase().includes(q) || it.id.toLowerCase().includes(q);
    const items = c.items.filter(match);
    const sorted = items.filter(it => favSet.has(it.id)).concat(items.filter(it => !favSet.has(it.id)));
    const keep = UI.pickerList.scrollTop;

    const frag = document.createDocumentFragment();
    sorted.forEach(it => {
        const row = document.createElement('div');
        row.className = 'row' + (it.id === c.st[P.side] ? ' cur' : '');
        const star = document.createElement('button');
        star.className = 'row-star' + (favSet.has(it.id) ? ' on' : '');
        star.dataset.star = it.id;
        star.setAttribute('aria-label', 'Favourite');
        star.innerHTML = STAR_SVG;
        const main = document.createElement('button');
        main.className = 'row-main';
        main.dataset.pick = it.id;
        const badge = document.createElement('span');
        badge.className = 'badge';
        badge.textContent = it.badge;
        const nm = document.createElement('span');
        nm.className = 'nm';
        nm.textContent = it.name;
        main.appendChild(badge);
        main.appendChild(nm);
        row.appendChild(star);
        row.appendChild(main);
        frag.appendChild(row);
    });
    if (!sorted.length) {
        const d = document.createElement('div');
        d.className = 'picker-empty';
        d.textContent = 'No matches';
        frag.appendChild(d);
    }
    UI.pickerList.textContent = '';
    UI.pickerList.appendChild(frag);
    UI.pickerList.scrollTop = resetScroll ? 0 : keep;
}

/* ---------------- Exchange rates ---------------- */

function applyRates(data, stale) {
    S.rates = data.rates;
    S.ratesTime = data.upd || data.t;
    S.ratesStale = !!stale;
    S.ratesState = 'ok';
    rebuildCurrencies();
    renderConv();
    Tools.onRates();
}

async function loadRates(force) {
    const cached = load('rates', null);
    if (cached && cached.rates && !S.rates) applyRates(cached, true);
    if (!force && cached && Date.now() - cached.t < RATES_MAX_AGE) { S.ratesStale = false; renderConv(); return; }
    try {
        const res = await fetch(RATES_URL);
        const d = await res.json();
        if (d.result !== 'success' || !d.rates) throw new Error('bad response');
        const o = { t: Date.now(), upd: (d.time_last_update_unix || 0) * 1000 || Date.now(), rates: d.rates };
        save('rates', o);
        applyRates(o, false);
    } catch (e) {
        console.warn('Exchange rates unavailable', e);
        if (S.rates) { S.ratesStale = true; renderConv(); }
        else { S.ratesState = 'error'; renderConv(); }
    }
}

/* ---------------- Tabs, properties, input ---------------- */

function setTab(name) {
    if (ALL_TABS.indexOf(name) < 0 && name !== 'home') name = 'home';
    if (name !== 'home' && S.enabled && !S.enabled[name]) name = 'home';
    S.tab = name;
    closePicker();
    document.body.classList.toggle('home', name === 'home');
    document.querySelectorAll('.tab').forEach(b => b.classList.toggle('active', b.dataset.tab === name));
    $('view-home').classList.toggle('active', name === 'home');
    $('view-calculator').classList.toggle('active', name === 'calculator');
    UI.convert.classList.toggle('active', name === 'currency' || name === 'units');
    ['timer', 'clock', 'energy'].forEach(n => $('view-' + n).classList.toggle('active', name === n));
    if (name === 'home') {
        return;
    } else if (name === 'calculator') {
        renderCalc();
    } else if (name === 'timer' || name === 'clock' || name === 'energy') {
        Tools.onTab(name);
    } else {
        renderCats();
        renderConvHist();
        if (name === 'currency' && !S.rates) { if (S.ratesState === 'error') S.ratesState = 'loading'; loadRates(false); }
        renderConv();
    }
}

let lastStartTab = null;
let lastActivity = Date.now();

// Returns to the homepage after the configured number of idle seconds.
function checkIdle() {
    if (S.tab === 'home' || !S.autoHome) return;
    if (Tools.busy()) { lastActivity = Date.now(); return; }
    if (Date.now() - lastActivity >= S.autoHome * 1000) setTab('home');
}
function applyProps() {
    const root = document.documentElement.style;
    const [r, g, b] = parseColor(prop('surfaceTint', '#000000'));
    const tr = Math.min(100, Math.max(0, Number(prop('bgTransparency', 0)) || 0));
    const alpha = 1 - tr / 100;
    root.setProperty('--bg', 'rgba(' + r + ',' + g + ',' + b + ',' + alpha.toFixed(3) + ')');
    document.getElementById('surface').style.display = alpha > 0.004 ? 'block' : 'none';

    const ctrl = Math.min(100, Math.max(20, Number(prop('controlOpacity', 70)) || 70));
    root.setProperty('--ctrl', (ctrl / 100).toFixed(2));

    const text = prop('textColor', '#FFFFFF');
    root.setProperty('--text', text);
    const [tr_, tg, tb] = parseColor(text);
    root.setProperty('--text-sub', 'rgba(' + tr_ + ',' + tg + ',' + tb + ',0.62)');

    const accent = prop('accentColor', '#FF9F0A');
    root.setProperty('--accent', accent);
    const [ar, ag, ab] = parseColor(accent);
    const lum = (0.2126 * ar + 0.7152 * ag + 0.0722 * ab) / 255;
    root.setProperty('--on-accent', lum > 0.55 ? '#000000' : '#ffffff');

    const kb = prop('keyboardInput', true);
    S.keyboard = !(kb === false || kb === 'false' || kb === 0);
    if (UI.sink) { if (S.keyboard) UI.focusSink(); else UI.sink.blur(); }

    const flag = (name) => { const v = prop(name, true); return !(v === false || v === 'false' || v === 0); };
    S.enabled = {
        calculator: flag('enableCalculator'), currency: flag('enableCurrency'), units: flag('enableUnits'),
        timer: flag('enableTimer'), clock: flag('enableClock'), energy: flag('enableEnergy')
    };
    if (!ALL_TABS.some(t => S.enabled[t])) S.enabled.calculator = true; // never leave the widget empty
    Tools.applyProps();
    document.querySelectorAll('.tab, .tile').forEach(b => { b.hidden = !S.enabled[b.dataset.tab]; });
    if (S.tab !== 'home' && !S.enabled[S.tab]) setTab('home');

    $('home-title').hidden = !flag('homeTitle');

    const ah = Number(prop('autoHome', 30));
    S.autoHome = flag('autoHomeEnabled') && isFinite(ah) ? Math.min(300, Math.max(5, ah)) : 0;
    lastActivity = Date.now();

    const nm = prop('numpadMode', 'on');
    $('app').dataset.numpad = (nm === 'symbols' || nm === 'off') ? nm : 'on';

    const st = prop('startTab', 'home');
    if (st !== lastStartTab) {
        lastStartTab = st;
        setTab(st);
    }
}

function onKey(e) {
    lastActivity = Date.now();
    if (!S.keyboard) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (S.tab === 'home') return;
    if (!UI.picker.hidden) {
        if (e.key === 'Escape') closePicker();
        return;
    }
    const k = e.key;
    if (S.tab === 'calculator') {
        if (/^[0-9]$/.test(k) || ['.', '+', '-', '*', '/', '(', ')', '%'].indexOf(k) >= 0) calcPress(k);
        else if (k === ',') calcPress('.');
        else if (k.toLowerCase() === 'x') calcPress('*');
        else if (k === 'Enter' || k === '=') calcPress('eq');
        else if (k === 'Backspace') calcPress('back');
        else if (k === 'Escape' || k === 'Delete') calcPress('ac');
        else return;
    } else if (S.tab === 'timer') {
        if (!Tools.key(e)) return;
    } else if (S.tab === 'clock' || S.tab === 'energy') {
        return;
    } else {
        if (/^[0-9]$/.test(k) || k === '.') numPress(k);
        else if (k === ',') numPress('.');
        else if (k === '-') numPress('neg');
        else if (k === 'Backspace') numPress('back');
        else if (k === 'Escape' || k === 'Delete') numPress('clear');
        else return;
    }
    e.preventDefault();
}

function bind() {
    UI.convert = $('view-convert');
    UI.calcExpr = $('calc-expr');
    UI.calcResult = $('calc-result');
    UI.history = $('history');
    UI.catRow = $('cat-row');
    UI.convMsg = $('conv-msg');
    UI.rateLine = $('rate-line');
    UI.rateMeta = $('rate-meta');
    UI.picker = $('picker');
    UI.toast = $('toast');
    UI.pickerList = $('picker-list');
    UI.pickerSearch = $('picker-search');
    UI.pickerTitle = $('picker-title');
    UI.cards = {};
    ['from', 'to'].forEach(side => {
        const root = document.querySelector('.card[data-side="' + side + '"]');
        UI.cards[side] = {
            root: root,
            badge: root.querySelector('.badge'),
            name: root.querySelector('.sel-name'),
            star: root.querySelector('.star'),
            amount: root.querySelector('.amount'),
            amountText: root.querySelector('.amount-text'),
            chips: root.querySelector('.chips')
        };
    });

    // Digit and decimal point keys are hidden in "Symbols only" numpad mode.
    document.querySelectorAll('#calc-keys .key, #num-keys .key').forEach(b => {
        if (/^[0-9.]$/.test(b.dataset.k || b.dataset.n || '')) b.classList.add('digit');
    });

    // Any touch or key press counts as activity for the auto-homepage timer.
    ['pointerdown', 'wheel'].forEach(ev => document.addEventListener(ev, () => { lastActivity = Date.now(); }, true));
    setInterval(checkIdle, 1000);

    Tools.bind();
    $('home-btn').addEventListener('click', () => setTab('home'));
    document.querySelector('.tabs').addEventListener('click', e => {
        const b = e.target.closest('.tab');
        if (b) setTab(b.dataset.tab);
    });
    $('view-home').addEventListener('click', e => {
        const b = e.target.closest('.tile');
        if (b) setTab(b.dataset.tab);
    });
    $('calc-keys').addEventListener('click', e => {
        const b = e.target.closest('.key');
        if (b) calcPress(b.dataset.k);
    });
    $('num-keys').addEventListener('click', e => {
        const b = e.target.closest('.key');
        if (b) numPress(b.dataset.n);
    });
    UI.history.addEventListener('click', e => {
        const item = e.target.closest('.h-item');
        if (!item) return;
        const h = calc.hist[Number(item.dataset.i)];
        if (!h) return;
        // Tap the result to copy it, tap the expression to use it in the calculator again.
        const res = e.target.closest('.h-res');
        if (res) { copyText(res.textContent); return; }
        calc.ans = parseFloat(h.r);
        calc.sub = h.e + ' =';
        calc.expr = h.r.replace('-', '\u2212');
        calc.fresh = true;
        calc.err = false;
        // On narrow layouts the history replaces the display, so go back to it.
        if (!window.matchMedia('(min-aspect-ratio: 8/5) and (min-height: 501px)').matches) setHistory(false);
        renderCalc();
    });
    $('hist-toggle').addEventListener('click', () => setHistory(!S.histOpen));
    $('hist-title').addEventListener('click', () => setHistory(false));
    UI.calcResult.addEventListener('click', () => { if (!calc.err) copyText(UI.calcResult.textContent); });
    $('hist-clear').addEventListener('click', () => {
        calc.hist = [];
        save('hist', calc.hist);
        renderHistory();
    });

    UI.catRow.addEventListener('click', e => {
        const b = e.target.closest('.cat');
        if (b && E.UNIT_MAP[b.dataset.cat]) setCategory(b.dataset.cat);
    });
    $('conv-hist-title').addEventListener('click', () => { convHist.open = false; renderConvHist(); });
    $('conv-hist-btn').addEventListener('click', () => { convHist.open = !convHist.open; renderConvHist(); });
    $('conv-hist-clear').addEventListener('click', () => {
        const mode = S.tab === 'currency' ? 'cur' : 'unit';
        convHist[mode] = [];
        save(mode === 'cur' ? 'curHist' : 'unitHist', []);
        renderConvHist();
    });
    $('conv-hist-list').addEventListener('click', e => {
        const item = e.target.closest('.h-item');
        if (!item) return;
        const mode = S.tab === 'currency' ? 'cur' : 'unit';
        const h = convHist[mode][Number(item.dataset.i)];
        if (!h) return;
        const res = e.target.closest('.h-res');
        if (res) { copyText(res.dataset.copy); return; }
        restoreConvHist(h);
    });
    UI.convert.addEventListener('click', e => {
        const t = e.target;
        let el;
        if ((el = t.closest('.chip'))) { setItem(el.dataset.side, el.dataset.id); return; }
        if ((el = t.closest('.sel'))) { openPicker(el.dataset.pick); return; }
        if ((el = t.closest('.star'))) {
            toggleFav(ctx().st[el.dataset.star]);
            renderConv();
            return;
        }
        if (t.closest('.swap')) { swapItems(); return; }
        if (t.closest('#refresh')) { S.ratesState = 'loading'; loadRates(true); return; }
        if ((el = t.closest('.amount-text'))) { copyText(el.textContent); return; }
        if ((el = t.closest('.card'))) activate(el.dataset.side);
    });

    $('picker-close').addEventListener('click', closePicker);
    UI.pickerSearch.addEventListener('input', () => { P.q = UI.pickerSearch.value; renderPicker(true); });
    UI.pickerList.addEventListener('click', e => {
        const t = e.target;
        let el;
        if ((el = t.closest('.row-star'))) {
            toggleFav(el.dataset.star);
            renderPicker(false);
            renderConv();
            return;
        }
        if ((el = t.closest('.row-main'))) {
            setItem(P.side, el.dataset.pick);
            closePicker();
        }
    });

    // Keep keyboard focus on an invisible input so iCUE forwards key presses to the page.
    // Buttons never take focus themselves (otherwise Enter would re-press the last tapped button).
    UI.sink = $('kbd-sink');
    // Blur first: after clicking away the page still thinks the sink is focused, and iCUE only
    // forwards keys again after a fresh focus event.
    const focusSink = () => { if (!S.keyboard) return; try { UI.sink.blur(); UI.sink.focus({ preventScroll: true }); } catch (e) { /* ignore */ } };
    document.addEventListener('mousedown', e => { if (!e.target.closest('input[type="text"]:not(#kbd-sink)')) e.preventDefault(); });
    document.addEventListener('pointerdown', e => { if (!e.target.closest('#picker-search')) focusSink(); });
    document.addEventListener('pointerup', e => { if (!e.target.closest('#picker-search')) focusSink(); });
    window.addEventListener('focus', focusSink);
    window.addEventListener('pageshow', focusSink);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) focusSink(); });
    UI.focusSink = focusSink;
    focusSink();

    document.addEventListener('keydown', onKey);
    document.addEventListener('contextmenu', e => e.preventDefault());

    if (typeof ResizeObserver !== 'undefined') {
        new ResizeObserver(() => {
            if (S.tab === 'calculator') fitResult();
            else if (S.tab === 'currency' || S.tab === 'units') fitAmounts();
            else Tools.resize();
        }).observe(document.body);
    }
}

/* ---------------- Boot ---------------- */

let started = false;
function start() {
    if (started) return;
    started = true;
    bind();
    Tools.start();
    renderHistory();
    $('view-calculator').classList.toggle('show-history', S.histOpen);
    renderCalc();
    applyProps();
    // Warm the rate cache so the Currency tab opens instantly, then refresh hourly when stale.
    loadRates(false);
    setInterval(() => loadRates(false), 60 * 60 * 1000);
}
