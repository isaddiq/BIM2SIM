"""Generate assets/ifc/Sample4D.ifc: a small two-storey building with a construction schedule.

The model exercises every schedule entity BIM2SIM reads: IfcWorkPlan, IfcWorkSchedule,
IfcWorkCalendar, IfcTask with IfcTaskTime (planned and, for the first activities, actual dates),
IfcRelSequence with all four link types and lags, IfcRelNests, IfcRelAssignsToProcess, and one
milestone. Every element has base quantities with known values, which the unit tests check.

The building, its dates and its site are invented for testing.

Usage:
    pip install ifcopenshell
    python scripts/make_sample_4d.py            (writes assets/ifc/Sample4D.ifc)
    python scripts/make_sample_4d.py out.ifc

GlobalIds are derived from names, so running the script again gives the same file apart from the
time stamp in the header.
"""
import hashlib
import sys
from datetime import date, datetime, timedelta
from pathlib import Path

import ifcopenshell
import ifcopenshell.guid

START = date(2026, 3, 2)  # a Monday
HOLIDAYS = [date(2026, 4, 3), date(2026, 4, 6), date(2026, 5, 1)]
STOREY_H = 3.2
LX, LY = 18.0, 12.0

f = ifcopenshell.file(schema="IFC4")


def guid(name):
    return ifcopenshell.guid.compress(hashlib.md5(name.encode()).hexdigest())


def point(x, y, z):
    return f.createIfcCartesianPoint((float(x), float(y), float(z)))


def placement(x, y, z, parent=None):
    return f.createIfcLocalPlacement(parent, f.createIfcAxis2Placement3D(point(x, y, z), None, None))


units = f.createIfcUnitAssignment([
    f.createIfcSIUnit(None, "LENGTHUNIT", None, "METRE"), f.createIfcSIUnit(None, "AREAUNIT", None, "SQUARE_METRE"),
    f.createIfcSIUnit(None, "VOLUMEUNIT", None, "CUBIC_METRE"), f.createIfcSIUnit(None, "TIMEUNIT", None, "SECOND"),
])
context = f.createIfcGeometricRepresentationContext(None, "Model", 3, 1e-5, f.createIfcAxis2Placement3D(point(0, 0, 0), None, None), None)
body = f.createIfcGeometricRepresentationSubContext("Body", "Model", None, None, None, None, context, None, "MODEL_VIEW", None)
project = f.createIfcProject(guid("project"), None, "BIM2SIM sample: Two-storey pavilion", None, None, None, None, [context], units)
# A point in central Germany, only used to show the offline country lookup.
site = f.createIfcSite(guid("site"), None, "Site", None, None, placement(0, 0, 0), None, None, "ELEMENT", (51, 0, 0, 0), (10, 0, 0, 0), 180.0, None, None)
building = f.createIfcBuilding(guid("building"), None, "Pavilion", None, None, placement(0, 0, 0, site.ObjectPlacement), None, None, "ELEMENT", None, None, None)
storeys = []
for n, (name, z) in enumerate([("Foundation", -0.8), ("Ground floor", 0.0), ("First floor", STOREY_H)]):
    storeys.append(f.createIfcBuildingStorey(guid(name), None, name, None, None, placement(0, 0, z, building.ObjectPlacement), None, None, "ELEMENT", z))
for parent, kids in ((project, [site]), (site, [building]), (building, storeys)):
    f.createIfcRelAggregates(guid("agg" + parent.Name), None, None, None, parent, kids)

contained = {s: [] for s in storeys}
groups = {}
styles = {}


def style(key, rgb, transparency=0.0):
    if key not in styles:
        colour = f.createIfcColourRgb(None, *[float(c) for c in rgb])
        surface = f.createIfcSurfaceStyle(key, "BOTH", [f.createIfcSurfaceStyleRendering(colour, transparency, None, None, None, None, None, None, "FLAT")])
        # Deprecated in IFC4 but valid, and the only form web-ifc 0.0.35 reads.
        styles[key] = f.createIfcPresentationStyleAssignment([surface])
    return styles[key]


def quantity(kind, name, value):
    make = {"m": f.createIfcQuantityLength, "m2": f.createIfcQuantityArea, "m3": f.createIfcQuantityVolume}[kind]
    return make(name, None, None, round(value, 6), None)


