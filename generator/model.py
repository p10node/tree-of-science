"""Load + validate the science-tree dataset (data/nodes_*.txt, data/edges_*.txt). English edition.

Run directly to print a validation report:  python3 model.py
"""
import collections
import glob
import os

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(HERE, "data")

KINDS = {
    "P": "Scientist",
    "W": "Work",
    "D": "Discovery, theory",
    "F": "Superseded theory",
    "X": "Key experiment or observation",
    "I": "Invention, instrument, technique",
    "M": "Institutional milestone",
    "E": "Context event",
}

ETYPES = {
    "au": "author",
    "pre": "prerequisite",
    "inf": "influence",
    "tool": "enabling tool",
    "data": "data for",
    "ctx+": "context that pushed",
    "ctx-": "context that hindered",
    "ref": "refutes / replaces",
    "uni": "unifies / generalises",
    "men": "teacher → student",
    "col": "collaborators",
    "sim": "simultaneous / priority dispute",
}
UNDIRECTED = {"col", "sim"}

# (band id, band label) in top→bottom order; lane = prefix before "."
BANDS = [
    ("ctx.ev", "Historical events"),
    ("ctx.inst", "Institutions, big projects"),
    ("math.geo", "Geometry, analysis"),
    ("math.alg", "Number, algebra, logic, probability"),
    ("astro.sol", "Solar system, celestial mechanics"),
    ("astro.cos", "Stars, galaxies, cosmos"),
    ("phys.mech", "Mechanics, relativity"),
    ("phys.em", "Optics, electromagnetism"),
    ("phys.qm", "Heat, quantum"),
    ("phys.nuc", "Atoms, nuclei, particles"),
    ("chem.atom", "Elements, structure of matter"),
    ("chem.react", "Reactions, bonding, materials"),
    ("earth.geo", "Geology, climate"),
    ("bio.evo", "Classification, evolution"),
    ("bio.cell", "Cells, microbes, physiology"),
    ("bio.gen", "Genetics, molecular biology"),
    ("med.body", "Anatomy, physiology, clinic"),
    ("med.germ", "Infection, vaccines, drugs"),
    ("cs.theory", "Theory of computation, AI"),
    ("cs.hw", "Computers, networks"),
    ("tools.obs", "Instruments for observing and measuring"),
    ("tools.tech", "Engineering, energy, materials"),
]
LANES = [
    ("ctx", "CONTEXT"),
    ("math", "MATHEMATICS & LOGIC"),
    ("astro", "ASTRONOMY & COSMOLOGY"),
    ("phys", "PHYSICS"),
    ("chem", "CHEMISTRY & MATERIALS"),
    ("earth", "EARTH SCIENCE"),
    ("bio", "BIOLOGY"),
    ("med", "MEDICINE"),
    ("cs", "COMPUTING & INFORMATION"),
    ("tools", "TOOLS & ENABLING TECHNOLOGY"),
]
ERAS = [
    (-3500, 500, "1 · ANTIQUITY (→ 500)"),
    (500, 1450, "2 · MIDDLE AGES (500–1450)"),
    (1450, 1700, "3 · RENAISSANCE & SCIENTIFIC REVOLUTION (1450–1700)"),
    (1700, 1800, "4 · ENLIGHTENMENT (1700–1800)"),
    (1800, 1900, "5 · 19TH CENTURY (1800–1900)"),
    (1900, 1945, "6 · 1900–1945"),
    (1945, 2000, "7 · 1945–2000"),
    (2000, 2030, "8 · 2000 → TODAY"),
]
ERA_SHORT = ["1 Antiquity", "2 Middle Ages", "3 Renaissance – Scientific Rev.", "4 Enlightenment", "5 19th century",
             "6 1900–1945", "7 1945–2000", "8 2000→"]


def era_of(year):
    for i, (a, b, _) in enumerate(ERAS):
        if a <= year < b:
            return i
    raise ValueError(year)


