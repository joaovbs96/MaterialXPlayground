// The VS Code hover's output-port rule (nodeSignature.js, description
// prefix) must agree with the docs site's nodedef rule (outputPorts in
// js/gen/nodelib-index.json) on every spec port-table row.
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const nodeSignature = require('../../vscode_extension/src/nodeSignature.js');
const db = require('../../js/gen/nodelib.json');
const index = require('../../js/gen/nodelib-index.json');

test('prefix rule equals nodedef outputPorts membership on every spec row', () => {
  const mismatches = [];
  let rows = 0;
  for (const lib of Object.keys(db)) {
    for (const group of Object.keys(db[lib])) {
      for (const name of Object.keys(db[lib][group])) {
        const e = index.nodes[name];
        const home = (e && e.homes && e.homes[lib] && e.homes[lib][group]) || e;
        assert.ok(home && Array.isArray(home.outputPorts), `${lib}/${group}/${name} has outputPorts`);
        for (const table of db[lib][group][name].port_tables || []) {
          for (const [port, row] of Object.entries(table.ports || {})) {
            rows++;
            if (nodeSignature.isOutputPort(port, row) !== home.outputPorts.includes(port)) {
              mismatches.push(`${lib}/${group}/${name}.${port}`);
            }
          }
        }
      }
    }
  }
  assert.ok(rows > 500, `scanned ${rows} rows`);
  assert.deepEqual(mismatches, []);
});
