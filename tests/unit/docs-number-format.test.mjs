// js/docs/number-format.js: display-only shortening of numeric values on node pages.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, 'js', 'docs', 'number-format.js'), 'utf8'), { window });
const N = window.MtlxDocsNumbers;

test('single values: round to 3 decimals, then trim trailing zeros', () => {
  const cases = {
    '0.2722287': '0.272', '0.5': '0.5', '0.25': '0.25', '0.125': '0.125', '0.1250001': '0.125',
    '-0.2722287': '-0.272', '-0.0001': '-1e-4', '-0.00001': '-1e-5', '0.0004999': '4.999e-4', '0.9999': '1',
    '1': '1', '100': '100', '-3': '-3', '1.0': '1.0', '0.0': '0.0', '0.0000': '0', '-0.0000': '0', '2.50000': '2.5',
    '1e-05': '1e-05', '1.5e3': '1.5e3', '1.234567e-05': '1.235e-5', '-2.7182818e+02': '-271.828', '1.23456e10': '1.235e10',
    '0.00001234': '1.234e-5', 'abc': 'abc', '': '',
  };
  for (const [input, want] of Object.entries(cases)) assert.equal(N.formatNumber(input), want, input);
});

test('values inside text: vectors, colours, matrices and ranges; versions and identifiers untouched', () => {
  assert.equal(N.formatNumbersInText('0.2722287, 0.5, 1'), '0.272, 0.5, 1');
  assert.equal(N.formatNumbersInText('0.18, 0.18, 0.18, 1.0'), '0.18, 0.18, 0.18, 1.0');
  assert.equal(N.formatNumbersInText('1.0, 0.0, 0.0, 0.0, 0.0, 0.70710678, -0.70710678, 0.0'), '1.0, 0.0, 0.0, 0.0, 0.0, 0.707, -0.707, 0.0');
  assert.equal(N.formatNumbersInText('UI range [-0.33333, 1.66666]'), 'UI range [-0.333, 1.667]');
  assert.equal(N.formatNumbersInText('Nodedef version 1.1.1'), 'Nodedef version 1.1.1');
  assert.equal(N.formatNumbersInText('in1.12345 x2.12345 ND_a_1.5000'), 'in1.12345 x2.12345 ND_a_1.5000');
  assert.equal(N.formatNumbersInText(undefined), undefined);
});

test('the full value is the tooltip only when something was shortened', () => {
  assert.equal(N.fullTitle('0.2722287, 1'), '0.2722287, 1');
  assert.equal(N.fullTitle('0.5, 1'), undefined);
  assert.equal(N.fullTitle(undefined), undefined);
});
