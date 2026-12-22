/**
 * Geometry of the Gantt chart, shared by the chart on screen (ui/ganttui.jsx) and its image
 * export: time columns, days off, link arrows, and the chart as an SVG document.
 *
 * x is measured in calendar days since the project start, so weekends and holidays have width and
 * a working day fills its whole column. The SVG uses fixed light colours and system fonts, and
 * text is cut by an estimated width, not a measured one. No DOM here.
 */

const GANTT_ZOOM = { day: { label: 'Day', px: 26 }, week: { label: 'Week', px: 8 }, month: { label: 'Month', px: 2.4 } };
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

function isoWeek(ms) {
  const d = new Date(ms);
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const y0 = Date.UTC(d.getUTCFullYear(), 0, 1);
  return Math.ceil(((d - y0) / DAY_MS + 1) / 7);
}

/** Calendar days the chart covers: from a few days before 0 to a margin after the last finish or actual date. */
function ganttSpan(schedule, plan, { before = 3, after = 10 } = {}) {
  let to = plan.total ? plan.cal.toCalendar(plan.total, true) : 7, from = 0;
  const day = (iso) => (dateMs(iso) - dateMs(plan.cal.origin)) / DAY_MS;
  schedule.activities.forEach(a => { [a.actualStart, a.actualFinish].forEach(x => { if (x) { from = Math.min(from, day(x.value)); to = Math.max(to, day(x.value) + 1); } }); });
  return { from: Math.floor(from) - before, to: Math.ceil(to) + after };
}

/** Header cells for a zoom: { top: [{ x0, x1, label }], bottom: […] } in calendar days. */
function timeHeader(origin, from, to, zoom) {
  const base = dateMs(origin);
  const at = (d) => new Date(base + d * DAY_MS);
  const cells = (key, label) => {
    const out = [];
    for (let d = from; d < to; d++) {
      const k = key(at(d));
      const last = out[out.length - 1];
      if (last && last.k === k) last.x1 = d + 1; else out.push({ k, x0: d, x1: d + 1, label: label(at(d)) });
    }
    return out;
  };
  const month = (long) => cells(d => `${d.getUTCFullYear()}-${d.getUTCMonth()}`, d => (long ? `${MONTH_NAMES[d.getUTCMonth()]} ${d.getUTCFullYear()}` : MONTH_NAMES[d.getUTCMonth()].slice(0, 3)));
  if (zoom === 'day') return { top: month(true), bottom: cells(d => +d, d => String(d.getUTCDate())) };
  if (zoom === 'week') return { top: month(true), bottom: cells(d => Math.floor((+d / DAY_MS + 3) / 7), d => `W${isoWeek(+d)}`) };
  return { top: cells(d => d.getUTCFullYear(), d => String(d.getUTCFullYear())), bottom: month(false) };
}

/** Runs of days off, in calendar days. */
function daysOff(cal, from, to) {
  const base = dateMs(cal.origin);
  const out = [];
  for (let d = from; d < to; d++) {
    if (cal.isWorking(isoDate(base + d * DAY_MS))) continue;
    const last = out[out.length - 1];
    if (last && last[1] === d) last[1] = d + 1; else out.push([d, d + 1]);
  }
  return out;
}

/** Bar ends of an activity in calendar days. A milestone has no length. */
function barSpan(cal, row) {
  const a = cal.toCalendar(row.es);
  return [a, row.days > 0 ? cal.toCalendar(row.ef, true) : a];
}

/** Orthogonal arrow between two bars, all in pixels. Bars are { x0, x1, y } with y at the middle. */
function linkPath(type, a, b, gap = 7) {
  const fromEnd = type[0] === 'F', toStart = type[1] === 'S';
  const x1 = fromEnd ? a.x1 : a.x0, x2 = toStart ? b.x0 : b.x1;
  const out = x1 + (fromEnd ? gap : -gap), into = x2 + (toStart ? -gap : gap);
  const tip = `M${x2 + (toStart ? -5 : 5)} ${b.y - 3.5}L${x2} ${b.y}L${x2 + (toStart ? -5 : 5)} ${b.y + 3.5}`;
  if (toStart ? out <= into : out >= into) return { line: `M${x1} ${a.y}H${fromEnd === toStart ? out : into}V${b.y}H${x2}`, tip };
  if (fromEnd !== toStart) { const x = fromEnd ? Math.max(out, into) : Math.min(out, into); return { line: `M${x1} ${a.y}H${x}V${b.y}H${x2}`, tip }; }
  const mid = b.y + (b.y > a.y ? -13 : 13);
  return { line: `M${x1} ${a.y}H${out}V${mid}H${into}V${b.y}H${x2}`, tip };
}

