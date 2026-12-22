/**
 * Activities: elements grouped by storey, trade and IFC class (and optionally zone), with links
 * lifted from the elements and durations from quantities.
 *
 * Trade of an element, first match wins:
 *   1. the class table as changed by you         4. PredefinedType (for example PARTITIONING)
 *   2. LoadBearing = true → Frame (walls)        5. a word in the name (for example "partition")
 *   3. IsExternal → Envelope or Partitions       6. the class table; flagged for walls
 * A class that is not in the table goes to "Unassigned" and is reported, never guessed.
 *
 * Duration of an activity: entered by you, else from the imported schedule, else quantity ÷ rate
 * ÷ crews, else the default. The rates that ship with the site are examples, not project data.
 *
 * What it cannot do: it does not know site access, crane capacity, formwork or weather, and one
 * activity never covers two storeys unless you merge them. No DOM or Three.js here.
 */

const DEFAULT_TRADES = [
  { id: 'substructure', label: 'Substructure', color: '#6a4ce2', crews: 1 },
  { id: 'frame', label: 'Frame', color: '#257de0', crews: 1 },
  { id: 'envelope', label: 'Envelope', color: '#f47230', crews: 1 },
  { id: 'mep', label: 'MEP rough-in', color: '#00b894', crews: 1 },
  { id: 'partitions', label: 'Partitions', color: '#f2a600', crews: 1 },
  { id: 'finishes', label: 'Finishes', color: '#ee7fac', crews: 1 },
];
/** Crane work is a trade of its own, so it never waits for the frame crew. */
const SITE_TRADE = { id: 'site', label: 'Site equipment', color: '#56657d', crews: 1 };
const UNASSIGNED = { id: 'unassigned', label: 'Unassigned', color: '#8e9b96', crews: 1 };
const STRUCTURE_TRADES = ['substructure', 'frame'];

// IFC class → trade. The order inside a trade is also the order crews prefer.
const TRADE_CLASSES = {
  substructure: ['IfcEarthworksCut', 'IfcEarthworksFill', 'IfcPile', 'IfcFooting', 'IfcDeepFoundation', 'IfcCaissonFoundation'],
  frame: ['IfcColumn', 'IfcBeam', 'IfcMember', 'IfcPlate', 'IfcSlab', 'IfcStair', 'IfcStairFlight', 'IfcRamp', 'IfcRampFlight', 'IfcReinforcingBar', 'IfcReinforcingMesh', 'IfcTendon', 'IfcElementAssembly', 'IfcMechanicalFastener', 'IfcDiscreteAccessory'],
  envelope: ['IfcWall', 'IfcCurtainWall', 'IfcRoof', 'IfcWindow', 'IfcShadingDevice', 'IfcChimney'],
  mep: ['IfcFlowSegment', 'IfcPipeSegment', 'IfcPipeFitting', 'IfcDuctSegment', 'IfcDuctFitting', 'IfcDuctSilencer', 'IfcCableCarrierSegment', 'IfcCableCarrierFitting', 'IfcCableSegment', 'IfcCableFitting', 'IfcFlowFitting', 'IfcFlowController', 'IfcFlowMovingDevice', 'IfcFlowStorageDevice', 'IfcFlowTreatmentDevice', 'IfcEnergyConversionDevice', 'IfcDistributionElement', 'IfcDistributionFlowElement', 'IfcDistributionControlElement', 'IfcValve', 'IfcPump', 'IfcFan', 'IfcTank', 'IfcFilter', 'IfcDamper', 'IfcCoil', 'IfcBoiler', 'IfcChiller', 'IfcHeatExchanger', 'IfcUnitaryEquipment', 'IfcElectricDistributionBoard', 'IfcJunctionBox', 'IfcProtectiveDevice', 'IfcTransformer', 'IfcSolarDevice', 'IfcTransportElement'],
  partitions: [],
  finishes: ['IfcCovering', 'IfcDoor', 'IfcRailing', 'IfcSanitaryTerminal', 'IfcLightFixture', 'IfcAirTerminal', 'IfcOutlet', 'IfcSwitchingDevice', 'IfcSensor', 'IfcAlarm', 'IfcFireSuppressionTerminal', 'IfcSpaceHeater', 'IfcFlowTerminal', 'IfcElectricAppliance', 'IfcFurnishingElement', 'IfcFurniture', 'IfcSystemFurnitureElement'],
};
const DEFAULT_TRADE_OF = {};
Object.entries(TRADE_CLASSES).forEach(([t, list]) => list.forEach(c => { DEFAULT_TRADE_OF[c] = t; }));
const CLASS_RANK = Object.fromEntries(Object.values(TRADE_CLASSES).flat().map((c, i) => [c, i]));