def box(ifc_class, name, storey, group, x, y, z, dx, dy, dz, look, qto=None, predefined=None, props=None, void_of=None):
    """An axis-aligned box: corner x, y, z in storey coordinates, size dx, dy, dz."""
    profile = f.createIfcRectangleProfileDef("AREA", None, f.createIfcAxis2Placement2D(f.createIfcCartesianPoint((dx / 2, dy / 2)), None), float(dx), float(dy))
    solid = f.createIfcExtrudedAreaSolid(profile, f.createIfcAxis2Placement3D(point(0, 0, 0), None, None), f.createIfcDirection((0.0, 0.0, 1.0)), float(dz))
    if look:
        f.createIfcStyledItem(solid, [style(*look)], None)
    shape = f.createIfcProductDefinitionShape(None, None, [f.createIfcShapeRepresentation(body, "Body", "SweptSolid", [solid])])
    attributes = dict(GlobalId=guid(storey.Name + name), Name=name, ObjectPlacement=placement(x, y, z, storey.ObjectPlacement), Representation=shape)
    if predefined:
        attributes["PredefinedType"] = predefined
    el = f.create_entity(ifc_class, **attributes)
    if void_of is not None:
        f.createIfcRelVoidsElement(guid("void" + storey.Name + name), None, None, None, void_of, el)
        return el
    contained[storey].append(el)
    groups.setdefault(group, []).append(el)
    if qto:
        q = f.createIfcElementQuantity(guid("qto" + el.GlobalId), None, qto[0], None, None, [quantity(*x) for x in qto[1]])
        f.createIfcRelDefinesByProperties(guid("rq" + el.GlobalId), None, None, None, [el], q)
    if props:
        ps = f.createIfcPropertySet(guid("ps" + el.GlobalId), None, props[0], None, [f.createIfcPropertySingleValue(k, None, f.createIfcBoolean(v), None) for k, v in props[1].items()])
        f.createIfcRelDefinesByProperties(guid("rp" + el.GlobalId), None, None, None, [el], ps)
    return el


CONCRETE, EARTHY, WALL = ("Concrete", (0.72, 0.72, 0.70)), ("Footing", (0.60, 0.58, 0.55)), ("Masonry", (0.80, 0.55, 0.42))
GLASS, WOOD, PLASTER = ("Glass", (0.55, 0.75, 0.90), 0.55), ("Wood", (0.62, 0.45, 0.28)), ("Plaster", (0.93, 0.92, 0.88))
METAL, FLOOR = ("Metal", (0.62, 0.68, 0.74)), ("Floor finish", (0.70, 0.62, 0.50))

grid_x = [0, 6, 12, 18]
grid_y = [0, 6, 12]
base, ground, first = storeys
for i, gx in enumerate(grid_x):
    for j, gy in enumerate(grid_y):
        box("IfcFooting", f"Footing {i + 1}{'ABC'[j]}", base, "footings", gx - 0.7, gy - 0.7, 0, 1.4, 1.4, 0.6, EARTHY,
            ("Qto_FootingBaseQuantities", [("m3", "NetVolume", 1.4 * 1.4 * 0.6)]), "PAD_FOOTING")
box("IfcSlab", "Ground slab", base, "ground slab", -0.5, -0.5, 0.6, LX + 1, LY + 1, 0.2, CONCRETE,
    ("Qto_SlabBaseQuantities", [("m2", "NetArea", 19 * 13), ("m3", "NetVolume", 19 * 13 * 0.2)]), "BASESLAB")

