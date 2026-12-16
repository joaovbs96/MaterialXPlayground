// tests/embed/lib/graph-fixtures.mjs: generated Graph Editor documents, so perf
// checks need no committed assets. CLI: node tests/embed/lib/graph-fixtures.mjs 500 > out.mtlx
import { pathToFileURL } from 'node:url';

// N color3 multiply nodes wired as a binary tree (node i reads node (i-1)/2), on a
// grid with authored xpos/ypos so the layout is fixed, ending in an unlit material.
export function makeTreeDoc(n, { withPos = true } = {}) {
  const cols = Math.ceil(Math.sqrt(n));
  let s = '<?xml version="1.0"?>\n<materialx version="1.39">\n';
  for (let i = 0; i < n; i++) {
    const pos = withPos ? ` xpos="${((i % cols) * 1.2).toFixed(1)}" ypos="${(Math.floor(i / cols) * 0.8).toFixed(1)}"` : '';
    const in1 = i > 0 ? `nodename="n${Math.floor((i - 1) / 2)}"` : 'value="0.5, 0.2, 0.1"';
    s += `  <multiply name="n${i}" type="color3"${pos}>\n`
      + `    <input name="in1" type="color3" ${in1} />\n`
      + '    <input name="in2" type="float" value="0.9" />\n'
      + '  </multiply>\n';
  }
  const tail = withPos ? ` xpos="${(cols * 1.2).toFixed(1)}" ypos="0"` : '';
  s += `  <surface_unlit name="srf" type="surfaceshader"${tail}>\n    <input name="emission_color" type="color3" nodename="n${n - 1}" />\n  </surface_unlit>\n`;
  s += '  <surfacematerial name="mat" type="material">\n    <input name="surfaceshader" type="surfaceshader" nodename="srf" />\n  </surfacematerial>\n';
  s += '</materialx>\n';
  return s;
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const n = Number(process.argv[2] || 500);
  if (!Number.isInteger(n) || n < 1) throw new Error('usage: node tests/embed/lib/graph-fixtures.mjs <nodeCount>');
  process.stdout.write(makeTreeDoc(n));
}
