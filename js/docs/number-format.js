// Display-only number shortening for node pages: at most 3 decimals (3 significant digits below 0.01).
// Copy XML, swatches, tooltips and generated data keep the full value.
(function (root) {
    const MAX_DECIMALS = 3;
    const trimZeros = (s) => s.replace(/(\.\d*?)0+(?=$|e)/i, '$1').replace(/\.(?=$|e)/i, '');

    // One numeric literal shortened to `decimals` places (3 significant digits below 0.01).
    // A non-integer never shows as an integer; short literals come back unchanged.
    function formatNumber(str, decimals = MAX_DECIMALS) {
        const s = String(str);
        const n = Number(s);
        if (!s.trim() || !isFinite(n)) return s;
        const exp = /e/i.test(s);
        const mant = exp ? s.split(/e/i)[0] : s;
        const dot = mant.indexOf('.');
        if (dot === -1 || mant.length - dot - 1 <= decimals) return s;
        const abs = Math.abs(n);
        let out;
        if (abs !== 0 && abs < 0.01) out = trimZeros(n.toPrecision(decimals)).replace('e+', 'e');
        else {
            // Fixed notation at any size: integer digits are never dropped.
            let d = decimals;
            out = trimZeros(n.toFixed(d));
            while (!Number.isInteger(n) && out.indexOf('.') === -1 && d < 15) out = trimZeros(n.toFixed(++d));
        }
        if (out === '-0') out = '0';
        return out.length < s.length ? out : s;
    }

    // Every standalone number inside a value or range text ("0.2722287, 1", "[0.12345, 1]").
    // Version strings, identifiers, URLs and DOIs are left alone. Group 1 is the character
    // before the number (no lookbehind: a syntax error before Safari 16.4).
    const NUMBER_RE = /(^|[^\w.-])(-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)(?![\w.])/g;
    const LINK_RE = /(https?:\/\/\S+|www\.\S+|doi:\s*\S+|\b10\.\d{4,9}\/\S+)/i;
    function formatPlain(text) {
        // More places until distinct values stay distinct ([0.9995, 1] never reads [1, 1]).
        for (let d = MAX_DECIMALS; ; d++) {
            const seen = new Map();
            let clash = false;
            const out = text.replace(NUMBER_RE, (all, pre, m) => {
                const f = formatNumber(m, d);
                const v = Number(f);
                if (seen.has(v) && seen.get(v) !== Number(m)) clash = true;
                seen.set(v, Number(m));
                return pre + f;
            });
            if (!clash || d >= 15) return out;
        }
    }
    function formatNumbersInText(text) {
        if (typeof text !== 'string' || !text) return text;
        return text.split(LINK_RE).map((part, i) => (i % 2 ? part : formatPlain(part))).join('');
    }

    // Tooltip for a shortened text: the full value, or undefined when nothing was shortened.
    function fullTitle(text) {
        return typeof text === 'string' && formatNumbersInText(text) !== text ? text : undefined;
    }

    root.MtlxDocsNumbers = { formatNumber, formatNumbersInText, fullTitle, MAX_DECIMALS };
})(typeof window !== 'undefined' ? window : globalThis);