for lvl, st in (("G", ground), ("1", first)):
    for i, gx in enumerate(grid_x):
        for j, gy in enumerate(grid_y):
            box("IfcColumn", f"Column {i + 1}{'ABC'[j]}-{lvl}", st, f"columns {lvl}", gx - 0.15, gy - 0.15, 0, 0.3, 0.3, 2.6, CONCRETE,
                ("Qto_ColumnBaseQuantities", [("m", "Length", 2.6), ("m3", "NetVolume", 0.3 * 0.3 * 2.6)]), "COLUMN")
    for j, gy in enumerate(grid_y):
        for i in range(3):
            box("IfcBeam", f"Beam {'ABC'[j]}{i + 1}-{lvl}", st, f"beams {lvl}", grid_x[i], gy - 0.15, 2.6, 6, 0.3, 0.4, CONCRETE,
                ("Qto_BeamBaseQuantities", [("m", "Length", 6.0), ("m3", "NetVolume", 6 * 0.3 * 0.4)]), "BEAM")
    top = "Roof slab" if lvl == "1" else "Floor slab 1"
    box("IfcSlab", top, st, f"slab {lvl}", -0.5, -0.5, 3.0, LX + 1, LY + 1, 0.2, CONCRETE,
        ("Qto_SlabBaseQuantities", [("m2", "NetArea", 19 * 13), ("m3", "NetVolume", 19 * 13 * 0.2)]), "ROOF" if lvl == "1" else "FLOOR")

    # Exterior walls between the columns, each with one window or the entrance door in an opening.
    for side, (n, horizontal) in {"south": (3, True), "north": (3, True), "west": (2, False), "east": (2, False)}.items():
        for i in range(n):
            length, t = 5.7, 0.2
            along = 6 * i + 0.15
            if horizontal:
                x, y, dx, dy = along, (0 if side == "south" else LY) - t / 2, length, t
            else:
                x, y, dx, dy = (0 if side == "west" else LX) - t / 2, along, t, length
            is_door = lvl == "G" and side == "south" and i == 1
            ow, oh, oz = (1.2, 2.1, 0.0) if is_door else (2.4, 1.4, 0.9)
            name = f"Exterior wall {side} {i + 1}-{lvl}"
            wall = box("IfcWall", name, st, f"exterior walls {lvl}", x, y, 0, dx, dy, 2.6, WALL,
                       ("Qto_WallBaseQuantities", [("m", "Length", length), ("m2", "NetSideArea", length * 2.6 - ow * oh), ("m3", "NetVolume", (length * 2.6 - ow * oh) * t)]),
                       "STANDARD", ("Pset_WallCommon", {"IsExternal": True, "LoadBearing": False}))
            off = (length - ow) / 2
            ox, oy, odx, ody = (x + off, y - 0.05, ow, t + 0.1) if horizontal else (x - 0.05, y + off, t + 0.1, ow)
            opening = box("IfcOpeningElement", f"Opening {side} {i + 1}-{lvl}", st, None, ox, oy, oz, odx, ody, oh, None, void_of=wall)
            fx, fy, fdx, fdy = (x + off, y + 0.07, ow, 0.06) if horizontal else (x + 0.07, y + off, 0.06, ow)
            cls = "IfcDoor" if is_door else "IfcWindow"
            fill = box(cls, f"{'Entrance door' if is_door else f'Window {side} {i + 1}'}-{lvl}", st, f"{'doors' if is_door else 'windows'} {lvl}", fx, fy, oz, fdx, fdy, oh, WOOD if is_door else GLASS)
            f.createIfcRelFillsElement(guid("fill" + fill.GlobalId), None, None, None, opening, fill)

    for i, gx in enumerate((6, 12)):
        y0, length = 0.15, 5.7
        wall = box("IfcWall", f"Partition {i + 1}-{lvl}", st, f"partitions {lvl}", gx - 0.05, y0, 0, 0.1, length, 2.6, PLASTER,
                   ("Qto_WallBaseQuantities", [("m", "Length", length), ("m2", "NetSideArea", length * 2.6 - 0.9 * 2.1), ("m3", "NetVolume", (length * 2.6 - 0.9 * 2.1) * 0.1)]),
                   "PARTITIONING", ("Pset_WallCommon", {"IsExternal": False, "LoadBearing": False}))
        opening = box("IfcOpeningElement", f"Opening partition {i + 1}-{lvl}", st, None, gx - 0.1, y0 + 2.4, 0, 0.2, 0.9, 2.1, None, void_of=wall)
        door = box("IfcDoor", f"Door {i + 1}-{lvl}", st, f"doors {lvl}", gx - 0.03, y0 + 2.4, 0, 0.06, 0.9, 2.1, WOOD)
        f.createIfcRelFillsElement(guid("fill" + door.GlobalId), None, None, None, opening, door)
    for i, gy in enumerate((3, 9)):
        box("IfcDuctSegment", f"Supply duct {i + 1}-{lvl}", st, f"ducts {lvl}", 1, gy, 2.65, 16, 0.4, 0.25, METAL,
            ("Qto_DuctSegmentBaseQuantities", [("m", "Length", 16.0)]), "RIGIDSEGMENT")
    for i in range(3):
        box("IfcCovering", f"Floor finish {i + 1}-{lvl}", st, f"floor finishes {lvl}", 6 * i + 0.15, 0.15, 0, 5.7, 11.7, 0.02, FLOOR,
            ("Qto_CoveringBaseQuantities", [("m2", "NetArea", 5.7 * 11.7)]), "FLOORING")

