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
    '-0.2722287': '-0.272', '1': '1', '100': '100', '-3': '-3', '1.0': '1.0', '0.0': '0.0', '0.0000': '0', '-0.0000': '0', '2.50000': '2.5',
    // Below 0.01: three significant digits.
    '0.00328': '0.00328', '0.003281': '0.00328', '-0.0004999': '-0.0005', '0.00001234': '0.0000123', '-0.00001': '-0.00001',
    // A non-integer never reads as an integer.
    '0.9995': '0.9995', '2.9999': '2.9999', '0.99999999': '0.99999999', '100.00001': '100.00001', '1.0004': '1.0004', '1.2504': '1.25',
    '1e-05': '1e-05', '1.5e3': '1.5e3', '1.234567e-05': '0.0000123', '-2.7182818e+02': '-271.828', '1.23456e10': '1.23456e10', '1000000.00001': '1000000.00001', '1234567.8916': '1234567.892', '-2500000.12345': '-2500000.123',
    'abc': 'abc', '': '',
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
  // Distinct values stay distinct, so a range never collapses.
  assert.equal(N.formatNumbersInText('[0.99951, 1]'), '[0.9995, 1]');
  assert.equal(N.formatNumbersInText('[0.12341, 0.12349]'), '[0.1234, 0.1235]');
  assert.equal(N.formatNumbersInText('0.5000001, 0.5'), '0.5000001, 0.5');
  // Distinct by value, not text: 0.25 and 2.5e-1 are the same number, 0.12341 and 1.2349e-1 are not.
  assert.equal(N.formatNumbersInText('0.25001, 2.5e-1'), '0.25001, 2.5e-1');
  assert.equal(N.formatNumbersInText('[0.12341, 1.23499e-1]'), '[0.1234, 0.1235]');
  // URLs and DOIs pass through untouched.
  const refs = 'See https://doi.org/10.1145/1234.56789, doi:10.1016/0.12345 and 10.1145/3386569.3392481; www.ex.org/v1.23456';
  assert.equal(N.formatNumbersInText(refs), refs);
  assert.equal(N.formatNumbersInText('0.123456 https://x.org/0.123456'), '0.123 https://x.org/0.123456');
});

test('the full value is the tooltip only when something was shortened', () => {
  assert.equal(N.fullTitle('0.2722287, 1'), '0.2722287, 1');
  assert.equal(N.fullTitle('0.5, 1'), undefined);
  assert.equal(N.fullTitle(undefined), undefined);
});

test('numbers are found without lookbehind, as the lookbehind pattern found them', () => {
  const OLD = /(?<![\w.-])-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?(?![\w.])/g;
  const reference = (text) => text.replace(OLD, (m) => N.formatNumber(m, N.MAX_DECIMALS));
  const texts = ['0.2722287', '-0.2722287 at the start', 'a-0.2722287', 'x0.2722287', 'v1.0.2722287', '.2722287, -.2722287',
    '0.2722287,0.3333333;-0.4444444', '(0.2722287) [-0.1111111]', 'mx_0.2722287', '1e-5 2.5E+3 0.2722287e2', '-.5-0.2722287', ''];
  for (const t of texts) assert.equal(N.formatNumbersInText(t), reference(t), t);
});
