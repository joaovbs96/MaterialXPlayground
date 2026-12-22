// js/docs/xml-snippet.js: the node page's "Copy XML" snippet, a node
// instance element for one signature/version with every default value.
// Plain JS, shared with tests/unit via a Node eval.
(function (root) {
    'use strict';

    const escapeAttr = (v) => String(v)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;');

    // category: node name; group: a nodelib-index sigGroup; version: one of
    // its versions. Inputs without a value (no default, or a defaultgeomprop
    // the nodedef supplies) are left out, as an instance would leave them.
    function buildNodeXml(category, group, version) {
        const outputs = Object.keys((version && version.outputTypes) || {});
        const multi = outputs.length > 1 || group.type === 'multioutput' || String(group.type || '').indexOf('+') !== -1;
        // Spec, "Custom Node Use": a node with several outputs is typed "multioutput".
        const type = multi ? 'multioutput' : (group.type || version.outputTypes[outputs[0]]);
        // A valid MaterialX name; "_1" after a trailing digit keeps separate3_1 readable.
        const attrs = [['name', category + (/\d$/.test(category) ? '_1' : '1')], ['type', type]];
        // Spec, "Nodes": `version` asks for a non-default nodedef version and
        // `nodedef` pins the signature when the types alone are ambiguous.
        if (version.version && !version.isDefaultVersion) attrs.push(['version', version.version]);
        if (group.ambiguous && version.name) attrs.push(['nodedef', version.name]);
        const head = '<' + category + attrs.map(([k, v]) => ' ' + k + '="' + escapeAttr(v) + '"').join('');
        const lines = [];
        if (multi) {
            lines.push('  <!-- outputs: ' + outputs.map((o) => o + ' (' + version.outputTypes[o] + ')').join(', ').replace(/--/g, '- -') + ' -->');
        }
        const defaults = version.defaults || {};
        Object.keys(version.inputTypes || {}).forEach((name) => {
            const value = defaults[name];
            if (value == null || value === '') return;
            lines.push('  <input name="' + escapeAttr(name) + '" type="' + escapeAttr(version.inputTypes[name]) + '" value="' + escapeAttr(value) + '" />');
        });
        if (!lines.length) return head + ' />';
        return head + '>\n' + lines.join('\n') + '\n</' + category + '>';
    }

    root.MtlxDocsXmlSnippet = { buildNodeXml, escapeAttr };
})(typeof window !== 'undefined' ? window : globalThis);