for st, els in contained.items():
    f.createIfcRelContainedInSpatialStructure(guid("in" + st.Name), None, None, None, els, st)

# ---- Schedule -------------------------------------------------------------------------------
working = f.createIfcWorkTime("Working week", "PREDICTED", None, f.createIfcRecurrencePattern("WEEKLY", None, [1, 2, 3, 4, 5], None, None, None, None, None), None, None)
exceptions = [f.createIfcWorkTime("Public holiday", "PREDICTED", None, None, d.isoformat(), d.isoformat()) for d in HOLIDAYS]
calendar = f.createIfcWorkCalendar(guid("calendar"), None, "Five-day week", None, None, "CAL-1", [working], exceptions, "FIRSTSHIFT")


def add_days(day, n):
    """The day n working days after `day` (day itself counts as 0)."""
    while day.weekday() > 4 or day in HOLIDAYS:
        day += timedelta(days=1)
    while n > 0:
        day += timedelta(days=1)
        if day.weekday() < 5 and day not in HOLIDAYS:
            n -= 1
    return day


# code, name, trade group, element group, start offset, working days, actual start and finish offsets
ACT = [
    ("1.1", "Footings", "Substructure", "footings", 0, 5, 0, 6), ("1.2", "Ground slab", "Substructure", "ground slab", 6, 4, 7, 4),
    ("2.1", "Columns ground floor", "Frame", "columns G", 10, 4, 11, 5), ("2.2", "Beams ground floor", "Frame", "beams G", 14, 4, 16, 4),
    ("2.3", "Floor slab 1", "Frame", "slab G", 18, 5, 20, None), ("2.4", "Columns first floor", "Frame", "columns 1", 25, 4, None, None),
    ("2.5", "Beams first floor", "Frame", "beams 1", 29, 4, None, None), ("2.6", "Roof slab", "Frame", "slab 1", 33, 5, None, None),
    ("3.1", "Exterior walls ground floor", "Envelope", "exterior walls G", 25, 6, None, None), ("3.2", "Windows ground floor", "Envelope", "windows G", 31, 3, None, None),
    ("3.3", "Exterior walls first floor", "Envelope", "exterior walls 1", 40, 6, None, None), ("3.4", "Windows first floor", "Envelope", "windows 1", 46, 3, None, None),
    ("4.1", "Ducts ground floor", "Interior", "ducts G", 34, 3, None, None), ("4.2", "Partitions ground floor", "Interior", "partitions G", 35, 3, None, None),
    ("4.3", "Doors ground floor", "Interior", "doors G", 38, 1, None, None), ("4.4", "Floor finishes ground floor", "Interior", "floor finishes G", 39, 4, None, None),
    ("4.5", "Ducts first floor", "Interior", "ducts 1", 49, 3, None, None), ("4.6", "Partitions first floor", "Interior", "partitions 1", 50, 3, None, None),
    ("4.7", "Doors first floor", "Interior", "doors 1", 53, 1, None, None), ("4.8", "Floor finishes first floor", "Interior", "floor finishes 1", 54, 4, None, None),
]
LINKS = [
    ("1.1", "1.2", "FINISH_START", 1), ("1.2", "2.1", "FINISH_START", 0), ("2.1", "2.2", "FINISH_START", 0), ("2.2", "2.3", "FINISH_START", 0),
    ("2.3", "2.4", "FINISH_START", 2), ("2.4", "2.5", "FINISH_START", 0), ("2.5", "2.6", "FINISH_START", 0), ("2.3", "3.1", "FINISH_START", 2),
    ("3.1", "3.2", "FINISH_START", 0), ("2.6", "3.3", "FINISH_START", 2), ("3.3", "3.4", "FINISH_START", 0), ("3.2", "4.1", "FINISH_START", 0),
    ("4.1", "4.2", "START_START", 1), ("4.2", "4.3", "FINISH_START", 0), ("4.3", "4.4", "FINISH_START", 0), ("3.4", "4.5", "FINISH_START", 0),
    ("4.5", "4.6", "START_START", 1), ("4.5", "4.6", "FINISH_FINISH", 1), ("4.6", "4.7", "FINISH_START", 0), ("4.7", "4.8", "FINISH_START", 0), ("4.8", "5.1", "FINISH_START", 0),
]
FINISH = 58