const PREDEFINED_TRADE = {
  'IfcSlab.BASESLAB': 'substructure', 'IfcWall.PARTITIONING': 'partitions', 'IfcWall.MOVABLE': 'partitions', 'IfcWall.PLUMBINGWALL': 'partitions', 'IfcWall.SHEAR': 'frame', 'IfcWall.PARAPET': 'envelope', 'IfcWall.RETAININGWALL': 'substructure',
  'IfcCovering.CLADDING': 'envelope', 'IfcCovering.ROOFING': 'envelope', 'IfcPlate.CURTAIN_PANEL': 'envelope', 'IfcMember.MULLION': 'envelope',
};
const NAME_TRADE = [[/\b(partition|interior|internal|corridor|stud|drywall)/i, 'partitions'], [/\b(exterior|external|fa[cç]ade|facade|curtain|parapet|cladding)/i, 'envelope'], [/\b(shear|core wall|load.?bearing)/i, 'frame'], [/\b(foundation|basement|retaining)/i, 'substructure']];

/** Example production rates per crew and working day. Replace them with your own. */
const DEFAULT_RATES = {
  IfcPile: ['volume', 20], IfcFooting: ['volume', 15], IfcColumn: ['volume', 4], IfcBeam: ['length', 40], IfcMember: ['length', 40], IfcPlate: ['area', 30], IfcSlab: ['area', 80],
  IfcWall: ['area', 25], IfcCurtainWall: ['area', 20], IfcRoof: ['area', 40], IfcCovering: ['area', 50], IfcWindow: ['count', 8], IfcDoor: ['count', 6], IfcStair: ['count', 0.5], IfcStairFlight: ['count', 1], IfcRamp: ['count', 0.5],
  IfcRailing: ['length', 25], IfcShadingDevice: ['count', 12], IfcPipeSegment: ['length', 40], IfcDuctSegment: ['length', 25], IfcCableCarrierSegment: ['length', 60], IfcCableSegment: ['length', 200], IfcFlowSegment: ['length', 30],
  IfcFlowTerminal: ['count', 10], IfcSanitaryTerminal: ['count', 6], IfcLightFixture: ['count', 20], IfcAirTerminal: ['count', 15], IfcUnitaryEquipment: ['count', 1], IfcTransportElement: ['count', 0.1], IfcSolarDevice: ['count', 15],
  IfcFurniture: ['count', 40], IfcFurnishingElement: ['count', 40],
};
const RATE_NOTE = 'Example: replace with project data';
const DEFAULT_DURATION = 5;

const PLURAL_CLASS = { IfcWall: 'Walls', IfcSlab: 'Slabs', IfcBeam: 'Beams', IfcColumn: 'Columns', IfcFooting: 'Footings', IfcPile: 'Piles', IfcDoor: 'Doors', IfcWindow: 'Windows', IfcStair: 'Stairs', IfcStairFlight: 'Stair flights', IfcRamp: 'Ramps', IfcRailing: 'Railings', IfcCovering: 'Coverings', IfcRoof: 'Roof', IfcMember: 'Members', IfcPlate: 'Plates', IfcCurtainWall: 'Curtain walls', IfcFurniture: 'Furniture', IfcFurnishingElement: 'Furnishing', IfcSanitaryTerminal: 'Sanitary fixtures', IfcShadingDevice: 'Shading devices', IfcSolarDevice: 'Solar panels', IfcUnitaryEquipment: 'Air handling and other equipment', IfcTransportElement: 'Lifts and transport', IfcDuctSegment: 'Ducts', IfcPipeSegment: 'Pipes', IfcBuildingElementProxy: 'Unclassified elements' };
const baseClass = (cls) => String(cls).replace(/(StandardCase|ElementedCase)$/, '');
const classLabel = (cls) => PLURAL_CLASS[cls] || friendlyClass(cls);

function defaultPlanSettings() {
  return {
    rules: Object.fromEntries(SEQUENCE_RULES.filter(r => r.id !== 'file' && r.id !== 'manual').map(r => [r.id, { on: true, ...Object.fromEntries(r.params.map(p => [p.id, p.value])) }])),
    trades: DEFAULT_TRADES.map(t => ({ ...t })), crane: true, tradeOf: {}, rates: {}, defaultDuration: DEFAULT_DURATION, level: true, zones: [],
  };
}

