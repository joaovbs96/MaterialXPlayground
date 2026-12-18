// js/graph/keymap.js: the Graph Editor's one keymap table. It drives the stage keydown dispatcher in
// graph-app.jsx, the help dialog rows and the menu shortcut hints. Plain JS (no JSX), so tests/unit
// can eval it in Node. Adding a shortcut = one row here plus one entry in graph-app's command map.

// Help sections, in display order.
const GRAPH_KEY_GROUPS = [
    { id: 'select', title: 'Selection' },
    { id: 'view', title: 'Canvas and view' },
    { id: 'edit', title: 'Nodes and wires' },
    { id: 'graph', title: 'Nodegraphs' },
    { id: 'backdrop', title: 'Backdrops' },
    { id: 'doc', title: 'Document' },
    { id: 'search', title: 'Search and dialogs' },
    { id: 'slx', title: 'ShadingLanguageX code' },
];

// Binding { key, mod (Ctrl or Cmd), shift, alt }: each modifier true, false (default) or 'any'. Rows with cmd
// dispatch; prevent: always, ready (once the command's check passes), handled (if it returns true), never.
// gesture rows document mouse input ({Mod}, {Alt} become platform names); hosts: web, vscode, electron.
const GRAPH_KEYMAP = [
    // Selection
    { id: 'click', group: 'select', gesture: 'Click', desc: 'Select a node, open its parameters and preview it' },
    { id: 'shiftClick', group: 'select', gesture: 'Shift + Click', desc: 'Add a node to the selection' },
    { id: 'modClick', group: 'select', gesture: '{Mod} + Click', desc: 'Remove a node from the selection' },
    { id: 'boxSelect', group: 'select', gesture: 'Drag on empty canvas', desc: 'Box-select every node inside the marquee' },
    { id: 'clickEdge', group: 'select', gesture: 'Click a wire', desc: 'Select it (Delete then disconnects it)' },
    { id: 'clickEmpty', group: 'select', gesture: 'Click empty canvas', desc: 'Clear the selection' },
    { id: 'selectChain', group: 'select', gesture: 'Right-click a node', desc: 'Select upstream or Select downstream: the whole chain of nodes feeding, or fed by, the node in this graph (hold Shift to add to the selection; the sidebar has the same two buttons)' },

    // Canvas and view
    { id: 'frameSel', group: 'view', keys: [{ key: 'f' }], cmd: 'frameSel', prevent: 'ready', desc: 'Frame the selected nodes or backdrops in view (the whole graph when nothing is selected)' },
    { id: 'fitAll', group: 'view', keys: [{ key: 'f', shift: true }], cmd: 'fitAll', prevent: 'ready', desc: 'Fit the whole graph in view' },
    { id: 'pan', group: 'view', gesture: 'Middle-drag', desc: 'Pan the canvas' },
    { id: 'toggleList', group: 'view', keys: [{ key: 'l' }], cmd: 'toggleList', prevent: 'always', desc: 'Show or hide the node list sidebar' },
    { id: 'toggleThumbs', group: 'view', keys: [{ key: 'v' }], cmd: 'toggleThumbs', prevent: 'handled', desc: 'Show or hide the thumbnails of the selected nodes' },
    { id: 'contextMenu', group: 'view', gesture: 'Right-click', desc: 'Context menu for the node, selection, wire or empty canvas under the cursor' },

    // Nodes and wires
    { id: 'addNode', group: 'edit', keys: [{ key: 'Tab' }], cmd: 'addNode', prevent: 'ready', desc: 'Open the add-node search (inside a nodegraph also interface inputs and outputs; at the root also a new node definition or ShadingLanguageX node)' },
    { id: 'moveNode', group: 'edit', gesture: 'Drag a node', desc: 'Move it' },
    { id: 'insertOnWire', group: 'edit', gesture: 'Drag a node onto a wire', desc: 'Insert it into the wire: the wire lights up while the node is over it, and the drop feeds the node from the old source and the old input from the node. Only for a node with no wires yet and an input and output of the wire\'s type; one undo step ({Alt}: just move it)' },
    { id: 'shiftDrag', group: 'edit', gesture: 'Shift + Drag a node', desc: 'Duplicate the node, or the selection, and drop the copies where you release' },
    { id: 'duplicate', group: 'edit', keys: [{ key: 'd', shift: true }], cmd: 'duplicate', prevent: 'handled', desc: 'Duplicate the selection next to it' },
    { id: 'copy', group: 'edit', keys: [{ key: 'c', mod: true }], cmd: 'copy', prevent: 'never', desc: 'Copy the selected nodes' },
    { id: 'paste', group: 'edit', keys: [{ key: 'v', mod: true }], cmd: 'paste', prevent: 'never', desc: 'Paste the copied nodes' },
    { id: 'delete', group: 'edit', keys: [{ key: 'Delete', mod: 'any', shift: 'any', alt: 'any' }], cmd: 'deleteSel', prevent: 'handled', desc: 'Delete the selected nodes and disconnect the selected wires' },
    { id: 'arrange', group: 'edit', gesture: 'Edit or right-click menu, Align / Distribute', desc: 'Line up two or more selected nodes on an edge or centre line, or space three or more with equal gaps inside their bounds. Backdrops stay put; a node moved fully into or out of a backdrop joins or leaves it, as when dragged, and the backdrop flashes. One undo step' },
    { id: 'autoLayout', group: 'edit', keys: [{ key: 'a' }], cmd: 'autoLayout', prevent: 'always', desc: 'Re-run the automatic layout once' },
    { id: 'renameNode', group: 'edit', gesture: 'Double-click a node name', desc: 'Rename the node' },
    { id: 'connect', group: 'edit', gesture: 'Drag between ports', desc: 'Connect an output to an input' },
    { id: 'disconnect', group: 'edit', gesture: 'Drag a wire end off', desc: 'Disconnect it' },
    { id: 'portSearch', group: 'edit', gesture: 'Double-click a port', desc: 'Open the add-node search filtered to compatible nodes and wire the connection' },
    { id: 'wireToCanvas', group: 'edit', gesture: 'Drag a wire to empty canvas', desc: 'Same filtered add-node search, placed at the drop point' },
    { id: 'wireToNode', group: 'edit', gesture: 'Drag a wire onto a node', desc: 'Pick a compatible port on that node to connect to' },
    { id: 'defaultInputs', group: 'edit', gesture: '+ / − badge on a node', desc: "Show or hide that node's default-valued inputs" },
    { id: 'dropFiles', group: 'edit', gesture: 'Drag and drop files', desc: 'Import a .mtlx, .zip or companion files anywhere on the page', hosts: ['web', 'electron'] },

    // Nodegraphs
    { id: 'enterGraph', group: 'graph', gesture: 'Double-click a nodegraph', desc: 'Open (enter) its scope, or click its open ⏎ chip' },
    { id: 'openImpl', group: 'graph', gesture: 'Double-click a definition card', desc: 'Open its implementation graph; the sidebar edits the nodedef interface' },
    { id: 'goUp', group: 'graph', keys: [{ key: 'Backspace', mod: 'any', shift: 'any', alt: 'any' }], cmd: 'goUp', prevent: 'always', desc: 'Leave the current nodegraph (step up to its parent or the document root)' },
    { id: 'group', group: 'graph', keys: [{ key: 'g', mod: true }], cmd: 'group', prevent: 'always', desc: 'Group the selected nodes into a nodegraph (needs a multi-selection)' },
    { id: 'ungroup', group: 'graph', keys: [{ key: 'g', mod: true, shift: true }], cmd: 'ungroup', prevent: 'always', desc: 'Ungroup the selected nodegraph (dissolve it, keeping connections)' },

    // Backdrops
    { id: 'bdAdd', group: 'backdrop', keys: [{ key: 'b', mod: true }], cmd: 'bdAdd', prevent: 'always', desc: 'Add a backdrop around the selected nodes, or an empty one at the cursor (the title is editable at once)' },
    { id: 'bdRemove', group: 'backdrop', keys: [{ key: 'b', mod: true, shift: true }], cmd: 'bdRemove', prevent: 'always', desc: 'Remove the selected backdrop, or the backdrops holding the selected nodes, keeping the nodes' },
    { id: 'bdRename', group: 'backdrop', keys: [{ key: 'F2' }], cmd: 'bdRename', prevent: 'ready', desc: 'Rename the selected backdrop' },
    { id: 'bdDeleteAll', group: 'backdrop', keys: [{ key: 'Delete', shift: true }], desc: 'With a backdrop selected: delete it together with its nodes' },
    { id: 'bdDrag', group: 'backdrop', gesture: 'Drag a backdrop header', desc: 'Move the backdrop with its nodes ({Alt}: the backdrop alone). A node dropped fully inside a backdrop joins it, fully outside leaves it' },
    { id: 'bdTitle', group: 'backdrop', gesture: 'Double-click a backdrop title', desc: 'Rename the backdrop' },
    { id: 'bdNote', group: 'backdrop', gesture: 'Double-click a backdrop body', desc: 'Edit its note' },
    { id: 'bdMinimized', group: 'backdrop', gesture: 'Double-click a minimized backdrop', desc: 'Expand it again' },
    { id: 'bdListExpand', group: 'backdrop', gesture: 'Double-click a node list row inside a minimized backdrop', desc: 'Expand the backdrop and frame the node (a click or a search pick only shows the backdrop)' },

    // Document
    { id: 'undo', group: 'doc', keys: [{ key: 'z', mod: true }], cmd: 'undo', prevent: 'always', desc: 'Undo the last document edit' },
    { id: 'redo', group: 'doc', keys: [{ key: 'z', mod: true, shift: true }, { key: 'y', mod: true, shift: 'any' }], cmd: 'redo', prevent: 'always', desc: 'Redo' },
    { id: 'save', group: 'doc', keys: [{ key: 's', mod: true }], desc: 'Save the document back to its file', hosts: ['vscode', 'electron'] },
    { id: 'saveAs', group: 'doc', keys: [{ key: 's', mod: true, shift: true }], desc: 'Save the document to a new file', hosts: ['electron'] },

    // Search and dialogs (owned by the pickers and dialogs themselves)
    { id: 'find', group: 'search', keys: [{ key: 'f', mod: true }], cmd: 'find', prevent: 'ready', desc: "Search the whole document from the node list (opened if hidden). Matches in other nodegraphs are grouped under their name; picking one opens that nodegraph and frames the node. In a text field or the code editor the browser's own find runs instead" },
    { id: 'escape', group: 'search', keys: [{ key: 'Escape' }], desc: 'Close the open search, picker or dialog (browsers also leave full screen)' },
    { id: 'pickerNav', group: 'search', gesture: '↑ ↓ / Enter', desc: 'Move through and choose in the add-node search and port pickers' },

    // ShadingLanguageX (owned by the code editor)
    { id: 'slxDocs', group: 'slx', gesture: '{Mod} + Click a function', desc: 'Open the documentation for an underlined standard library function', hosts: ['web', 'electron'] },
    { id: 'slxCompile', group: 'slx', keys: [{ key: 'Enter', mod: true }], desc: "Compile the code (the code panel's into the whole node graph, a ShadingLanguageX node's into its nodegraph; leaving a node's code compiles it too)", hosts: ['web', 'electron'] },
    { id: 'slxSuggest', group: 'slx', keys: [{ key: ' ', mod: true }], desc: 'Show suggestions (they also appear as you type; Enter or Tab inserts one)', hosts: ['web', 'electron'] },
    { id: 'slxHints', group: 'slx', keys: [{ key: ' ', mod: true, shift: true }], desc: 'Show parameter hints for the call around the cursor (Up and Down step through its signatures)', hosts: ['web', 'electron'] },
    { id: 'slxIndent', group: 'slx', gesture: 'Tab / Shift + Tab', desc: 'Indent or outdent (every selected line when several are selected)', hosts: ['web', 'electron'] },
];