def stamp(day, end=False):
    return datetime(day.year, day.month, day.day, 17 if end else 8).isoformat()


def task_time(start, days, actual_start=None, actual_days=None):
    s = add_days(START, start)
    e = add_days(START, start + max(days, 1) - 1) if days else s
    a = add_days(START, actual_start) if actual_start is not None else None
    b = add_days(START, actual_start + actual_days - 1) if actual_days else None
    return f.create_entity("IfcTaskTime", DurationType="WORKTIME", ScheduleDuration=f"P{days}D", ScheduleStart=stamp(s), ScheduleFinish=stamp(e, bool(days)),
                           ActualStart=stamp(a) if a else None, ActualFinish=stamp(b, True) if b else None)


plan = f.createIfcWorkPlan(guid("plan"), None, "Construction plan", None, None, "WP-1", stamp(START), None, None, None, None, stamp(START), None, "PLANNED")
schedule = f.createIfcWorkSchedule(guid("schedule"), None, "Baseline schedule", None, None, "WS-1", stamp(START), None, None, None, None, stamp(START), stamp(add_days(START, FINISH - 1), True), "PLANNED")
f.createIfcRelAggregates(guid("plan-schedule"), None, None, None, plan, [schedule])
tasks, parents = {}, {}
for code, name, trade, group, start, days, a_start, a_days in ACT:
    status = "COMPLETED" if a_days else "STARTED" if a_start is not None else "NOTSTARTED"
    t = f.create_entity("IfcTask", GlobalId=guid("task" + code), Name=name, Identification=code, Status=status, IsMilestone=False, TaskTime=task_time(start, days, a_start, a_days), PredefinedType="CONSTRUCTION")
    tasks[code] = t
    parents.setdefault(trade, []).append(t)
    f.create_entity("IfcRelAssignsToProcess", GlobalId=guid("assign" + code), RelatedObjects=groups[group], RelatingProcess=t)
handover = f.create_entity("IfcTask", GlobalId=guid("task5.1"), Name="Handover", Identification="5.1", Status="NOTSTARTED", IsMilestone=True, TaskTime=task_time(FINISH, 0), PredefinedType="CONSTRUCTION")
tasks["5.1"] = handover
summaries = []
for n, (trade, kids) in enumerate(parents.items()):
    p = f.create_entity("IfcTask", GlobalId=guid("summary" + trade), Name=trade, Identification=str(n + 1), IsMilestone=False, PredefinedType="CONSTRUCTION")
    f.createIfcRelNests(guid("nest" + trade), None, None, None, p, kids)
    summaries.append(p)
f.create_entity("IfcRelAssignsToControl", GlobalId=guid("in-schedule"), RelatedObjects=summaries + [handover], RelatingControl=schedule)
f.create_entity("IfcRelAssignsToControl", GlobalId=guid("calendar-of"), RelatedObjects=[schedule], RelatingControl=calendar)
for a, b, kind, lag in LINKS:
    lag_time = f.create_entity("IfcLagTime", LagValue=f.createIfcDuration(f"P{lag}D"), DurationType="WORKTIME") if lag else None
    f.create_entity("IfcRelSequence", GlobalId=guid(f"seq{a}{b}{kind}"), RelatingProcess=tasks[a], RelatedProcess=tasks[b], TimeLag=lag_time, SequenceType=kind)

f.header.file_name.name = "Sample4D.ifc"
f.header.file_name.author = ("BIM2SIM",)
f.header.file_name.organization = ("BIM2SIM, MIT licence",)
target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path(__file__).resolve().parent.parent / "assets" / "ifc" / "Sample4D.ifc"
target.write_text(f.to_string(), encoding="ascii", newline="\n")
print(f"{target}: {len(f.by_type('IfcElement')) - len(f.by_type('IfcOpeningElement'))} elements, {len(tasks)} tasks, {len(LINKS)} links")