const cutText = (s, px, size = 11) => { const n = Math.floor(px / (size * 0.56)); const t = String(s); return t.length <= n ? t : n > 1 ? `${t.slice(0, n - 1)}…` : ''; };
/** Dark or white text on a colour, whichever has more contrast. */
function inkOn(hex) {
  const [r, g, b] = [1, 3, 5].map(i => { const v = parseInt(hex.slice(i, i + 2), 16) / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b > 0.3 ? '#1b1b1b' : '#ffffff';
}

/**
 * The chart as an SVG document (string).
 * options: { title, zoom ('fit' or a zoom id), width (for 'fit'), links, critical, costs, collapsed (Set of
 *            group keys), rows: [from, to] for a page, cursor (offset), columns, legend }
 */
function ganttSvg(schedule, plan, options = {}) {
  const o = { title: schedule.name, zoom: 'fit', width: 1600, links: true, critical: true, costs: null, collapsed: null, rows: null, cursor: null, legend: true, subtitle: null, ...options };
  const all = visibleRows(wbsRows(schedule, plan), o.collapsed);
  const rows = o.rows ? all.slice(...o.rows) : all;
  const span = ganttSpan(schedule, plan);
  const days = span.to - span.from;
  const cols = [['No.', 38], ['Activity', 250], ['Days', 42], ['Start', 74], ['Finish', 74], ...(o.costs ? [['Cost', 84]] : [])];
  const tableW = cols.reduce((n, c) => n + c[1], 0);
  const px = o.zoom === 'fit' ? Math.max(0.4, (o.width - tableW - 24) / days) : GANTT_ZOOM[o.zoom].px;
  const zoom = o.zoom !== 'fit' ? o.zoom : px >= 13 ? 'day' : px >= 3.2 ? 'week' : 'month';
  const ROW = 22, HEAD = 40, TOP = 58, L = 12, X = L + tableW;
  const W = Math.round(X + days * px + 12), bodyH = rows.length * ROW, H = TOP + HEAD + bodyH + (o.legend ? 40 : 12);
  const x = (d) => +(X + (d - span.from) * px).toFixed(2);
  const y0 = TOP + HEAD;
  const out = [];
  const text = (tx, ty, s, attrs = '') => out.push(`<text x="${tx}" y="${ty}" ${attrs}>${xmlEsc(s)}</text>`);
  text(L, 24, o.title, 'font-size="17" font-weight="600"');
  text(L, 43, o.subtitle || `${plan.start} to ${plan.finish}, ${Number(plan.total.toFixed(1))} working days, ${plural2(schedule.activities.length, 'activity', 'activities')}`, 'fill="#6b6b6b"');
  out.push(`<rect x="${L}" y="${TOP}" width="${W - 2 * L}" height="${HEAD}" fill="#f5f5f5"/>`);
  daysOff(plan.cal, span.from, span.to).forEach(([a, b]) => { if (px * (b - a) >= 0.8) out.push(`<rect x="${x(a)}" y="${y0}" width="${((b - a) * px).toFixed(2)}" height="${bodyH}" fill="#f1f1f1"/>`); });
  const head = timeHeader(plan.cal.origin, span.from, span.to, zoom);
  const cell = (c, ty, h) => { out.push(`<path d="M${x(c.x0)} ${ty}v${h}" stroke="#d9d9d9"/>`); const w = (c.x1 - c.x0) * px; if (w > (c.label.length + 0.6) * 5.6) text(x(c.x0) + 4, ty + 14, c.label, 'fill="#404040"'); };
  head.top.forEach(c => cell(c, TOP, HEAD / 2));
  head.bottom.forEach(c => cell(c, TOP + HEAD / 2, HEAD / 2));
  let cx = L;
  cols.forEach(([label, w]) => { text(label === 'Days' || label === 'Cost' ? cx + w - 6 : cx + 4, TOP + 25, label, `font-weight="600"${label === 'Days' || label === 'Cost' ? ' text-anchor="end"' : ''}`); cx += w; });
  const pos = new Map();
  rows.forEach((r, i) => {
    const y = y0 + i * ROW;
    out.push(`<path d="M${L} ${y + ROW}H${W - L}" stroke="#ececec"/>`);
    const group = r.kind === 'group';
    const label = group ? `${r.label} (${r.count})` : r.act.name;
    const v = group ? { days: null, start: r.es == null ? '' : plan.cal.startDate(r.es), finish: r.es == null ? '' : plan.cal.finishDate(Math.max(r.ef, 1e-3)) } : r.row;
    if (!group) text(L + 4, y + 15, cutText(r.act.code, 32), 'fill="#6b6b6b"');
    text(L + 42 + r.level * 10, y + 15, cutText(label, 244 - r.level * 10), group ? 'font-weight="600"' : '');
    if (!group) text(L + 326, y + 15, r.act.milestone ? '' : String(Number(r.row.days.toFixed(2))), 'text-anchor="end"');
    text(L + 334, y + 15, v.start || '', 'font-size="10.5"');
    text(L + 408, y + 15, v.finish || '', 'font-size="10.5"');
    if (o.costs) {
      const c = group ? r.ids.reduce((n, id) => n + ((o.costs.byId.get(id) || {}).value || 0), 0) : (o.costs.byId.get(r.act.id) || {}).value;
      if (c) text(L + 482 + 78, y + 15, formatMoney(c, o.costs.currency), `text-anchor="end" font-size="10.5"${group ? ' font-weight="600"' : ''}`);
    }
    if (group) {
      if (r.es != null) { const a = x(plan.cal.toCalendar(r.es)), b = x(plan.cal.toCalendar(r.ef, true)); out.push(`<path d="M${a} ${y + 8}H${b}V${y + 14}L${b - 4} ${y + 11}H${a + 4}L${a} ${y + 14}Z" fill="#404040"/>`); }
      return;
    }
    if (r.row.es == null) return;
    const [a, b] = barSpan(plan.cal, r.row).map(x);
    const color = tradeById(schedule.settings, r.act.trade).color;
    const crit = o.critical && r.row.critical;
    pos.set(r.act.id, { x0: a, x1: b, y: y + ROW / 2 });
    if (r.act.milestone || !(r.row.days > 0)) { out.push(`<path d="M${a} ${y + 4}l7 7l-7 7l-7 -7z" fill="#1b1b1b"${crit ? ' stroke="#b23f3f" stroke-width="2"' : ''}/>`); pos.set(r.act.id, { x0: a - 7, x1: a + 7, y: y + ROW / 2 }); }
    else {
      out.push(`<rect x="${a}" y="${y + 4}" width="${Math.max(1, b - a).toFixed(2)}" height="13" rx="2" fill="${color}"${crit ? ' stroke="#b23f3f" stroke-width="2"' : ''}/>`);
      if (r.act.progress && r.act.progress.value > 0) out.push(`<rect x="${a}" y="${y + 13}" width="${(((b - a) * r.act.progress.value) / 100).toFixed(2)}" height="4" fill="#1b1b1b" opacity="0.55"/>`);
    }
    const real = actualSpan(r.act, plan);
    if (real) out.push(`<rect x="${x(real[0])}" y="${y + 18}" width="${Math.max(1, (real[1] - real[0]) * px).toFixed(2)}" height="2.6" fill="#1b1b1b"/>`);
  });
  if (o.links) schedule.links.forEach(l => {
    if (l.status === 'rejected') return;
    const a = pos.get(l.from), b = pos.get(l.to);
    if (!a || !b) return;
    const p = linkPath(l.type, a, b, 5);
    const crit = o.critical && plan.rows.get(l.from).critical && plan.rows.get(l.to).critical;
    out.push(`<path d="${p.line}${p.tip}" fill="none" stroke="${crit ? '#b23f3f' : '#7a7a7a'}" stroke-width="${crit ? 1.3 : 0.9}"${l.status === 'auto' ? ' stroke-dasharray="4 2"' : ''}/>`);
  });
  if (o.cursor != null) { const c = x(plan.cal.toCalendar(o.cursor)); out.push(`<path d="M${c} ${TOP}V${y0 + bodyH}" stroke="#1f5fbf" stroke-width="2"/>`); }
  if (o.legend) {
    let lx = L;
    const y = y0 + bodyH + 24;
    const used = new Set(schedule.activities.map(a => a.trade));
    const item = (shape, label) => { out.push(shape(lx)); text(lx + 18, y, label); lx += 30 + label.length * 6.2; };
    [...schedule.settings.trades, SITE_TRADE, UNASSIGNED].filter(t => used.has(t.id)).forEach(t => item(q => `<rect x="${q}" y="${y - 9}" width="12" height="10" rx="2" fill="${t.color}"/>`, t.label));
    if (o.critical) item(q => `<rect x="${q + 1}" y="${y - 9}" width="11" height="9" rx="2" fill="#fff" stroke="#b23f3f" stroke-width="2"/>`, 'Critical');
    if (o.links) item(q => `<path d="M${q} ${y - 4}h13" stroke="#7a7a7a" stroke-dasharray="4 2"/>`, 'Automatic link');
    if (schedule.activities.some(a => a.actualStart)) item(q => `<rect x="${q}" y="${y - 5}" width="13" height="2.6" fill="#1b1b1b"/>`, 'Actual');
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="'IBM Plex Sans','Segoe UI',Arial,sans-serif" font-size="11" fill="#1b1b1b"><rect width="${W}" height="${H}" fill="#ffffff"/>${out.join('')}</svg>`;
}

/** Group keys to collapse so that only the storeys and trades remain. */
const summaryGroups = (schedule, plan) => { const rows = wbsRows(schedule, plan); return new Set(rows.filter((r, i) => r.kind === 'group' && rows[i + 1] && rows[i + 1].kind === 'activity').map(r => r.key)); };

/** Paper in landscape: mm, and the width of the chart in SVG units (which sets the size of the text). */
const GANTT_PAPER = { a4: { label: 'A4', w: 297, h: 210, units: 1180 }, a3: { label: 'A3', w: 420, h: 297, units: 1660 } };

/** The chart on printed pages with a repeated time axis, legend and title block, as an HTML document. */
function ganttPrintHtml(schedule, plan, { paper = 'a4', project = '', fileName = '', generated = new Date().toISOString(), ...options } = {}) {
  const p = GANTT_PAPER[paper], margin = 10, block = 13;
  const units = p.units / (p.w - 2 * margin); // SVG units per mm
  const count = visibleRows(wbsRows(schedule, plan), options.collapsed).length;
  const perPage = Math.max(5, Math.floor(((p.h - 2 * margin - block - 1) * units - 58 - 40 - 42) / 22));
  const pages = Math.max(1, Math.ceil(count / perPage));
  const cell = (k, v) => `<td><span>${escHtml(k)}</span>${escHtml(v)}</td>`;
  const one = (i) => `<section>${ganttSvg(schedule, plan, { ...options, zoom: 'fit', width: p.units, rows: [i * perPage, (i + 1) * perPage] })}<table><tr>${cell('Project', project)}${cell('Model', fileName)}${cell('Schedule', schedule.name)}${cell('Made with', `${APP_INFO.name} ${APP_INFO.version}, ${generated.slice(0, 10)}`)}${cell('Status', plan.review ? `${plan.review} automatic links not reviewed` : 'All links reviewed')}${cell('Page', `${i + 1} of ${pages}`)}</tr></table></section>`;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escHtml(`${project} Gantt chart`)}</title><style>
    @page{size:${p.label} landscape;margin:${margin}mm}*{box-sizing:border-box}body{margin:0;font:8pt 'IBM Plex Sans','Segoe UI',Arial,sans-serif;color:#1b1b1b;-webkit-print-color-adjust:exact;print-color-adjust:exact}
    section{position:relative;width:${p.w - 2 * margin}mm;height:${p.h - 2 * margin - 0.5}mm;overflow:hidden;break-after:page}section:last-child{break-after:auto}
    svg{display:block;width:100%;height:auto}table{position:absolute;left:0;right:0;bottom:0;width:100%;height:${block}mm;border-collapse:collapse;table-layout:auto}td{padding:1mm 2mm;border:.3mm solid #1b1b1b;vertical-align:top}td span{display:block;font-size:6.5pt;color:#5f5f5f}
    @media screen{body{background:#d8d8d8}section{margin:8mm auto;background:#fff;box-shadow:0 0 0 ${margin}mm #fff}}</style></head><body>${Array.from({ length: pages }, (_, i) => one(i)).join('')}</body></html>`;
}

/** Rows without the contents of collapsed groups. */
function visibleRows(rows, collapsed) {
  if (!collapsed || !collapsed.size) return rows;
  let hide = Infinity;
  return rows.filter(r => { if (r.level > hide) return false; hide = r.kind === 'group' && collapsed.has(r.key) ? r.level : Infinity; return true; });
}

/** Actual start and finish of an activity in calendar days; a running one ends after its start day. */
function actualSpan(act, plan) {
  const day = (iso) => (dateMs(iso) - dateMs(plan.cal.origin)) / DAY_MS;
  if (!act.actualStart && !act.actualFinish) return null;
  const s = act.actualStart ? day(act.actualStart.value) : day(act.actualFinish.value);
  return [s, act.actualFinish ? day(act.actualFinish.value) + 1 : s + 1];
}

Object.assign(window, { GANTT_ZOOM, ganttSpan, timeHeader, daysOff, barSpan, linkPath, inkOn, ganttSvg, summaryGroups, GANTT_PAPER, ganttPrintHtml, visibleRows, actualSpan, isoWeek });