const graphKeyHost = () => {
    if (typeof window === 'undefined') return 'web';
    if (window.__MTLX_VSCODE__) return 'vscode';
    if (window.__MTLX_ELECTRON__) return 'electron';
    return 'web';
};

const graphKeyIsMac = () => {
    if (typeof window !== 'undefined' && window.__MTLX_ELECTRON__ && window.__MTLX_PLATFORM__) return window.__MTLX_PLATFORM__ === 'darwin';
    if (typeof navigator === 'undefined') return false;
    return /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent || '');
};

const graphKeyForHost = (row, host) => !row.hosts || row.hosts.indexOf(host) !== -1;

const graphKeyNorm = (k) => (typeof k === 'string' && k.length === 1 ? k.toLowerCase() : k);

const graphModOk = (want, have) => want === 'any' || !!want === !!have;

const graphBindingMatch = (b, e) => graphKeyNorm(e.key) === graphKeyNorm(b.key)
    && graphModOk(b.mod, e.ctrlKey || e.metaKey) && graphModOk(b.shift, e.shiftKey) && graphModOk(b.alt, e.altKey);

// The dispatched row a keydown event triggers in this host, or null.
const graphKeyMatch = (e, host) => {
    const h = host || graphKeyHost();
    for (const row of GRAPH_KEYMAP) {
        if (!row.cmd || !row.keys || !graphKeyForHost(row, h)) continue;
        if (row.keys.some((b) => graphBindingMatch(b, e))) return row;
    }
    return null;
};

