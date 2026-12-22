// CSV reading and writing: quotes, separators, line breaks inside quotes.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore } from './_load.mjs';

const W = loadCore();

test('parseCsv reads quoted fields, semicolons and line breaks inside quotes', () => {
  assert.deepEqual(W.parseCsv('a,b\n"x, y","he said ""hi"""\n'), [['a', 'b'], ['x, y', 'he said "hi"']]);
  assert.deepEqual(W.parseCsv('a;b\r\n1;2'), [['a', 'b'], ['1', '2']]);
  assert.deepEqual(W.parseCsv('a,b\n"two\nlines",2'), [['a', 'b'], ['two\nlines', '2']]);
});

test('csvCellPlain output is read back unchanged', () => {
  for (const v of ['plain', 'a,b', 'say "hi"', 'two\nlines']) {
    assert.deepEqual(W.parseCsv(`h,k\n${W.csvCellPlain(v)},z`)[1], [v, 'z']);
  }
});