def load():
    nodes, order = {}, []
    for path in sorted(glob.glob(os.path.join(DATA, "nodes_*.txt"))):
        for ln, raw in enumerate(open(path, encoding="utf-8"), 1):
            line = raw.rstrip("\n")
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            f = line.split("|")
            where = f"{os.path.basename(path)}:{ln}"
            if len(f) < 7:
                raise SystemExit(f"{where}: too few fields: {line}")
            kind, nid, year, band, tier, title, sub = f[:7]
            if kind not in KINDS:
                raise SystemExit(f"{where}: bad kind {kind}")
            if nid in nodes:
                raise SystemExit(f"{where}: duplicate id {nid}")
            if band not in dict(BANDS):
                raise SystemExit(f"{where}: bad band {band}")
            n = {"id": nid, "kind": kind, "year": int(year), "band": band, "lane": band.split(".")[0],
                 "tier": int(tier), "title": title.strip(), "sub": sub.strip(), "where": where}
            if kind == "P":
                if len(f) < 9:
                    raise SystemExit(f"{where}: person needs life|wiki")
                n["life"] = f[7].strip()
                n["wiki"] = f[8].strip()
            n["era"] = era_of(n["year"])
            nodes[nid] = n
            order.append(nid)
    edges = []
    for path in sorted(glob.glob(os.path.join(DATA, "edges_*.txt"))):
        for ln, raw in enumerate(open(path, encoding="utf-8"), 1):
            line = raw.rstrip("\n")
            if not line.strip() or line.lstrip().startswith("#"):
                continue
            f = line.split("|", 3)
            where = f"{os.path.basename(path)}:{ln}"
            if len(f) < 3:
                raise SystemExit(f"{where}: too few fields: {line}")
            t, a, b = f[0].strip(), f[1].strip(), f[2].strip()
            label = f[3].strip() if len(f) > 3 else ""
            unsure = t.endswith("?")
            t = t.rstrip("?")
            if t not in ETYPES:
                raise SystemExit(f"{where}: bad edge type {t}")
            edges.append({"type": t, "a": a, "b": b, "label": label, "unsure": unsure, "where": where})
    return nodes, order, edges


def validate(nodes, order, edges, verbose=True):
    problems = []
    seen = set()
    indeg, deg = collections.Counter(), collections.Counter()
    for e in edges:
        for k in ("a", "b"):
            if e[k] not in nodes:
                problems.append(f"{e['where']}: unknown node '{e[k]}'")
        if e["a"] not in nodes or e["b"] not in nodes:
            continue
        key = (e["a"], e["b"])
        if key in seen:
            problems.append(f"{e['where']}: duplicate edge {key}")
        seen.add(key)
        a, b = nodes[e["a"]], nodes[e["b"]]
        if e["a"] == e["b"]:
            problems.append(f"{e['where']}: self loop")
        if e["type"] not in UNDIRECTED and e["type"] != "ref" and a["year"] > b["year"]:
            problems.append(f"{e['where']}: runs backward in time {a['id']}({a['year']}) → {b['id']}({b['year']})")
        if e["type"] == "ref" and a["year"] < b["year"]:
            problems.append(f"{e['where']}: ref should point new → old: {a['id']}({a['year']}) → {b['id']}({b['year']})")
        if e["type"] != "au" and not e["label"]:
            problems.append(f"{e['where']}: missing label {key}")
        indeg[e["b"]] += 1
        deg[e["a"]] += 1
        deg[e["b"]] += 1
        if e["type"] in UNDIRECTED:
            indeg[e["a"]] += 1
    isolated = [n for n in order if deg[n] == 0]
    no_in = [n for n in order if nodes[n]["kind"] in ("D", "W", "X", "I") and indeg[n] == 0 and nodes[n]["year"] > -500]
    if verbose:
        kc = collections.Counter(nodes[n]["kind"] for n in order)
        ec = collections.Counter(e["type"] for e in edges)
        print(f"nodes: {len(order)}  " + "  ".join(f"{k}={kc[k]}" for k in KINDS))
        print(f"edges: {len(edges)}  " + "  ".join(f"{k}={ec[k]}" for k in ETYPES))
        print("tiers:", dict(sorted(collections.Counter(nodes[n]["tier"] for n in order).items())))
        print("per lane:", dict(collections.Counter(nodes[n]["lane"] for n in order)))
        print("per era:", dict(sorted(collections.Counter(nodes[n]["era"] + 1 for n in order).items())))
        print("unsure edges:", sum(e["unsure"] for e in edges))
        print("longest labels:", sorted((len(e["label"]) for e in edges), reverse=True)[:8])
        print(f"\nPROBLEMS ({len(problems)}):")
        for p in problems:
            print("  ", p)
        print(f"\nisolated nodes ({len(isolated)}):", isolated)
        print(f"no incoming edge, kind D/W/X/I after 500 BC ({len(no_in)}):", no_in)
    return problems, isolated, no_in


if __name__ == "__main__":
    validate(*load())
