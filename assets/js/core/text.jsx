/**
 * Text and CSV helpers shared by every module: escaping for generated HTML, and reading and
 * writing CSV (RFC 4180: quoted fields, doubled quotes, newlines in quotes).
 *
 * parseCsv guesses the separator from the first line only, and only between comma and semicolon.
 * It does not interpret numbers or dates: every value stays text. No DOM or Three.js here.
 */

const escHtml = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** One CSV field: empty for null, quoted when it holds a separator, quote or newline. */
function csvCellPlain(v) {
  const s = v == null ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function parseCsv(text) {
  const rows = [];
  let row = [], field = '', i = 0, quoted = false;
  const s = String(text).replace(/^﻿/, '');
  const sep = (() => { const first = s.split(/\r?\n/)[0] || ''; return (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : ','; })();
  while (i < s.length) {
    const c = s[i];
    if (quoted) {
      if (c === '"' && s[i + 1] === '"') { field += '"'; i += 2; continue; }
      if (c === '"') { quoted = false; i++; continue; }
      field += c; i++; continue;
    }
    if (c === '"') { quoted = true; i++; continue; }
    if (c === sep) { row.push(field); field = ''; i++; continue; }
    if (c === '\r') { i++; continue; }
    if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; continue; }
    field += c; i++;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(x => String(x).trim() !== ''));
}

/** CSV rows → objects keyed by normalised header (lower case, no spaces or units). */
function csvObjects(text) {
  const rows = parseCsv(text);
  if (!rows.length) return { headers: [], records: [] };
  const headers = rows[0].map(h => String(h).trim().toLowerCase().replace(/\s*\(.*?\)\s*/g, '').replace(/[\s-]+/g, '_'));
  return { headers, records: rows.slice(1).map((r, n) => ({ line: n + 2, data: Object.fromEntries(headers.map((h, k) => [h, r[k] != null ? String(r[k]).trim() : ''])) })) };
}

Object.assign(window, { escHtml, csvCellPlain, parseCsv, csvObjects });
