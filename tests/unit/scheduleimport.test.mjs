// Schedule import: IFC4 tasks in Sample4D, IFC2x3 time controls, CSV, Project XML, unmatched references.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadCore, parseSample, sampleBytes } from './_load.mjs';

const W = loadCore();

test('ISO 8601 durations become working days', () => {
  assert.equal(W.isoToWorkingDays('P5D'), 5);
  assert.equal(W.isoToWorkingDays('PT12H'), 1.5);
  assert.equal(W.isoToWorkingDays('P1W'), 5);
  assert.equal(W.isoToWorkingDays('P7D', { elapsed: true }), 5);
  assert.equal(W.isoToWorkingDays('-P2DT4H'), -2.5);
  assert.equal(W.isoToWorkingDays('P'), null);
  assert.equal(W.isoToWorkingDays('5 days'), null);
  assert.equal(W.cleanDate('2026-02-30'), null);
  assert.equal(W.cleanDate('2026-03-02T08:00:00Z'), '2026-03-02T08:00:00');
});

test('STEP reader: strings, escapes, nesting and typed values', () => {
  const s = W.stepReader("FILE_SCHEMA(('IFC4'));\nDATA;\n#1= IFCX('it''s; #9=IFCWALL(',$,*,.T.,(#2,#3),IFCLABEL('a'),-1.5E-3,\n'\\X2\\00E9\\X0\\');\n#2=IFCY();");
  assert.deepEqual(s.args(1), ["it's; #9=IFCWALL(", null, null, { enum: 'T' }, [{ ref: 2 }, { ref: 3 }], { typed: 'IFCLABEL', value: 'a' }, -0.0015, 'é']);
  assert.deepEqual([s.schema, s.maxId, s.ids('IFCWALL').length], ['IFC4', 2, 0]);
  const odd = "Größe 'A' \\ π";
  assert.equal(W.decodeStepString(W.encodeStepString(odd).slice(1, -1)), odd);
});

test('IFC4 schedule in Sample4D: tasks, dates, nesting, links with lags, calendar, elements', async () => {
  const s = W.readIfcSchedule(W.stepText(sampleBytes('Sample4D.ifc')));
  assert.equal(s.name, 'Baseline schedule');
  assert.equal(s.start, '2026-03-02T08:00:00');
  assert.deepEqual(s.calendar.workingDays, [1, 2, 3, 4, 5]);
  assert.deepEqual(s.calendar.holidays, ['2026-04-03', '2026-04-06', '2026-05-01']);
  assert.equal(s.tasks.length, 25);
  assert.equal(s.tasks.filter(t => t.summary).length, 4);
  const by = (c) => s.tasks.find(t => t.code === c);
  const foot = by('1.1');
  assert.deepEqual([foot.name, foot.status, foot.days, foot.start.slice(0, 10), foot.finish.slice(0, 10), foot.elements.length], ['Footings', 'COMPLETED', 5, '2026-03-02', '2026-03-06', 12]);
  assert.equal(foot.actualFinish.slice(0, 10), '2026-03-09');
  assert.equal(s.tasks.find(t => t.key === foot.parent).name, 'Substructure');
  assert.equal(by('5.1').milestone, true);
  assert.equal(s.links.length, 21);
  assert.deepEqual([...new Set(s.links.map(l => l.type))].sort(), ['FF', 'FS', 'SS']);
  assert.equal(s.links.find(l => l.from === by('2.3').key && l.to === by('2.4').key).lag, 2);
  assert.deepEqual(s.warnings, []);
  const m = W.matchSchedule(s, await parseSample('Sample4D.ifc'));
  assert.deepEqual([m.unmatched.length, m.withoutElements.length, m.unscheduled.length], [0, 0, 0]);
  assert.equal(W.readIfcSchedule(W.stepText(sampleBytes('ResearchCentre.ifc'))), null);
});

