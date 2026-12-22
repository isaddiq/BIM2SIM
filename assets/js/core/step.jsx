/**
 * Minimal STEP (ISO 10303-21) text reader: entity arguments by position, for any IFC schema.
 *
 * web-ifc covers geometry and the IFC4 entities. The schedule import and the IFC write-back also
 * need IFC2x3-only entities (IfcScheduleTimeControl, IfcDateAndTime) and the exact text of the
 * file, so they read it here.
 *
 *   const s = stepReader(text);  s.ids('IFCTASK') → [12, 15];  s.args(12) → ['3x…', {ref: 5}, …]
 *
 * Arguments become: string, number, null ($ and *), { ref }, { enum }, { typed, value }, array.
 * It does not check the schema and does not follow references by itself. No DOM here.
 */

const X2 = (hex) => (hex.match(/.{4}/g) || []).map(h => String.fromCharCode(parseInt(h, 16))).join('');

/** STEP string body → text: doubled quotes, \X2\…\X0\, \X\hh and \S\c escapes. */
function decodeStepString(s) {
  return s.replace(/''/g, "'")
    .replace(/\\X2\\([0-9A-Fa-f]+)\\X0\\/g, (_, h) => X2(h))
    .replace(/\\X4\\([0-9A-Fa-f]+)\\X0\\/g, (_, h) => (h.match(/.{8}/g) || []).map(c => String.fromCodePoint(parseInt(c, 16))).join(''))
    .replace(/\\X\\([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\S\\(.)/g, (_, c) => String.fromCharCode(c.charCodeAt(0) + 128))
    .replace(/\\\\/g, '\\');
}

/** Text → quoted STEP string; characters outside printable ASCII become \X2\ escapes. */
function encodeStepString(text) {
  const body = String(text).replace(/\\/g, '\\\\').replace(/'/g, "''")
    .replace(/[^\x20-\x7e]+/g, run => `\\X2\\${[...Array(run.length)].map((_, i) => run.charCodeAt(i).toString(16).toUpperCase().padStart(4, '0')).join('')}\\X0\\`);
  return `'${body}'`;
}

function parseStepArgs(text, start) {
  let i = start;
  const ws = () => { while (i < text.length && /\s/.test(text[i])) i++; };
  const list = () => {
    const out = [];
    i++; // opening bracket
    for (;;) {
      ws();
      if (text[i] === ')') { i++; return out; }
      if (text[i] === ',') { i++; continue; }
      if (i >= text.length) throw new Error('Unterminated STEP entity');
      out.push(item());
    }
  };
  const item = () => {
    const c = text[i];
    if (c === "'") {
      let j = i + 1;
      for (;;) {
        j = text.indexOf("'", j);
        if (j < 0) throw new Error('Unterminated STEP string');
        if (text[j + 1] === "'") { j += 2; continue; }
        break;
      }
      const s = text.slice(i + 1, j);
      i = j + 1;
      return decodeStepString(s);
    }
    if (c === '$' || c === '*') { i++; return null; }
    if (c === '(') return list();
    if (c === '#') { const m = /^#\s*(\d+)/.exec(text.slice(i, i + 24)); i += m[0].length; return { ref: Number(m[1]) }; }
    if (c === '.' && /[A-Z_]/i.test(text[i + 1])) { const j = text.indexOf('.', i + 1); const e = text.slice(i + 1, j); i = j + 1; return { enum: e }; }
    if (/[A-Z]/i.test(c)) {
      const m = /^[A-Z0-9_]+/i.exec(text.slice(i, i + 80));
      i += m[0].length;
      ws();
      const v = list();
      return { typed: m[0].toUpperCase(), value: v[0] };
    }
    const m = /^[-+0-9.eE"]+/.exec(text.slice(i, i + 60));
    if (!m) throw new Error(`Unexpected "${c}" in a STEP entity`);
    i += m[0].length;
    return Number(m[0]);
  };
  return list();
}

function stepReader(text) {
  const at = new Map();
  const byType = new Map();
  // Quoted text and comments are matched first, so an entity written inside them is not read.
  const re = /'(?:[^']|'')*'|\/\*[\s\S]*?\*\/|#(\d+)\s*=\s*([A-Z][A-Z0-9_]*)\s*\(/gi;
  let m;
  let maxId = 0;
  while ((m = re.exec(text))) {
    if (m[1] == null) continue;
    const id = Number(m[1]);
    const type = m[2].toUpperCase();
    at.set(id, { type, pos: re.lastIndex - 1 });
    if (!byType.has(type)) byType.set(type, []);
    byType.get(type).push(id);
    if (id > maxId) maxId = id;
  }
  const schema = (/FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/i.exec(text.slice(0, 20000)) || [])[1] || '';
  return {
    schema: schema.toUpperCase(),
    maxId,
    ids: (type) => byType.get(type.toUpperCase()) || [],
    typeOf: (id) => (at.has(id) ? at.get(id).type : null),
    args: (id) => { const e = at.get(id); return e ? parseStepArgs(text, e.pos) : null; },
  };
}

const stepRef = (v) => (v && typeof v === 'object' && v.ref != null ? v.ref : null);
const stepRefs = (v) => (Array.isArray(v) ? v.map(stepRef).filter(x => x != null) : stepRef(v) != null ? [stepRef(v)] : []);
const stepValue = (v) => (v && typeof v === 'object' && 'typed' in v ? v.value : v && typeof v === 'object' && 'enum' in v ? v.enum : v);
/** File bytes → text: UTF-8, or Latin-1 when the bytes are not valid UTF-8. */
function stepText(bytes) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { return new TextDecoder('latin1').decode(bytes); }
}

Object.assign(window, { stepReader, stepRef, stepRefs, stepValue, stepText, encodeStepString, decodeStepString });
