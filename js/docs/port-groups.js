// How a port table is split on node pages. Up to LIST_LIMIT ports show at once, under
// a heading per library UI folder; longer tables get a tab per folder, or "See all". Pure data, no DOM.
(function (root) {
    const LIST_LIMIT = 8, LIST_SHOWN = 6;

    // {port: folder} of a nodelib-index entry, in library order, or null without folders.
    function folderMap(entry) {
        if (!entry) return null;
        if (entry.specFolders) return entry.specFolders;
        const map = {};
        (entry.autoTables || []).forEach((t) => Object.keys(t.ports || {}).forEach((n) => {
            const f = ((t.portMeta || {})[n] || {}).folder;
            if (f && !map[n]) map[n] = f;
        }));
        return Object.keys(map).length ? map : null;
    }

    // [{key, label, names}] or null when no port has a folder. Ports without one go to
    // "General" when they lead the table, else to "Other"; outputs come last.
    function groupPorts(names, folderOf, isOutput) {
        // A table of outputs only has no use for an "Outputs" group.
        const mixed = !names.every(isOutput);
        const outputs = names.filter((n) => mixed && isOutput(n) && !folderOf[n]);
        const rest = names.filter((n) => !outputs.includes(n));
        if (!rest.some((n) => folderOf[n])) return null;
        const groups = [];
        const add = (label, list) => { if (list.length) groups.push({ key: label, label, names: list }); };
        const first = rest.findIndex((n) => folderOf[n]);
        add('General', rest.slice(0, first));
        const present = new Set(rest.map((n) => folderOf[n]).filter(Boolean));
        const order = [...new Set(Object.values(folderOf))].filter((f) => present.has(f));
        order.forEach((f) => add(f, rest.filter((n) => folderOf[n] === f)));
        add('Other', rest.slice(first).filter((n) => !folderOf[n]));
        add('Outputs', outputs);
        return groups;
    }

    // {mode: 'tabs' | 'headings', groups}, {mode: 'list', groups: [shown, hidden]} or {mode: 'plain', groups: [all]}.
    function portView(names, folderOf, isOutput) {
        const groups = groupPorts(names, folderOf || {}, isOutput);
        if (groups) return { mode: names.length > LIST_LIMIT ? 'tabs' : 'headings', groups };
        if (names.length <= LIST_LIMIT) return { mode: 'plain', groups: [{ key: 'all', names }] };
        return { mode: 'list', groups: [{ key: 'shown', names: names.slice(0, LIST_SHOWN) }, { key: 'hidden', names: names.slice(LIST_SHOWN) }] };
    }

    // "<source>_to_<target>" where both are nodes of their own: {source, target}, else null.
    function translationModels(name, nodes) {
        for (let i = name.indexOf('_to_'); i !== -1; i = name.indexOf('_to_', i + 1)) {
            const source = name.slice(0, i), target = name.slice(i + 4);
            if (nodes && nodes[source] && nodes[target]) return { source, target };
        }
        return null;
    }

    // Inputs and Outputs tables of a translation node. Each side takes the folders of the model
    // it belongs to; a port that model does not have ends up in "Other".
    function translationTables(table, models, nodes, isOutput) {
        const side = (output) => {
            const model = output ? models.target : models.source;
            const folders = folderMap(nodes[model]) || {};
            const portName = (n) => (output ? n.replace(/_out$/, '') : n);
            const names = Object.keys(table.ports).filter((n) => isOutput(n) === output);
            const wanted = new Map(names.map((n) => [portName(n), n]));
            const folderOf = {};
            Object.keys(folders).forEach((p) => { if (wanted.has(p)) folderOf[wanted.get(p)] = folders[p]; });
            const ports = {};
            names.forEach((n) => { ports[n] = table.ports[n]; });
            return { title: output ? 'Outputs' : 'Inputs', model, folderOf, table: { ...table, ports, outputs: output ? names : [] } };
        };
        return [side(false), side(true)];
    }

    // `count` tabs over `rows` rows, in order, sizes differing by at most one: 11 over 2 is 6 + 5.
    function splitRows(count, rows) {
        const n = Math.max(1, Math.min(rows, count));
        return Array.from({ length: n }, (_, i) => Math.floor(count / n) + (i < count % n ? 1 : 0));
    }
    // The fewest rows where every tab, as wide as its row's others, holds its label on one line.
    function fitRows(widths, available) {
        for (let rows = 1; rows < widths.length; rows++) {
            let at = 0;
            const fits = splitRows(widths.length, rows).every((size) => {
                const widest = Math.max(...widths.slice(at, at + size));
                at += size;
                return widest * size <= available;
            });
            if (fits) return rows;
        }
        return Math.max(1, widths.length);
    }

    root.MtlxDocsPortGroups = { folderMap, groupPorts, portView, translationModels, translationTables, splitRows, fitRows, LIST_LIMIT, LIST_SHOWN };
})(typeof window !== 'undefined' ? window : globalThis);