test('IFC2x3: dates from IfcScheduleTimeControl through IfcRelAssignsTasks', () => {
  const s = W.readIfcSchedule(`FILE_SCHEMA(('IFC2X3'));
DATA;
#1=IFCWALL('wall000000000000000001',$,'W',$,$,$,$,$);
#10=IFCTASK('task000000000000000001',$,'Build wall',$,$,'T1','started','',.F.,$);
#11=IFCTASK('task000000000000000002',$,'Paint',$,$,'T2',$,$,.F.,$);
#20=IFCCALENDARDATE(2,3,2026);
#21=IFCCALENDARDATE(6,3,2026);
#22=IFCLOCALTIME(8,30,0.,$,$);
#23=IFCDATEANDTIME(#20,#22);
#30=IFCSCHEDULETIMECONTROL('ctrl000000000000000001',$,$,$,$,#20,$,$,#23,$,$,$,#21,144000.,$,$,$,$,$,$,$,$,$);
#31=IFCRELASSIGNSTASKS('rela000000000000000001',$,$,$,(#10),$,#40,#30);
#40=IFCWORKSCHEDULE('sche000000000000000001',$,'Plan',$,$,'S',#23,$,$,$,$,#23,$,.PLANNED.,$);
#50=IFCRELSEQUENCE('sequ000000000000000001',$,$,$,#10,#11,86400.,.START_START.);
#51=IFCRELASSIGNSTOPROCESS('proc000000000000000001',$,$,$,(#1),$,#10,$);
ENDSEC;`);
  const t = s.tasks[0];
  assert.deepEqual([t.code, t.start, t.finish, t.days, t.actualStart, t.elements], ['T1', '2026-03-02T08:30:00', '2026-03-06', 5, '2026-03-02', ['wall000000000000000001']]);
  assert.deepEqual(s.links, [{ from: t.key, to: s.tasks[1].key, type: 'SS', lag: 3 }]);
});

test('CSV: predecessors, wrong rows and dates are reported, not dropped silently', async () => {
  const model = await parseSample('Sample4D.ifc');
  const gid = model.elements.find(e => e.name === 'Footing 1A').globalId;
  const s = W.readCsvSchedule(`activity_id,name,planned_start,planned_finish,actual_start,actual_finish,predecessors,element_globalids
A10,Footings,2026-03-02,2026-03-06,2026-03-02,,,${gid};1aaaaaaaaaaaaaaaaaaaaa
A20,Slab,2026-03-09,2026-03-12,,,A10FS+1d,
12FS,Odd id,2026-13-01,,,,"A20SS-1.5; nope",
A10,Twice,,,,,,
,No id,,,,,,
`);
  assert.deepEqual(s.tasks.map(t => t.code), ['A10', 'A20', '12FS']);
  assert.deepEqual(s.links, [{ from: 'A10', to: 'A20', type: 'FS', lag: 1 }, { from: 'A20', to: '12FS', type: 'SS', lag: -1.5 }]);
  assert.equal(s.errors.length, 2);
  assert.equal(s.warnings.length, 2);
  const m = W.matchSchedule(s, model);
  assert.deepEqual(m.unmatched, [{ task: 'A10', globalId: '1aaaaaaaaaaaaaaaaaaaaa' }]);
  assert.deepEqual(m.tasks[0].elements, [gid]);
  assert.deepEqual(m.withoutElements, ['A20', '12FS']);
  assert.equal(W.readCsvSchedule('a,b\n1,2').errors.length, 1);
});

test('predecessor text round trip', () => {
  for (const [text, code, type, lag] of [['12', '12', 'FS', 0], ['12FS+2d', '12', 'FS', 2], ['7SS-1.5d', '7', 'SS', -1.5], ['3FF', '3', 'FF', 0]]) {
    assert.deepEqual(W.parsePredecessor(text), { code, type, lag });
    assert.equal(W.formatPredecessor(code, type, lag), text);
  }
  assert.equal(W.parsePredecessor('4SF+1w').lag, 5);
});
