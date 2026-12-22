// js/docs/translation-graph.js: the graph excerpt of one translated output, on a synthetic
// graph and on the library translation graphs against js/gen/nodelib-translations.json.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (...parts) => fs.readFileSync(path.join(ROOT, ...parts), 'utf8');
const window = {};
vm.runInNewContext(read('js', 'docs', 'translation-graph.js'), { window });
const G = window.MtlxDocsTranslationGraph;
const xo = createRequire(import.meta.url)('../../vendor/xml-parser-xo/index.js');
const parseXml = xo.default || xo;

// Nodegraph children as the docs page passes them: refs and interface names of the element and its inputs.
const kids = (el) => (el.children || []).filter((c) => c.type === 'Element');
const elementsOf = (graph) => kids(graph).filter((c) => c.name !== 'input').map((c) => {
    const all = [c, ...kids(c).filter((i) => i.name === 'input')];
    return {
        name: c.attributes.name,
        refs: all.map((x) => x.attributes.nodename).filter(Boolean),
        ifaces: all.map((x) => x.attributes.interfacename).filter(Boolean),
    };
});

test('keeps the output and what feeds it, interface names in first use order', () => {
    const els = [
        { name: 'a', refs: [], ifaces: ['x', 'y'] },
        { name: 'b', refs: ['a'], ifaces: ['z', 'x'] },
        { name: 'c', refs: [], ifaces: ['w'] },
        { name: 'p_out', refs: ['b'], ifaces: [] },
        { name: 'q_out', refs: ['c'], ifaces: [] },
    ];
    const r = G.upstream(els, 'p_out');
    assert.deepEqual([...r.keep].sort(), ['a', 'b', 'p_out']);
    assert.deepEqual(Array.from(r.ifaces), ['x', 'y', 'z']);
    assert.equal(G.stepCount(els, 'p_out'), 2);
    assert.equal(G.stepCount(els, 'missing'), 0);
});

test('step counts match the committed translation tables', () => {
    const data = JSON.parse(read('js', 'gen', 'nodelib-translations.json'));
    let checked = 0;
    for (const t of Object.values(data.translations)) {
        const doc = parseXml(read(...t.file.split('/')));
        const graph = kids(doc.root).find((c) => c.name === 'nodegraph' && c.attributes.name === t.graph);
        assert.ok(graph, t.graph);
        const els = elementsOf(graph);
        for (const r of t.rows.filter((x) => x.how === 'computed')) {
            assert.equal(G.stepCount(els, r.target + '_out'), r.steps, t.node + ' ' + r.target);
            checked++;
        }
    }
    assert.ok(checked > 20);
    const ops = data.translations.open_pbr_surface_to_standard_surface.rows;
    assert.equal(ops.find((r) => r.target === 'base_color').steps, 19);
    assert.equal(ops.find((r) => r.target === 'subsurface_color').steps, 19);
});