const tradeById = (settings, id) => settings.trades.find(t => t.id === id) || (id === SITE_TRADE.id ? SITE_TRADE : UNASSIGNED);

/** A boolean common property (IsExternal, LoadBearing) of an expanded element, or null. */
function commonFlag(el, name) {
  for (const ps of el.propertySets || []) {
    const p = (ps.properties || []).find(x => x.name === name);
    if (p) { const v = p.value; if (v === true || v === 'T' || v === '.T.' || v === 'true' || v === 'TRUE') return true; if (v === false || v === 'F' || v === '.F.' || v === 'false' || v === 'FALSE') return false; }
  }
  return null;
}

function classifyTrade(el, settings) {
  const cls = baseClass(el.ifcClass);
  const own = settings.tradeOf[cls];
  if (own) return { trade: own, by: `your class table (${cls})`, source: 'user' };
  const isWall = cls === 'IfcWall';
  if (isWall && commonFlag(el, 'LoadBearing') === true) return { trade: 'frame', by: 'LoadBearing = true', source: 'ifc-file' };
  const external = isWall || cls === 'IfcDoor' ? commonFlag(el, 'IsExternal') : null;
  if (external === true) return { trade: 'envelope', by: 'IsExternal = true', source: 'ifc-file' };
  if (external === false && isWall) return { trade: 'partitions', by: 'IsExternal = false', source: 'ifc-file' };
  const type = PREDEFINED_TRADE[`${cls}.${el.predefinedType}`];
  if (type) return { trade: type, by: `PredefinedType ${el.predefinedType}`, source: 'ifc-file' };
  if (isWall) {
    const hit = NAME_TRADE.find(([re]) => re.test(`${el.name || ''} ${el.objectType || ''}`));
    if (hit) return { trade: hit[1], by: 'a word in the name', source: 'rule', flag: 'name' };
  }
  const t = DEFAULT_TRADE_OF[cls];
  if (t) return { trade: t, by: `the class table (${cls})`, source: 'auto-default', flag: isWall ? 'wall' : null };
  return { trade: UNASSIGNED.id, by: `${cls} is not in the class table`, source: 'auto-default', flag: 'unmapped' };
}

/** Storeys from bottom to top, with the elevation used for the order. */
function storeyOrder(model) {
  return model.storeys.map(s => {
    const bottoms = model.elements.filter(e => e.storey === s && e.bbox && isPhysicalElement(e)).map(e => e.bbox.min[1]);
    return { id: s.globalId || `#${s.expressId}`, expressId: s.expressId, name: s.name || s.longName || `Storey ${s.expressId}`, elevation: Number.isFinite(Number(s.elevation)) && s.elevation != null ? Number(s.elevation) : null, bottom: bottoms.length ? Math.min(...bottoms) : null };
  }).sort((a, b) => (a.elevation ?? a.bottom ?? 0) - (b.elevation ?? b.bottom ?? 0) || a.id.localeCompare(b.id));
}

function zoneOf(el, zones) {
  if (!zones || !zones.length || !el.bbox) return null;
  const x = (el.bbox.min[0] + el.bbox.max[0]) / 2, z = (el.bbox.min[2] + el.bbox.max[2]) / 2;
  return zones.find(q => x >= q.min[0] && x <= q.max[0] && z >= q.min[1] && z <= q.max[1]) || null;
}

