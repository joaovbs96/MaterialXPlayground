// Display-only reading of a port's valid values and default on node pages: ranges in
// words, enumerations as lists, tuples and matrices. Text it cannot read stays as written.
(function (root) {
    const NUM = '[+-]?(?:\\d+\\.?\\d*|\\.\\d+)(?:[eE][+-]?\\d+)?';
    const SCALAR = '(?:' + NUM + '(?:π)?|[+-]?π|[+-]?(?:∞|inf(?:inity)?)|-?(?:zero|one))';
    const BOUND = '(?:' + SCALAR + '|\\(' + SCALAR + '(?:, ' + SCALAR + ')+\\))';
    const INTERVAL_RE = new RegExp('^([\\[(])\\s*(' + SCALAR + ')\\s*,\\s*(' + SCALAR + ')\\s*([\\])])$');
    const PART_RE = {
        range: new RegExp('^UI range \\[(' + BOUND + '), (' + BOUND + ')\\]'),
        min: new RegExp('^UI min (' + BOUND + ')'),
        max: new RegExp('^UI max (' + BOUND + ')'),
        soft: new RegExp('^soft \\[(' + BOUND + '), (' + BOUND + ')\\]'),
        softMin: new RegExp('^soft min (' + BOUND + ')'),
        softMax: new RegExp('^soft max (' + BOUND + ')'),
    };
    // An enumeration entry: up to four words, then an optional note in brackets.
    const ITEM_RE = /^(?!(?:or|and|UI|soft)\b)[\w.+-]+(?: [\w.+-]+){0,3}(?: ?\([^()]*\))?$/;
    const CHANNELS = { color: ['R', 'G', 'B', 'A'], other: ['X', 'Y', 'Z', 'W'] };

    const shorten = (text) => (root.MtlxDocsNumbers ? root.MtlxDocsNumbers.formatNumbersInText(text) : text);
    const plain = (tok) => tok.replace(/zero$/, '0').replace(/one$/, '1').replace(/^\+/, '')
        .replace(/^(-?\d*)\.(\d*?)0+(?=$|π)/, (m, int, dec) => int + (dec ? '.' + dec : ''));
    const isInf = (tok) => /(?:∞|inf(?:inity)?)$/.test(tok);
    // Both ends go through one call, so shortening never makes them read the same.
    const shortPair = (lo, hi) => {
        if (lo === null || hi === null) return [lo && shorten(plain(lo)), hi && shorten(plain(hi))];
        return shorten(plain(lo) + ' | ' + plain(hi)).split(' | ');
    };

    // {lo, hi, loOpen, hiOpen} (a missing end is null) in words, or '' when unbounded.
    function rangeWords(b) {
        const [lo, hi] = shortPair(b.lo === null || isInf(b.lo) ? null : b.lo, b.hi === null || isInf(b.hi) ? null : b.hi);
        if (lo !== null && hi !== null) {
            if (!b.loOpen && !b.hiOpen) return lo + ' to ' + hi;
            return (b.loOpen ? 'more than ' + lo : lo + ' or more') + ', ' + (b.hiOpen ? 'less than ' + hi : 'up to ' + hi);
        }
        if (lo !== null) return b.loOpen ? 'more than ' + lo : lo + ' or more';
        if (hi !== null) return b.hiOpen ? 'less than ' + hi : hi + ' or less';
        return '';
    }

    const typeTokens = (type) => String(type || '').split(',').map((t) => t.trim()).filter(Boolean);
    const isMultiChannel = (type) => {
        const tokens = typeTokens(type);
        return tokens.length > 0 && tokens.every((t) => /^(?:color|vector)(?:[234]|N)$/.test(t));
    };

    // The generated library form ("UI min 0, soft [1, 3] per channel") as bounds.
    function readLibraryRange(text) {
        const perChannel = / per channel$/.test(text);
        let rest = text.replace(/ per channel$/, '');
        const hard = { lo: null, hi: null }, soft = { lo: null, hi: null };
        for (;;) {
            const kind = Object.keys(PART_RE).find((k) => PART_RE[k].test(rest));
            if (!kind) return null;
            const m = rest.match(PART_RE[kind]);
            const target = /^soft/.test(kind) ? soft : hard;
            if (kind === 'range' || kind === 'soft') { target.lo = m[1]; target.hi = m[2]; }
            else target[/min$/i.test(kind) ? 'lo' : 'hi'] = m[1];
            rest = rest.slice(m[0].length);
            if (!rest) break;
            if (rest.slice(0, 2) !== ', ') return null;
            rest = rest.slice(2);
        }
        return { hard, soft, perChannel };
    }

    const components = (tok) => (tok !== null && tok[0] === '(' ? tok.slice(1, -1).split(', ') : null);
    // The slider starts or ends at the normal limit where the library gives one soft bound.
    const softWords = (hard, soft) => {
        if (soft.lo === null && soft.hi === null) return '';
        return rangeWords({ lo: soft.lo !== null ? soft.lo : hard.lo, hi: soft.hi !== null ? soft.hi : hard.hi });
    };

    function describeBounds({ hard, soft, perChannel }, type) {
        const ends = [hard.lo, hard.hi, soft.lo, soft.hi];
        const size = ends.reduce((n, e) => Math.max(n, (components(e) || []).length), 0);
        if (ends.some((e) => components(e) && components(e).length !== size)) return null;
        const at = (e, i) => (components(e) ? components(e)[i] : e);
        const channel = (i) => {
            const h = { ...hard, lo: at(hard.lo, i), hi: at(hard.hi, i) };
            const s = { lo: at(soft.lo, i), hi: at(soft.hi, i) };
            return { hard: rangeWords(h), soft: softWords(h, s) };
        };
        const lines = Array.from({ length: size || 1 }, (_, i) => channel(i));
        if (lines.some((l) => !l.hard && !l.soft)) return null;
        const same = lines.every((l) => l.hard === lines[0].hard && l.soft === lines[0].soft);
        if (same) return { kind: 'range', perChannel: perChannel || size > 1 || isMultiChannel(type), lines: [lines[0]] };
        const names = /^color/.test(typeTokens(type)[0] || '') ? CHANNELS.color : CHANNELS.other;
        return { kind: 'range', perChannel: false, lines: lines.map((l, i) => ({ channel: names[i] || String(i + 1), ...l })) };
    }

    // Commas inside brackets do not split.
    const splitList = (text) => text.split(/,(?![^()]*\))/).map((s) => s.trim());

    // {kind: 'range', perChannel, lines: [{channel?, hard, soft}]}, {kind: 'list', items},
    // {kind: 'text', text} for anything else, or null when empty.
    function readValidValues(text, type) {
        const src = String(text || '').trim();
        if (!src) return null;
        const m = src.match(INTERVAL_RE);
        const bounds = m
            ? { hard: { lo: m[2], hi: m[3], loOpen: m[1] === '(', hiOpen: m[4] === ')' }, soft: { lo: null, hi: null }, perChannel: false }
            : readLibraryRange(src);
        const range = bounds && describeBounds(bounds, type);
        if (range) return range;
        const items = splitList(src);
        if (items.every((i) => ITEM_RE.test(i)) && (items.length > 1 || /^\S+$/.test(src))) return { kind: 'list', items };
        return { kind: 'text', text: src };
    }

    // True when a list entry is the port's default: "2", or "2" for "2 (Solid)".
    const isDefaultItem = (item, value) => {
        const def = String(value === undefined || value === null ? '' : value).trim();
        return !!def && (item === def || item.replace(/ ?\([^()]*\)$/, '') === def);
    };

    // {kind: 'words' | 'tuple' | 'rows' | 'text', text, rows?, title?}, or null when empty.
    function readDefault(text) {
        const src = String(text === undefined || text === null ? '' : text).trim();
        if (!src) return null;
        const parts = src.split(/\s*,\s*/);
        if (parts.length > 1 && parts.every((p) => new RegExp('^' + NUM + '$').test(p))) {
            const side = parts.length === 9 ? 3 : (parts.length === 16 ? 4 : 0);
            if (side) {
                const rows = Array.from({ length: side }, (_, r) => parts.slice(r * side, (r + 1) * side).join(', '));
                const title = rows.join('\n');
                if (parts.every((p) => Number(p) === 0)) return { kind: 'words', text: 'all zeros', title };
                if (parts.every((p, i) => Number(p) === (i % (side + 1) === 0 ? 1 : 0))) return { kind: 'words', text: 'identity', title };
                const short = rows.map(shorten);
                return { kind: 'rows', text: short.join('\n'), rows: short, title: short.join('\n') === title ? undefined : title };
            }
            const full = parts.join(', '), short = shorten(full);
            return { kind: 'tuple', text: short, title: short === full ? undefined : full };
        }
        const short = shorten(src);
        return { kind: 'text', text: short, title: short === src ? undefined : src };
    }

    root.MtlxDocsPortValues = { rangeWords, readValidValues, isDefaultItem, readDefault, isMultiChannel };
})(typeof window !== 'undefined' ? window : globalThis);