// True when a stage shortcut may run: never while typing in a field, and only with focus on the
// page body or inside the graph panel (header links and other views keep their keys).
const graphStageFocus = (e, panelEl) => {
    const t = e.target;
    const tag = ((t && t.tagName) || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return false;
    if (t && t.isContentEditable) return false;
    if (typeof document !== 'undefined' && t === document.body) return true;
    return !!(panelEl && typeof Node !== 'undefined' && t instanceof Node && panelEl.contains(t));
};

const GRAPH_KEY_NAMES = { ' ': 'Space', Escape: 'Esc', Delete: 'Delete', Backspace: 'Backspace', Tab: 'Tab', Enter: 'Enter' };
const GRAPH_KEY_SHORT = { Delete: 'Del' };

// both: keep the older "Ctrl/Cmd" wording off macOS (strings that always said so).
const graphModNames = (mac, both) => ({ mod: mac ? 'Cmd' : (both ? 'Ctrl/Cmd' : 'Ctrl'), alt: mac ? 'Option' : 'Alt' });

// The platform's name for the Ctrl/Cmd modifier. opts: { mac, both }.
const graphModLabel = (opts) => {
    const o = opts || {};
    return graphModNames(typeof o.mac === 'boolean' ? o.mac : graphKeyIsMac(), o.both).mod;
};

const graphBindingLabel = (b, opts) => {
    const o = opts || {};
    const names = graphModNames(o.mac, o.both);
    const parts = [];
    if (b.mod === true) parts.push(names.mod);
    if (b.shift === true) parts.push('Shift');
    if (b.alt === true) parts.push(names.alt);
    const k = b.key;
    parts.push((o.short && GRAPH_KEY_SHORT[k]) || GRAPH_KEY_NAMES[k] || (k.length === 1 ? k.toUpperCase() : k));
    return parts.join(o.short ? '+' : ' + ');
};

const graphGestureText = (s, mac) => {
    const names = graphModNames(mac);
    return String(s || '').replace(/\{Mod\}/g, names.mod).replace(/\{Alt\}/g, names.alt);
};

const graphKeyRow = (id) => GRAPH_KEYMAP.find((r) => r.id === id) || null;

// Help label for a row id: every binding, joined with "or". opts: { mac, short }.
const graphKeysLabel = (id, opts) => {
    const row = graphKeyRow(id);
    if (!row) return '';
    const mac = opts && typeof opts.mac === 'boolean' ? opts.mac : graphKeyIsMac();
    const o = Object.assign({}, opts, { mac });
    if (row.keys) return row.keys.map((b) => graphBindingLabel(b, o)).join(' or ');
    return graphGestureText(row.gesture, mac);
};

// Short menu hint for a row id (first binding only), e.g. "Ctrl+Shift+Z" or "Cmd+Shift+Z".
const graphMenuKeys = (id, opts) => {
    const row = graphKeyRow(id);
    if (!row || !row.keys) return '';
    const mac = opts && typeof opts.mac === 'boolean' ? opts.mac : graphKeyIsMac();
    return graphBindingLabel(row.keys[0], { mac, short: true, both: !!(opts && opts.both) });
};

// Help sections for a host: [{ id, title, rows: [{ id, keys, desc }] }], empty sections dropped.
const graphHelpSections = (opts) => {
    const o = opts || {};
    const host = o.host || graphKeyHost();
    const mac = typeof o.mac === 'boolean' ? o.mac : graphKeyIsMac();
    return GRAPH_KEY_GROUPS.map((g) => ({
        id: g.id, title: g.title,
        rows: GRAPH_KEYMAP.filter((r) => r.group === g.id && graphKeyForHost(r, host)).map((r) => ({
            id: r.id, keys: graphKeysLabel(r.id, { mac }), desc: graphGestureText(r.desc, mac),
        })),
    })).filter((g) => g.rows.length);
};

if (typeof window !== 'undefined') {
    Object.assign(window, {
        GRAPH_KEYMAP, GRAPH_KEY_GROUPS, graphKeyHost, graphKeyIsMac, graphKeyMatch, graphStageFocus,
        graphKeysLabel, graphMenuKeys, graphHelpSections, graphModLabel,
    });
}