/** Zones from IfcZone: the plan rectangle around the spaces each zone groups. */
function zonesFromIfc(model, text) {
  if (!text || !/=\s*IFCZONE\s*\(/i.test(text)) return [];
  const s = stepReader(text);
  const members = new Map();
  s.ids('IFCRELASSIGNSTOGROUP').forEach(id => { const a = s.args(id); const g = stepRef(a[6]); if (s.typeOf(g) === 'IFCZONE') members.set(g, [...(members.get(g) || []), ...stepRefs(a[4])]); });
  const out = [];
  members.forEach((ids, zone) => {
    const boxes = ids.map(i => model.byId.get(i)).filter(e => e && e.bbox).map(e => e.bbox);
    if (!boxes.length) return;
    const a = s.args(zone);
    out.push({ id: a[0], name: a[2] || `Zone ${zone}`, source: 'ifc-file', min: [Math.min(...boxes.map(b => b.min[0])), Math.min(...boxes.map(b => b.min[2]))], max: [Math.max(...boxes.map(b => b.max[0])), Math.max(...boxes.map(b => b.max[2]))] });
  });
  return out.sort((a, b) => a.name.localeCompare(b.name));
}

/** Group the model's elements. Returns { activities, storeys, notes, owner: Map GlobalId → activity id }. */
function buildActivities(model, settings) {
  const storeys = storeyOrder(model);
  const byExpress = new Map(storeys.map((s, i) => [s.expressId, { ...s, index: i }]));
  const notes = [];
  const groups = new Map();
  const placed = [], containers = [], unmapped = new Map(), named = [], walls = [], noId = [];
  const levelOfHeight = (y) => { let best = null; storeys.forEach((s, i) => { const e = s.bottom ?? s.elevation; if (e != null && e <= y + 0.3) best = { ...s, index: i }; }); return best || (storeys.length ? { ...storeys[0], index: 0 } : null); };
  model.elements.filter(isPhysicalElement).forEach(el => {
    if (!el.geometry && (el.childrenExpressIds || []).some(id => { const k = model.byId.get(id); return k && isPhysicalElement(k); })) { containers.push(el); return; }
    const gid = componentIdOf(el);
    if (!gid) { noId.push(el); return; }
    let storey = el.storey ? byExpress.get(el.storey.expressId) : null;
    if (!storey && el.bbox) { storey = levelOfHeight(el.bbox.min[1]); if (storey) placed.push(el); }
    const c = classifyTrade(el, settings);
    const cls = baseClass(el.ifcClass);
    if (c.flag === 'unmapped') unmapped.set(cls, (unmapped.get(cls) || 0) + 1);
    if (c.flag === 'name') named.push(el);
    if (c.flag === 'wall') walls.push(el);
    const zone = zoneOf(el, settings.zones);
    const id = [storey ? storey.id : 'none', c.trade, cls, zone && zone.id].filter(Boolean).join('|');
    if (!groups.has(id)) groups.set(id, { id, storey, trade: c.trade, ifcClass: cls, zone, elements: [], by: new Map() });
    const g = groups.get(id);
    g.elements.push(gid);
    g.by.set(c.by, (g.by.get(c.by) || 0) + 1);
  });
  const tradeRank = (id) => { const i = settings.trades.findIndex(t => t.id === id); return i < 0 ? 99 : i; };
  const list = [...groups.values()].sort((a, b) => (a.storey ? a.storey.index : 999) - (b.storey ? b.storey.index : 999) || tradeRank(a.trade) - tradeRank(b.trade)
    || (CLASS_RANK[a.ifcClass] ?? 999) - (CLASS_RANK[b.ifcClass] ?? 999) || a.id.localeCompare(b.id));
  // The same class can belong to two trades in one storey (load-bearing and partition walls): then the trade is named.
  const same = new Map();
  list.forEach(g => { const k = `${g.storey ? g.storey.id : ''}|${g.ifcClass}|${g.zone ? g.zone.id : ''}`; same.set(k, (same.get(k) || 0) + 1); });
  const twice = (g) => same.get(`${g.storey ? g.storey.id : ''}|${g.ifcClass}|${g.zone ? g.zone.id : ''}`) > 1;
  const activities = list.map((g, i) => ({
    id: g.id, code: String(i + 1), name: `${classLabel(g.ifcClass)}${twice(g) ? ` (${tradeById(settings, g.trade).label.toLowerCase()})` : ''}, ${g.storey ? g.storey.name : 'no storey'}${g.zone ? `, ${g.zone.name}` : ''}`,
    storeyId: g.storey ? g.storey.id : null, zoneId: g.zone ? g.zone.id : null, trade: g.trade, ifcClass: g.ifcClass, elements: g.elements.sort(),
    crews: 1, milestone: false, duration: null, notBefore: null, actualStart: null, actualFinish: null, progress: null,
    src: { name: 'rule', elements: 'rule', trade: 'rule' }, tradeBy: [...g.by].sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t}: ${n}`).join('; '),
  }));
  const owner = new Map();
  activities.forEach(a => a.elements.forEach(e => owner.set(e, a.id)));
  if (unmapped.size) notes.push({ level: 'warn', id: 'unmapped', text: `${[...unmapped].map(([c, n]) => `${n} ${c}`).join(', ')}: these classes have no trade. They are in “${UNASSIGNED.label}” and are placed at the end of the schedule. Set a trade under Activities.` });
  if (walls.length) notes.push({ level: 'warn', id: 'walls', text: `${plural2(walls.length, 'wall')} without LoadBearing, IsExternal or a telling name: put in ${tradeById(settings, DEFAULT_TRADE_OF.IfcWall).label} by the class table.` });
  if (named.length) notes.push({ level: 'info', id: 'named', text: `${plural2(named.length, 'wall')} given a trade from a word in the name, because the file has no IsExternal or LoadBearing.` });
  if (placed.length) notes.push({ level: 'warn', id: 'placed', text: `${plural2(placed.length, 'element')} not contained in a storey: placed by height.` });
  if (containers.length) notes.push({ level: 'info', id: 'containers', text: `${plural2(containers.length, 'assembly', 'assemblies')} without own geometry left out; their parts are scheduled.` });
  if (noId.length) notes.push({ level: 'warn', id: 'noid', text: `${plural2(noId.length, 'element')} without a GlobalId cannot be scheduled.` });
  return { activities, storeys: storeys.map(({ id, name, elevation }) => ({ id, name, elevation })), notes, owner };
}

const plural2 = (n, one, many) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many || `${one}s`}`;

/** Element links → activity links, with the element pairs behind each (the first 12 are kept). */
function liftLinks(elementLinks, owner) {
  const out = new Map();
  elementLinks.forEach(l => {
    const a = owner.get(l.from), b = owner.get(l.to);
    if (!a || !b || a === b) return;
    const k = `${a}>${b}`;
    if (!out.has(k)) out.set(k, { from: a, to: b, rule: l.rule, count: 0, pairs: [] });
    const o = out.get(k);
    o.count++;
    if (o.pairs.length < 12) o.pairs.push([l.from, l.to]);
  });
  return [...out.values()];
}

/** All automatic links between generated activities. Returns { links, notes }. */
function sequenceActivities(model, built, settings) {
  const { activities, storeys, owner } = built;
  const notes = [];
  const byId = new Map(activities.map(a => [a.id, a]));
  const on = (r) => settings.rules[r] && settings.rules[r].on;
  const found = [];
  if (on('hosts')) found.push(...liftLinks(hostLinks(model), owner));
  if (on('supports')) {
    // A partition under a slab does not carry it: only substructure and frame carry other trades.
    // An element without a trade still comes after the structure that it rests on.
    const carries = supportLinks(model, settings.rules.supports).filter(l => {
      const a = byId.get(owner.get(l.from)), b = byId.get(owner.get(l.to));
      return a && b && (STRUCTURE_TRADES.includes(a.trade) || a.trade === b.trade);
    });
    found.push(...liftLinks(carries, owner));
  }
  // Ends of a group of activities, seen through the links found so far.
  const ends = (group, links) => {
    const ids = new Set(group.map(a => a.id));
    const inside = links.filter(l => ids.has(l.from) && ids.has(l.to));
    const hasNext = new Set(inside.map(l => l.from)), hasPrev = new Set(inside.map(l => l.to));
    const last = group.filter(a => !hasNext.has(a.id)), first = group.filter(a => !hasPrev.has(a.id));
    return { first: first.length ? first : group, last: last.length ? last : group };
  };
  const connect = (from, to, links, rule, why) => {
    const a = ends(from, links).last, b = ends(to, links).first;
    return a.flatMap(x => b.map(y => ({ from: x.id, to: y.id, rule, count: 0, pairs: [], why })));
  };
  const zones = [null, ...settings.zones.map(z => z.id)];
  const zoneSets = zones.map(z => activities.filter(a => a.zoneId === z)).filter(g => g.length);
  if (on('trades')) {
    const fresh = [];
    const order = settings.trades.map(t => t.id);
    zoneSets.forEach(set => [...storeys.map(s => s.id), null].forEach(sid => {
      const present = order.map(t => set.filter(a => a.storeyId === sid && a.trade === t)).filter(g => g.length);
      for (let i = 1; i < present.length; i++) fresh.push(...connect(present[i - 1], present[i], found, 'trades', `${tradeById(settings, present[i - 1][0].trade).label} before ${tradeById(settings, present[i][0].trade).label}`));
    }));
    fresh.forEach(l => { l.lag = settings.rules.trades.lag || 0; });
    found.push(...fresh);
  }
  if (on('storeys')) {
    const fresh = [];
    zoneSets.forEach(set => {
      const levels = storeys.map(s => ({ s, g: set.filter(a => a.storeyId === s.id && STRUCTURE_TRADES.includes(a.trade)) })).filter(x => x.g.length);
      for (let i = 1; i < levels.length; i++) fresh.push(...connect(levels[i - 1].g, levels[i].g, found, 'storeys', `Structure of ${levels[i - 1].s.name} before ${levels[i].s.name}`));
    });
    fresh.forEach(l => { l.lag = settings.rules.storeys.lag || 0; });
    found.push(...fresh);
  }
  // What has no trade is unknown work: it comes after everything else, never before the building stands.
  const unknown = activities.filter(a => a.trade === UNASSIGNED.id), rest = activities.filter(a => a.trade !== UNASSIGNED.id);
  if (unknown.length && rest.length) found.push(...connect(rest, unknown, found, 'trades', 'Without a trade: placed at the end'));
  // One link per pair of activities, held by its strongest rule.
  const best = new Map();
  const stronger = (a, b) => RULE_BY_ID[a.rule].weight - RULE_BY_ID[b.rule].weight || a.count - b.count;
  found.forEach(l => {
    const k = `${l.from}>${l.to}`;
    const have = best.get(k);
    if (!have) best.set(k, { ...l, also: [] });
    else if (stronger(l, have) > 0) best.set(k, { ...l, also: [...new Set([...have.also, have.rule])] });
    else if (l.rule !== have.rule && !have.also.includes(l.rule)) have.also.push(l.rule);
  });
  const dropped = [];
  best.forEach((l, k) => {
    const back = best.get(`${l.to}>${l.from}`);
    if (!back || !best.has(k)) return;
    const loser = stronger(l, back) > 0 || (stronger(l, back) === 0 && l.from < l.to) ? back : l;
    best.delete(`${loser.from}>${loser.to}`);
    dropped.push(loser);
  });
  if (dropped.length) notes.push({ level: 'info', id: 'opposite', text: `${plural2(dropped.length, 'link')} left out because the opposite direction has stronger evidence.`, links: dropped.map(l => `${byId.get(l.from).name} → ${byId.get(l.to).name}`) });
  const links = [...best.values()].map(l => ({
    id: `${l.from}>${l.to}`, from: l.from, to: l.to, type: 'FS', lag: l.lag || 0, rule: l.rule, status: 'auto', source: 'rule',
    count: l.count, pairs: l.pairs, also: l.also, why: l.why || null,
  })).sort((a, b) => a.id.localeCompare(b.id));
  // Break loops: the weakest automatic link in each loop is rejected and recorded.
  const ids = activities.map(a => a.id);
  for (;;) {
    const { cycles } = analysePlan(ids, links);
    if (!cycles.length) break;
    cycles.forEach(c => {
      const set = new Set(c);
      const weakest = links.filter(l => l.status === 'auto' && set.has(l.from) && set.has(l.to)).sort((a, b) => stronger(a, b) || a.id.localeCompare(b.id))[0];
      weakest.status = 'rejected';
      weakest.reason = 'Dropped automatically: it closed a loop and had the weakest evidence.';
      notes.push({ level: 'warn', id: 'cycle', text: `Loop broken by dropping “${byId.get(weakest.from).name} → ${byId.get(weakest.to).name}” (${RULE_BY_ID[weakest.rule].label}).` });
    });
  }
  return { links, notes };
}

/**
 * Erection and removal of a tower crane as two ordinary activities: up before the frame starts,
 * down after frame and envelope. Their two days each are a default. They count in the schedule
 * whether or not the crane is shown in 3D; delete them when there is no crane.
 */
function craneActivities(built, links, settings) {
  const frame = built.activities.filter(a => a.trade === 'frame');
  if (!settings.crane || !frame.length) return { activities: [], links: [] };
  const on = links.filter(l => l.status !== 'rejected');
  const lifted = built.activities.filter(a => a.trade === 'frame' || a.trade === 'envelope');
  const inFrame = new Set(frame.map(a => a.id)), inLift = new Set(lifted.map(a => a.id));
  const first = frame.filter(a => !on.some(l => l.to === a.id && inFrame.has(l.from)));
  const last = lifted.filter(a => !on.some(l => l.from === a.id && inLift.has(l.to)));
  const make = (id, name, n) => ({ id, code: String(built.activities.length + n), name, storeyId: null, zoneId: null, trade: SITE_TRADE.id, ifcClass: null, elements: [], crews: 1, milestone: false, duration: { value: 2, source: 'auto-default' }, notBefore: null, actualStart: null, actualFinish: null, progress: null, src: { name: 'rule', elements: 'rule', trade: 'rule' }, tradeBy: 'the crane rule' });
  const link = (from, to, why) => ({ id: `${from}>${to}`, from, to, type: 'FS', lag: 0, rule: 'trades', status: 'auto', source: 'rule', count: 0, pairs: [], also: [], why });
  return {
    activities: [make('crane-erect', 'Erect tower crane', 1), make('crane-remove', 'Remove tower crane', 2)],
    links: [...first.map(a => link('crane-erect', a.id, 'The crane stands before the frame starts')), ...last.map(a => link(a.id, 'crane-remove', 'The crane is removed after frame and envelope'))],
  };
}

/** Rate of a class: yours when entered, else the example, else none. */
function rateFor(settings, cls) {
  const own = settings.rates[cls];
  if (own && own.value > 0) return { ...own, source: 'user' };
  const d = DEFAULT_RATES[cls];
  return d ? { measure: d[0], value: d[1], source: 'auto-default', note: RATE_NOTE } : null;
}

/** Quantity of an activity in one measure, with how many elements it covers. */
function activityQuantity(activity, takeoff, measure = null) {
  const items = activity.elements.map(g => takeoff.byGid.get(g)).filter(Boolean);
  if (!items.length) return null;
  const sums = sumTakeoff(items);
  const pick = (measure && sums.find(s => s.measure === measure)) || (measure ? null : [...sums].sort((a, b) => b.elements - a.elements || a.unit.localeCompare(b.unit))[0]);
  if (!pick && measure === 'count') return { value: items.length, unit: MEASURES.count.unit, measure: 'count', source: 'count', elements: items.length, of: items.length };
  if (!pick) return null;
  return { value: pick.value, unit: pick.unit, measure: pick.measure, elements: pick.elements, of: items.length, source: Object.entries(pick.sources).sort((a, b) => b[1] - a[1])[0][0], sources: pick.sources };
}

/** Working days of an activity with the reason; see the order in the file header. */
function activityDuration(activity, takeoff, settings) {
  if (activity.milestone) return { days: 0, source: activity.src.milestone || 'rule', detail: 'Milestone' };
  const d = activity.duration;
  if (d && d.value >= 0) return { days: d.value, source: d.source, detail: d.source === 'user' ? 'Entered by you' : d.source === 'auto-default' ? RATE_NOTE : 'From the imported schedule' };
  const rate = rateFor(settings, activity.ifcClass);
  const q = rate && takeoff ? activityQuantity(activity, takeoff, rate.measure) : null;
  if (rate && q) {
    const crews = Math.max(1, activity.crews || 1);
    const days = Math.max(0.5, Math.ceil(q.value / rate.value / crews * 2 - 1e-6) / 2);
    return {
      days, source: 'rule', rateSource: rate.source, quantity: q,
      detail: `${Number(q.value.toFixed(1)).toLocaleString('en-US')} ${q.unit} ÷ ${rate.value} ${q.unit} per crew and day ÷ ${plural2(crews, 'crew')}, rounded up to half a day${rate.source === 'auto-default' ? ' (example rate)' : ''}`,
      warn: q.elements < q.of ? `${q.of - q.elements} of ${q.of} elements have no ${MEASURES[rate.measure].label.toLowerCase()} and are not in this duration.` : null,
    };
  }
  return { days: settings.defaultDuration > 0 ? settings.defaultDuration : DEFAULT_DURATION, source: 'auto-default', detail: rate ? 'No quantity for the rate: default duration' : `No rate for ${activity.ifcClass || 'this activity'}: default duration` };
}

Object.assign(window, {
  DEFAULT_TRADES, SITE_TRADE, UNASSIGNED, DEFAULT_TRADE_OF, DEFAULT_RATES, RATE_NOTE, DEFAULT_DURATION, CLASS_RANK, STRUCTURE_TRADES,
  baseClass, classLabel, defaultPlanSettings, tradeById, commonFlag, classifyTrade, storeyOrder, zonesFromIfc, buildActivities, liftLinks, sequenceActivities, craneActivities,
  rateFor, activityQuantity, activityDuration, plural2,
});
