// Display-only number shortening for node pages: at most 3 decimals, trailing zeros trimmed.
// Copy XML, swatches, tooltips and generated data keep the full value.
(function (root) {
    const MAX_DECIMALS = 3;
    const trimZeros = (s) => s.replace(/(\.\d*?)0+(?=$|e)/i, '$1').replace(/\.(?=$|e)/i, '');

    // One numeric literal; integers and values with at most 3 decimals come back unchanged.
    function formatNumber(str) {
        const s = String(str);
        const n = Number(s);
        if (!s.trim() || !isFinite(n)) return s;
        if (/e/i.test(s)) {
            const mant = s.split(/e/i)[0];
            if (mant.indexOf('.') === -1 || mant.length - mant.indexOf('.') - 1 <= MAX_DECIMALS) return s;
            const abs = Math.abs(n);
            const out = abs >= 1e-3 && abs < 1e6 ? trimZeros(n.toFixed(MAX_DECIMALS)) : trimZeros(n.toExponential(MAX_DECIMALS)).replace('e+', 'e');
            return out.length < s.length ? out : s;
        }
        const dot = s.indexOf('.');
        if (dot === -1 || s.length - dot - 1 <= MAX_DECIMALS) return s;
        let out = trimZeros(n.toFixed(MAX_DECIMALS));
        // Tiny non-zero values would round to 0: keep 3 significant decimals instead.
        if (/^-?0$/.test(out)) out = n === 0 ? '0' : trimZeros(n.toExponential(MAX_DECIMALS)).replace('e+', 'e');
        return out === '-0' ? '0' : out;
    }

    // Every standalone number inside a value or range text ("0.2722287, 1", "[0.12345, 1]").
    // Dotted chains such as version strings and words with digits are left alone.
    const NUMBER_RE = /(?<![\w.-])-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?(?![\w.])/g;
    function formatNumbersInText(text) {
        if (typeof text !== 'string' || !text) return text;
        return text.replace(NUMBER_RE, formatNumber);
    }

    // Tooltip for a shortened text: the full value, or undefined when nothing was shortened.
    function fullTitle(text) {
        return typeof text === 'string' && formatNumbersInText(text) !== text ? text : undefined;
    }

    root.MtlxDocsNumbers = { formatNumber, formatNumbersInText, fullTitle, MAX_DECIMALS };
})(typeof window !== 'undefined' ? window : globalThis);
