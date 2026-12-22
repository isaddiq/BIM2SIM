"""Remove the reuse survey of the parent project from the Research centre sample.

BIM2SIM derives from BIM2REUSE, whose sample model carried one illustrative
`BIM2REUSE_ReuseSurvey` property set per component. This script deletes those property sets,
the relationships that attach them and the properties only they use, and renames the
"BIM2REUSE" labels in the header, the project name and the classification.

IfcOpenShell only finds what to delete. The file itself is edited line by line, so every other
line, including geometry, GlobalIds and base quantities, stays byte for byte the same. It works
only on files with one entity per line, and stops if that does not hold.

Usage (needs `pip install ifcopenshell`):
    python scripts/clean_research_centre.py old.ifc assets/ifc/ResearchCentre.ifc
"""
import re
import sys

import ifcopenshell

PSET = "BIM2REUSE_ReuseSurvey"


def ids_to_remove(model):
    psets = [p for p in model.by_type("IfcPropertySet") if p.Name == PSET]
    remove = {p.id() for p in psets}
    for pset in psets:
        for rel in pset.DefinesOccurrence:
            remove.add(rel.id())
    for pset in psets:
        for prop in pset.HasProperties:
            if {ref.id() for ref in model.get_inverse(prop)} <= remove:
                remove.add(prop.id())
    return len(psets), remove


def main(src, dst):
    model = ifcopenshell.open(src)
    n_psets, remove = ids_to_remove(model)
    with open(src, "rb") as f:
        lines = f.read().split(b"\n")
    entity = re.compile(rb"#(\d+)\s*=")
    kept, dropped, renamed = [], 0, 0
    for line in lines:
        m = entity.match(line)
        if m and int(m.group(1)) in remove:
            if not line.rstrip().endswith(b";"):
                raise SystemExit(f"#{m.group(1).decode()} spans several lines; not supported")
            dropped += 1
            continue
        new = line.replace(b"BIM2REUSE", b"BIM2SIM")
        renamed += new != line
        kept.append(new)
    if dropped != len(remove):
        raise SystemExit(f"Found {dropped} of {len(remove)} lines to delete")
    with open(dst, "wb") as f:
        f.write(b"\n".join(kept))
    print(f"{n_psets} property sets removed ({dropped} lines), {renamed} lines renamed")


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    main(sys.argv[1], sys.argv[2])
