/* Pure logic for the calculator widget: expression parser, number formatting, unit data and conversion.
   No DOM access, so it can be unit-tested in Node. */
(function (root) {
    'use strict';

    /* ---------------- Number formatting ---------------- */

    const NF = (function () {
        try {
            const parts = new Intl.NumberFormat(undefined).formatToParts(1000.1);
            const g = parts.find(p => p.type === 'group');
            const d = parts.find(p => p.type === 'decimal');
            return { group: g ? g.value : ',', dec: d ? d.value : '.' };
        } catch (e) { return { group: ',', dec: '.' }; }
    })();

    function groupInt(s) { return s.replace(/\B(?=(\d{3})+(?!\d))/g, NF.group); }

    // Formats a number for display. maxFrac applies to values >= 1; smaller values get extra digits.
    function fmtNum(v, maxFrac) {
        if (maxFrac === undefined) maxFrac = 4;
        if (!isFinite(v)) return '—';
        if (v === 0) return '0';
        const a = Math.abs(v);
        if (a >= 1e15 || a < 1e-9) return v.toExponential(4).replace('e+', 'e');
        const mf = a >= 1 ? maxFrac : Math.min(12, Math.ceil(-Math.log10(a)) + Math.max(2, maxFrac - 1));
        let s = new Intl.NumberFormat(undefined, { maximumFractionDigits: mf }).format(v);
        if (/^-0([.,]0*)?$/.test(s)) s = s.slice(1);
        return s;
    }

    // Formats a raw entry string such as "-12345.6" or "12." while it is being typed.
    function fmtEntry(s) {
        if (s === '' || s === undefined) return '0';
        const neg = s[0] === '-' || s[0] === '−';
        const t = neg ? s.slice(1) : s;
        const parts = t.split('.');
        return (neg ? '-' : '') + groupInt(parts[0] || '0') + (parts.length > 1 ? NF.dec + parts[1] : '');
    }

    // Plain decimal string (no grouping, no exponent) with ASCII minus.
    function plain(v) {
        const r = parseFloat(Number(v).toPrecision(12));
        return r.toLocaleString('en-US', { useGrouping: false, maximumFractionDigits: 20 });
    }

    // Converts a formatted display string back into a plain entry string. Returns '' if not possible.
    function entryFromDisplay(s) {
        if (/e/i.test(s) || s === '—') return '';
        return s.split(NF.group).join('').replace(NF.dec, '.').replace('−', '-');
    }

    function entryValue(s) {
        const v = parseFloat(s);
        return isNaN(v) ? 0 : v;
    }

    /* ---------------- Expression evaluation ---------------- */

    function tokenize(s) {
        const t = [];
        let i = 0;
        while (i < s.length) {
            const c = s[i];
            if (/[0-9.]/.test(c)) {
                let j = i;
                while (j < s.length && /[0-9.]/.test(s[j])) j++;
                const n = s.slice(i, j);
                if (n === '.' || (n.match(/\./g) || []).length > 1) throw new Error('number');
                t.push({ t: 'n', v: parseFloat(n) });
                i = j;
                continue;
            }
            if (c === '+') t.push({ t: 'o', v: '+' });
            else if (c === '-' || c === '−') t.push({ t: 'o', v: '-' });
            else if (c === '*' || c === '×') t.push({ t: 'o', v: '*' });
            else if (c === '/' || c === '÷') t.push({ t: 'o', v: '/' });
            else if (c === '(' || c === ')' || c === '%') t.push({ t: c });
            else if (c === ' ') { /* skip */ }
            else throw new Error('char');
            i++;
        }
        return t;
    }

    // Recursive descent parser. "100 + 10%" means 100 + 10 percent of 100 (phone calculator behaviour).
    function evaluate(expr) {
        const t = tokenize(expr);
        let p = 0;
        const peek = () => t[p];
        const isOp = (k, ...ops) => k && k.t === 'o' && ops.indexOf(k.v) >= 0;

        function parseExpr() {
            let l = parseTerm();
            while (isOp(peek(), '+', '-')) {
                const op = t[p++].v;
                const r = parseTerm();
                const rv = r.pct ? l.v * r.v : r.v;
                l = { v: op === '+' ? l.v + rv : l.v - rv };
            }
            return l;
        }
        function parseTerm() {
            let l = parseUnary();
            for (;;) {
                const k = peek();
                if (!k) break;
                if (isOp(k, '*', '/')) {
                    p++;
                    const r = parseUnary();
                    if (k.v === '/') {
                        if (r.v === 0) throw new Error('div0');
                        l = { v: l.v / r.v };
                    } else l = { v: l.v * r.v };
                } else if (k.t === '(') {
                    const r = parseUnary();
                    l = { v: l.v * r.v };
                } else break;
            }
            return l;
        }
        function parseUnary() {
            const k = peek();
            if (isOp(k, '-', '+')) {
                p++;
                const r = parseUnary();
                return { v: k.v === '-' ? -r.v : r.v, pct: r.pct };
            }
            return parsePostfix();
        }
        function parsePostfix() {
            let r = parsePrimary();
            let pct = false;
            while (peek() && peek().t === '%') { p++; r = { v: r.v / 100 }; pct = true; }
            return { v: r.v, pct: pct };
        }
        function parsePrimary() {
            const k = t[p++];
            if (!k) throw new Error('eof');
            if (k.t === 'n') return { v: k.v };
            if (k.t === '(') {
                const r = parseExpr();
                if (!peek() || peek().t !== ')') throw new Error('paren');
                p++;
                return { v: r.v };
            }
            throw new Error('syntax');
        }

        const r = parseExpr();
        if (p < t.length) throw new Error('syntax');
        if (!isFinite(r.v)) throw new Error('range');
        return parseFloat(r.v.toPrecision(12));
    }

    // Evaluates an unfinished expression: drops trailing operators and closes open parentheses.
    // Returns { value, expr } where expr is the cleaned-up expression that was evaluated.
    function evaluateLoose(expr) {
        let s = expr;
        for (;;) {
            const n = s.replace(/[+−×÷*/\-]+$/, '').replace(/\($/, '');
            if (n === s) break;
            s = n;
        }
        if (s === '') throw new Error('empty');
        const open = (s.match(/\(/g) || []).length - (s.match(/\)/g) || []).length;
        if (open > 0) s += ')'.repeat(open);
        return { value: evaluate(s), expr: s };
    }

    /* ---------------- Units ---------------- */

    // Each unit: [id, badge, name, factor to the category's base unit] or, for temperature,
    // [id, badge, name, { to: fn(v) -> base, from: fn(base) -> v }].
    const UNIT_CATS = [
        {
            id: 'length', name: 'Length', base: 'm', pair: ['km', 'mi'], fav: ['mm', 'cm', 'm', 'km', 'in', 'ft', 'mi'],
            units: [
                ['mm', 'mm', 'Millimeter', 0.001], ['cm', 'cm', 'Centimeter', 0.01], ['m', 'm', 'Meter', 1],
                ['km', 'km', 'Kilometer', 1000], ['in', 'in', 'Inch', 0.0254], ['ft', 'ft', 'Foot', 0.3048],
                ['yd', 'yd', 'Yard', 0.9144], ['mi', 'mi', 'Mile', 1609.344], ['nmi', 'nmi', 'Nautical mile', 1852]
            ]
        },
        {
            id: 'mass', name: 'Mass', base: 'kg', pair: ['kg', 'lb'], fav: ['g', 'kg', 'oz', 'lb'],
            units: [
                ['mg', 'mg', 'Milligram', 1e-6], ['g', 'g', 'Gram', 0.001], ['kg', 'kg', 'Kilogram', 1],
                ['t', 't', 'Metric ton', 1000], ['oz', 'oz', 'Ounce', 0.028349523125], ['lb', 'lb', 'Pound', 0.45359237],
                ['st', 'st', 'Stone', 6.35029318]
            ]
        },
        {
            id: 'temperature', name: 'Temperature', base: 'c', pair: ['c', 'f'], fav: ['c', 'f', 'k'],
            units: [
                ['c', '°C', 'Celsius', { to: v => v, from: v => v }],
                ['f', '°F', 'Fahrenheit', { to: v => (v - 32) * 5 / 9, from: v => v * 9 / 5 + 32 }],
                ['k', 'K', 'Kelvin', { to: v => v - 273.15, from: v => v + 273.15 }]
            ]
        },
        {
            id: 'volume', name: 'Volume', base: 'l', pair: ['l', 'gal'], fav: ['ml', 'l', 'floz', 'cup', 'gal'],
            units: [
                ['ml', 'ml', 'Milliliter', 0.001], ['cl', 'cl', 'Centiliter', 0.01], ['dl', 'dl', 'Deciliter', 0.1],
                ['l', 'l', 'Liter', 1], ['m3', 'm³', 'Cubic meter', 1000],
                ['tsp', 'tsp', 'Teaspoon (US)', 0.00492892159375], ['tbsp', 'tbsp', 'Tablespoon (US)', 0.01478676478125],
                ['floz', 'fl oz', 'Fluid ounce (US)', 0.0295735295625], ['cup', 'cup', 'Cup (US)', 0.2365882365],
                ['pt', 'pt', 'Pint (US)', 0.473176473], ['qt', 'qt', 'Quart (US)', 0.946352946],
                ['gal', 'gal', 'Gallon (US)', 3.785411784], ['igal', 'imp gal', 'Gallon (UK)', 4.54609]
            ]
        },
        {
            id: 'area', name: 'Area', base: 'm2', pair: ['m2', 'ft2'], fav: ['m2', 'ha', 'km2', 'ft2', 'ac'],
            units: [
                ['mm2', 'mm²', 'Square millimeter', 1e-6], ['cm2', 'cm²', 'Square centimeter', 1e-4],
                ['m2', 'm²', 'Square meter', 1], ['ha', 'ha', 'Hectare', 10000], ['km2', 'km²', 'Square kilometer', 1e6],
                ['in2', 'in²', 'Square inch', 0.00064516], ['ft2', 'ft²', 'Square foot', 0.09290304],
                ['yd2', 'yd²', 'Square yard', 0.83612736], ['ac', 'ac', 'Acre', 4046.8564224],
                ['mi2', 'mi²', 'Square mile', 2589988.110336]
            ]
        },
        {
            id: 'speed', name: 'Speed', base: 'ms', pair: ['kmh', 'mph'], fav: ['ms', 'kmh', 'mph', 'kn'],
            units: [
                ['ms', 'm/s', 'Meter per second', 1], ['kmh', 'km/h', 'Kilometer per hour', 1 / 3.6],
                ['mph', 'mph', 'Mile per hour', 0.44704], ['kn', 'kn', 'Knot', 1852 / 3600], ['fts', 'ft/s', 'Foot per second', 0.3048]
            ]
        },
        {
            id: 'time', name: 'Time', base: 's', pair: ['h', 'min'], fav: ['s', 'min', 'h', 'd'],
            units: [
                ['ms', 'ms', 'Millisecond', 0.001], ['s', 's', 'Second', 1], ['min', 'min', 'Minute', 60], ['h', 'h', 'Hour', 3600],
                ['d', 'd', 'Day', 86400], ['wk', 'wk', 'Week', 604800], ['mo', 'mo', 'Month (average)', 2629746],
                ['yr', 'yr', 'Year (average)', 31556952]
            ]
        },
        {
            id: 'data', name: 'Data', base: 'B', pair: ['GB', 'MB'], fav: ['B', 'KB', 'MB', 'GB', 'TB'],
            units: [
                ['bit', 'bit', 'Bit', 0.125], ['B', 'B', 'Byte', 1], ['KB', 'KB', 'Kilobyte', 1e3], ['MB', 'MB', 'Megabyte', 1e6],
                ['GB', 'GB', 'Gigabyte', 1e9], ['TB', 'TB', 'Terabyte', 1e12], ['KiB', 'KiB', 'Kibibyte', 1024],
                ['MiB', 'MiB', 'Mebibyte', 1048576], ['GiB', 'GiB', 'Gibibyte', 1073741824], ['TiB', 'TiB', 'Tebibyte', 1099511627776]
            ]
        },
        {
            id: 'pressure', name: 'Pressure', base: 'pa', pair: ['bar', 'psi'], fav: ['bar', 'psi', 'atm'],
            units: [
                ['pa', 'Pa', 'Pascal', 1], ['kpa', 'kPa', 'Kilopascal', 1e3], ['bar', 'bar', 'Bar', 1e5],
                ['psi', 'psi', 'Pound per square inch', 6894.757293168], ['atm', 'atm', 'Atmosphere', 101325],
                ['mmhg', 'mmHg', 'Millimeter of mercury', 133.322387415]
            ]
        },
        {
            id: 'energy', name: 'Energy', base: 'j', pair: ['kcal', 'kj'], fav: ['j', 'kj', 'kcal', 'kwh'],
            units: [
                ['j', 'J', 'Joule', 1], ['kj', 'kJ', 'Kilojoule', 1e3], ['cal', 'cal', 'Calorie', 4.184],
                ['kcal', 'kcal', 'Kilocalorie', 4184], ['wh', 'Wh', 'Watt hour', 3600], ['kwh', 'kWh', 'Kilowatt hour', 3.6e6],
                ['btu', 'BTU', 'British thermal unit', 1055.05585262]
            ]
        }
    ];

    // Expand the tuples into objects and add lookup maps.
    const UNIT_MAP = {};
    UNIT_CATS.forEach(cat => {
        cat.items = cat.units.map(u => ({ id: u[0], badge: u[1], name: u[2], f: u[3] }));
        cat.map = {};
        cat.items.forEach(it => { cat.map[it.id] = it; });
        UNIT_MAP[cat.id] = cat;
    });

    function convertUnit(cat, v, fromId, toId) {
        const f = cat.map[fromId], t = cat.map[toId];
        if (!f || !t) return NaN;
        const base = typeof f.f === 'number' ? v * f.f : f.f.to(v);
        return typeof t.f === 'number' ? base / t.f : t.f.from(base);
    }

    function convertCurrency(rates, v, fromId, toId) {
        if (!rates || !rates[fromId] || !rates[toId]) return NaN;
        return v / rates[fromId] * rates[toId];
    }

    const api = {
        NF, fmtNum, fmtEntry, plain, entryFromDisplay, entryValue,
        evaluate, evaluateLoose, tokenize,
        UNIT_CATS, UNIT_MAP, convertUnit, convertCurrency
    };
    if (typeof module !== 'undefined' && module.exports) module.exports = api;
    else root.CalcEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
