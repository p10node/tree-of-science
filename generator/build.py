#!/usr/bin/env python3
"""Lay out the Tree of Science and write what the website draws.

    python3 generator/build.py verify          # geometric self-check of the layout; exit code 1 if it fails
    python3 generator/build.py export OUTDIR   # scene.json + credits.json (the site reads them from public/data)
    python3 generator/build.py stats           # layout numbers only

Input: data/nodes_*.txt and data/edges_*.txt (see model.py for the format), data/portraits.json.
Standard library only.

How the layout works
- Cards are placed in a grid: time slots left to right (eras, not to scale), fields top to bottom.
- Every link is routed at right angles: out of the source's right side, down a private track in the
  corridor between two columns, along a private track in the channel between two fields, and into the
  target from the left. No line runs behind a card and no two lines share a track.
- Every label is a small box in the gutter left of its target: "source → what was passed on".
  Boxes are stacked, so they cannot overlap each other, a card, or a foreign line.
`verify` checks exactly these promises on the planned geometry.
"""
import collections
import json
import math
import os
import sys
import unicodedata

import model

HERE = os.path.dirname(os.path.abspath(__file__))
PORTRAITS = os.path.join(model.DATA, "portraits.json")

# ───────────────────────── look ─────────────────────────
# The layout was first made for a whiteboard, where one design unit was drawn as SCALE pixels and a
# connector left its port by 24 px before turning. Both numbers still shape the text metrics and the
# margins, so they stay as they are: changing them moves every card.
SCALE = 0.54
ELBOW = 24 / SCALE

TIER = {
    1: dict(tf=26, sf=16, pad=14, tw=320, ptw=235, photo=(92, 115), sw=4.0),
    2: dict(tf=19, sf=13.5, pad=11, tw=262, ptw=195, photo=(68, 85), sw=2.5),
    3: dict(tf=15.5, sf=12.5, pad=9, tw=226, ptw=170, photo=(52, 65), sw=1.6),
}
HEX_CUT, SLANT, POINT, EAR = 20.0, 22.0, 24.0, 20.0
LH = 1.3             # client line height

LBW = 204            # width of a label box
LPADX, LPADY = 8, 6  # text inset inside a label box
LABEL_FS = 14
ROW_GAP = 8          # between two label rows of one node
THIN_ROW = 16        # row of an unlabelled edge
FAN = 62             # label boxes → node (the arrows fan in here)
PITCH = 10           # distance between two parallel bus tracks
OUTM = ELBOW + 8     # node column → first corridor track
INM = ELBOW + 8      # last corridor track → label boxes of the next column
MID = 14             # between the left-hand and right-hand track groups of a corridor
GAPY = 30            # between the footprints of two stacked nodes
BAND_PAD = 24
CH_PAD = 30          # free rim above/below the tracks of a channel
CH_MIN = 36
ERA_GAP = 170
CAP_DEFAULT = 900    # soft limit for the height of one band inside one time slot
CAP = {b: 1300 for b in ("phys.qm", "phys.nuc", "bio.gen", "phys.em", "astro.cos", "med.germ", "cs.theory", "math.alg", "ctx.ev")}
MAX_SPAN = [1200, 500, 60, 40, 22, 12, 14, 14]   # max years covered by one slot, per era

SHORT = {  # how a node is named when it is cited as a source in a label box
    "principia": "Principia", "elements": "Euclid's Elements", "almagest": "Almagest", "de_rev": "De revolutionibus",
    "aljabr": "al-Khwarizmi's Algebra", "maxwell1865": "Maxwell's field theory", "riemann_hab": "Riemann's 1854 lecture",
    "sr1905": "Special relativity", "gr1915": "General relativity", "traite": "Lavoisier's Traité",
    "new_system": "Dalton's atomic theory", "origin": "Origin of Species", "mendel1866": "Mendel's paper",
    "fabrica": "Vesalius' Fabrica", "de_motu": "De Motu Cordis", "qanun": "Canon of Medicine", "manazir": "Book of Optics",
    "turing1936": "On Computable Numbers", "shannon1948": "Shannon's information theory", "shannon1937": "Shannon's thesis",
    "edvac": "EDVAC report", "dialogo": "Galileo's Dialogo", "discorsi": "Galileo's Discorsi", "sidereus": "Sidereus Nuncius",
    "astronomia_nova": "Astronomia nova", "harmonices": "Harmonices Mundi", "rudolphine": "Rudolphine Tables",
    "mec_celeste": "Mécanique céleste", "mecanique": "Mécanique analytique", "fourier_heat": "Fourier's heat theory",
    "carnot1824": "Carnot's Réflexions", "treatise": "Maxwell's Treatise", "traite_lumiere": "Huygens' Traité",
    "brahmasphuta": "Brahmagupta's treatise", "lovelace_notes": "Lovelace's Notes", "laws_thought": "Boole's Laws of Thought",
    "turing1950": "Turing's 1950 paper", "transformer": "Transformer paper", "what_is_life": "What Is Life?",
    "principles_geology": "Lyell's Principles", "theory_earth": "Hutton's Theory", "systema": "Systema Naturae",
    "historia_animalium": "Historia Animalium", "malthus": "Malthus' Essay", "lamarck": "Lamarck", "smith_map": "Smith's map",
    "nature_bond": "Pauling's book", "sceptical": "Sceptical Chymist", "disquisitiones": "Disquisitiones", "pm": "Principia Mathematica",
    "begriffsschrift": "Begriffsschrift", "ars_magna": "Ars Magna", "ars_conjectandi": "Ars Conjectandi", "b2fh": "B²FH paper",
    "endless_frontier": "Bush report", "silent_spring": "Silent Spring", "micrographia": "Micrographia", "opticks": "Newton's Opticks",
    "de_magnete": "De Magnete", "conics": "Apollonius' Conics", "liber_abaci": "Liber Abaci", "geometrie": "La Géométrie",
    "sushruta": "Sushruta Samhita", "ww1": "World War I", "ww2": "World War II", "nazi1933": "Nazi purge of 1933",
    "slow_neutrons": "Slow neutrons", "house_wisdom": "House of Wisdom", "alexandria": "Library of Alexandria",
    "franco_prussian": "Franco-Prussian War", "second_industrial": "Second Industrial Rev.", "rockefeller": "Rockefeller Foundation",
    "ptr": "PTR, Berlin", "civil_war": "English Civil War", "egypt_exp": "Egyptian expedition", "greenwich": "Greenwich Observatory",
    "acad_sciences": "Académie des sciences", "universities": "Universities", "exploration": "Ocean voyages",
    "state_needs": "Farming states", "patronage": "Court patronage", "calculus": "Calculus", "oxygen": "Oxygen",
    "expanding": "Expanding universe", "black_holes": "Black holes", "dark_matter": "Dark matter", "neutrino": "Neutrino",
    "structure": "Structural chemistry", "greenhouse": "Greenhouse effect", "epr": "Entanglement", "public_key": "Public-key crypto",
    "llm": "Language models", "variolation": "Variolation", "second_law": "Second law", "brownian": "Brownian motion",
    "noneuclid": "Non-Euclidean geometry", "geocentric": "Geocentric model", "aristotle_physics": "Aristotle's physics",
}


# ───────────────────────── text metrics ─────────────────────────
def cw(ch):
    if ch in " \u00a0":
        return 0.28
    if unicodedata.category(ch) == "Mn":
        return 0.0
    if ch in "ilIj.,:;'|!·’‘":
        return 0.27
    if ch in "ftr()[]\"“”-°/":
        return 0.37
    if ch in "mwMW":
        return 0.86
    if ch in "→←↔⇒⇌":
        return 1.0
    if ch in "–":
        return 0.58
    if ch in "²³⁰¹⁴⁵⁶⁷⁸⁹₂₃″′":
        return 0.42
    if ch.isdigit():
        return 0.62
    if ch.isupper():
        return 0.69
    return 0.56


def text_w(s, size, bold=False):
    px = size * SCALE   # system fonts track small sizes looser, so small text is relatively wider
    loose = 1.12 if px < 9 else (1.09 if px < 13 else (1.05 if px < 17 else 1.0))
    return sum(cw(c) for c in s) * size * (1.06 if bold else 1.0) * loose


def wrap(s, maxw, size, bold=False):
    if not s:
        return []
    lines, cur = [], ""
    for word in s.split(" "):
        trial = (cur + " " + word) if cur else word
        if cur and text_w(trial, size, bold) > maxw:
            lines.append(cur)
            cur = word
        else:
            cur = trial
    lines.append(cur)
    return lines


def short_name(n):
    if n["id"] in SHORT:
        return SHORT[n["id"]]
    t = n["title"]
    while t.endswith(")") and " (" in t:
        t = t[:t.rindex(" (")]
    for sep in (" – ", ": "):
        if sep in t and len(t) > 30:
            t = t.split(sep)[0]
    if len(t) > 30:
        t = t[:29].rsplit(" ", 1)[0] + "…"
    return t


# ───────────────────────── node geometry ─────────────────────────
def qcurve(p0, p1, p2, n=8):
    return [((1 - t) ** 2 * p0[0] + 2 * (1 - t) * t * p1[0] + t * t * p2[0],
             (1 - t) ** 2 * p0[1] + 2 * (1 - t) * t * p1[1] + t * t * p2[1]) for t in [i / n for i in range(1, n + 1)]]


def num(v):
    s = f"{v:.4f}".rstrip("0").rstrip(".")
    return s if s else "0"


def shape_of(kind, w, h):
    """-> (element type, props extras, normalized outline polygon)."""
    if kind == "P":
        return "roundRect", {}, [(0, 0), (1, 0), (1, 1), (0, 1)]
    if kind == "I":
        return "rect", {}, [(0, 0), (1, 0), (1, 1), (0, 1)]
    if kind in ("D", "F"):
        c = HEX_CUT / w
        poly = [(c, 0), (1 - c, 0), (1, .5), (1 - c, 1), (c, 1), (0, .5)]
    elif kind == "X":
        s = SLANT / w
        poly = [(s, 0), (1, 0), (1 - s, 1), (0, 1)]
    elif kind == "M":
        p = POINT / w
        poly = [(0, 0), (1 - p, 0), (1, .5), (1 - p, 1), (0, 1)]
    elif kind == "W":
        f, g = EAR / w, EAR / h
        poly = [(0, 0), (1 - f, 0), (1, g), (1, 1), (0, 1)]
    elif kind == "E":
        r = min(h * 0.5, 46) / w
        path = (f"M{num(r)} 0 L{num(1 - r)} 0 Q1 0 1 0.5 Q1 1 {num(1 - r)} 1 "
                f"L{num(r)} 1 Q0 1 0 0.5 Q0 0 {num(r)} 0 Z")
        poly = [(r, 0), (1 - r, 0)] + qcurve((1 - r, 0), (1, 0), (1, .5)) + qcurve((1, .5), (1, 1), (1 - r, 1)) \
            + [(r, 1)] + qcurve((r, 1), (0, 1), (0, .5)) + qcurve((0, .5), (0, 0), (r, 0))
        return "shape", {"kind": "custom", "path": path, "name": "pill"}, poly
    else:
        raise ValueError(kind)
    path = "M" + " L".join(f"{num(x)} {num(y)}" for x, y in poly) + " Z"
    return "shape", {"kind": "custom", "path": path, "name": {"D": "hex", "F": "hex", "X": "slant", "M": "tag", "W": "page"}[kind]}, poly


def port_on(poly, side, f):
    """Point of the outline on `side` at fraction f along that side (normalized coords)."""
    hits = []
    n = len(poly)
    for i in range(n):
        (x1, y1), (x2, y2) = poly[i], poly[(i + 1) % n]
        if side in "lr":
            if (y1 - f) * (y2 - f) <= 0 and y1 != y2:
                hits.append(x1 + (x2 - x1) * (f - y1) / (y2 - y1))
        else:
            if (x1 - f) * (x2 - f) <= 0 and x1 != x2:
                hits.append(y1 + (y2 - y1) * (f - x1) / (x2 - x1))
    if not hits:
        hits = [0.0 if side in "lt" else 1.0]
    v = min(hits) if side in "lt" else max(hits)
    v = min(1.0, max(0.0, v))
    return (v, f) if side in "lr" else (f, v)


def measure(n, has_photo, tier=None):
    t = TIER[tier or n["tier"]]
    kind = n["kind"]
    title = n["title"] + (f" ({n['life']})" if kind == "P" else "")
    person = kind == "P"
    maxw = t["ptw"] if (person and has_photo) else t["tw"]
    tl = wrap(title, maxw, t["tf"], True)
    sl = wrap(n["sub"], maxw, t["sf"], False)
    tw_ = max([text_w(l, t["tf"], True) for l in tl] + [text_w(l, t["sf"]) for l in sl] + [60])
    th_title = len(tl) * t["tf"] * LH
    th_sub = len(sl) * t["sf"] * LH
    gap = 5 if sl else 0
    th = th_title + gap + th_sub
    pad = t["pad"]
    box = {"tl": tl, "sl": sl, "t": t}
    if person:
        pw, ph = t["photo"] if has_photo else (0, 0)
        g = 12 if has_photo else 0
        w = pad + pw + g + tw_ + pad
        h = max(ph, th) + 2 * pad
        box.update(photo=(pad, (h - ph) / 2, pw, ph) if has_photo else None, align="left", tx=pad + pw + g, tw=tw_)
    else:
        ex = {"D": HEX_CUT * .75, "F": HEX_CUT * .75, "X": SLANT * .65, "M": POINT * .5, "W": EAR * .2, "E": 18, "I": 0}[kind]
        w = tw_ + 2 * pad + 2 * ex
        h = th + 2 * pad
        shift = -POINT * .25 if kind == "M" else (-EAR * .15 if kind == "W" else 0)
        box.update(photo=None, align="center", tx=pad + ex + shift, tw=tw_)
    w, h = math.ceil(w), math.ceil(h)
    ty = (h - th) / 2
    box.update(w=w, h=h, ty=ty, sy=ty + th_title + gap, th_title=th_title, th_sub=th_sub)
    n["box"] = box
    n["w"], n["h"] = w, h
    _, _, n["poly"] = shape_of(kind, w, h)


# ───────────────────────── planning ─────────────────────────
def fmt_year(y):
    return f"{-y} BC" if y < 0 else str(y)


LANE_IDX = {lane: i for i, (lane, _) in enumerate(model.LANES)}
BAND_IDS = [b for b, _ in model.BANDS]
LANE_BANDS = {lane: [b for b in BAND_IDS if b.split(".")[0] == lane] for lane, _ in model.LANES}
NL = len(model.LANES)


def make_slots(nodes, order, idx, height):
    slots = []
    for era in range(len(model.ERAS)):
        ids = sorted([i for i in order if nodes[i]["era"] == era], key=lambda i: (nodes[i]["year"], idx[i]))
        cur = None
        for y in sorted({nodes[i]["year"] for i in ids}):
            group = [i for i in ids if nodes[i]["year"] == y]
            add = collections.Counter()
            for i in group:
                add[nodes[i]["band"]] += height(i) + GAPY
            close = cur is None
            if cur is not None:
                if y - cur["y0"] > MAX_SPAN[era]:
                    close = True
                for b, a in add.items():
                    if cur["h"][b] > 0 and cur["h"][b] + a - GAPY > CAP.get(b, CAP_DEFAULT):
                        close = True
            if close:
                cur = {"era": era, "ids": [], "h": collections.Counter(), "y0": y, "y1": y}
                slots.append(cur)
            cur["ids"] += group
            cur["y1"] = y
            for b, a in add.items():
                cur["h"][b] += a
    for si, s in enumerate(slots):
        per = collections.defaultdict(list)
        for i in s["ids"]:
            per[nodes[i]["band"]].append(i)
        s["stacks"] = per
        for b, ids in per.items():
            for k, i in enumerate(ids):
                nodes[i]["slot"], nodes[i]["stack"] = si, k
    return slots


def classify(nodes, edges):
    routes = []
    for e in edges:
        a, b = e["a"], e["b"]
        if e["type"] in model.UNDIRECTED and nodes[a]["slot"] > nodes[b]["slot"]:
            a, b = b, a
        A, B = nodes[a], nodes[b]
        ka, kb = A["slot"], B["slot"]
        if ka == kb and A["band"] == B["band"] and B["stack"] == A["stack"] + 1 and not e["label"]:
            kind = "adj"
        elif kb == ka + 1:
            kind = "near"
        elif kb > ka + 1:
            kind = "far"
        elif kb == ka:
            kind = "u"
        else:
            kind = "back"
        routes.append({"e": e, "a": a, "b": b, "kind": kind})
    return routes


def structural_pos(n):
    bands = LANE_BANDS[n["lane"]]
    return LANE_IDX[n["lane"]] + (bands.index(n["band"]) + 0.5) / len(bands) + n["stack"] * 0.001


def assign_dirs(nodes, routes, lane_box=None):
    for r in routes:
        if r["kind"] == "adj":
            continue
        A, B = nodes[r["a"]], nodes[r["b"]]
        la, lb = LANE_IDX[A["lane"]], LANE_IDX[B["lane"]]
        if lane_box is None:
            pa, pb = structural_pos(A), structural_pos(B)
            mid = lb + 0.5
        else:
            pa, pb = A["cy"], B["cy"]
            mid = sum(lane_box[B["lane"]]) / 2
        if r["kind"] in ("far", "back"):
            if la < lb:
                ch, d = lb, "U"
            elif la > lb:
                ch, d = lb + 1, "D"
            else:
                top = (pa + pb) / 2 <= mid
                ch, d = (lb, "U") if top else (lb + 1, "D")
            r["ch"] = ch
        else:
            d = "U" if pa <= pb else "D"
        r["dir"] = d


def build_rows(nodes, routes):
    for n in nodes.values():
        n["rows_U"], n["rows_D"], n["rows_O"] = [], [], []
    for r in routes:
        if r["kind"] == "adj":
            continue
        e = r["e"]
        A, B = nodes[r["a"]], nodes[r["b"]]
        if e["label"]:
            label = e["label"] + (" ?" if e["unsure"] and not e["label"].rstrip().endswith("?") else "")
            head = ("↔\u00a0" + short_name(A)) if e["type"] in model.UNDIRECTED else (short_name(A) + "\u00a0→")
            hl = wrap(head, LBW - 2 * LPADX, LABEL_FS, True)
            bl = wrap(label, LBW - 2 * LPADX, LABEL_FS)
            lines = hl + bl
            h = len(lines) * LABEL_FS * LH + 2 * LPADY
        else:
            lines, hl, bl, h = None, None, None, THIN_ROW
        row = {"r": r, "h": h, "lines": lines, "head": hl, "body": bl}
        r["row"] = row
        (B["rows_U"] if r["dir"] == "U" else B["rows_D"]).append(row)
        if r["kind"] in ("u", "back"):
            orow = {"r": r, "h": THIN_ROW}
            r["orow"] = orow
            A["rows_O"].append(orow)
    for n in nodes.values():
        hu = sum(x["h"] + ROW_GAP for x in n["rows_U"])
        hd = sum(x["h"] + ROW_GAP for x in n["rows_D"])
        no = len(n["rows_O"])
        n["thin"] = min(THIN_ROW, 0.7 * n["h"] / no) if no else 0
        ob = no * n["thin"]
        if ob == 0:
            tot = max(0.0, hu + hd - ROW_GAP)
            n["up"] = n["down"] = max(n["h"] / 2, tot / 2)
        else:
            n["up"] = max(n["h"] / 2, ob / 2 + hu)
            n["down"] = max(n["h"] / 2, ob / 2 + hd)
        n["fp"] = n["up"] + n["down"]


def first_fit(tracks, lo, hi, pad=0.0):
    """tracks: list of lists of (lo, hi). Returns index of the first track free over [lo, hi]."""
    for i, tr in enumerate(tracks):
        if all(hi + pad < a or b + pad < lo for a, b in tr):
            tr.append((lo, hi))
            return i
    tracks.append([(lo, hi)])
    return len(tracks) - 1


def alloc_channels(nodes, routes):
    per = collections.defaultdict(list)
    for r in routes:
        if r["kind"] not in ("far", "back"):
            continue
        ka, kb = nodes[r["a"]]["slot"], nodes[r["b"]]["slot"]
        r["c0"], r["c1"] = (ka, kb - 1) if r["kind"] == "far" else (kb - 1, ka - 1)
        la, lb = LANE_IDX[nodes[r["a"]]["lane"]], LANE_IDX[nodes[r["b"]]["lane"]]
        ch = r["ch"]
        src_above, tgt_above = la <= ch - 1, lb <= ch - 1
        r["pool"] = "T" if src_above else "B"
        r["ushape"] = src_above == tgt_above
        per[ch].append(r)
    counts = {}
    for ch, lst in per.items():
        n = {}
        for pool in "TB":
            tracks = []
            for r in sorted((x for x in lst if x["pool"] == pool), key=lambda x: (not x["ushape"], x["c1"] - x["c0"], x["c0"])):
                r["ch_i"] = first_fit(tracks, r["c0"], r["c1"])
            n[pool] = len(tracks)
        counts[ch] = (n["T"], n["B"])
    return counts


def layout_y(nodes, slots, ch_counts):
    n_era = len(model.ERAS)
    need = collections.Counter()
    for s in slots:
        for b, ids in s["stacks"].items():
            hh = sum(nodes[i]["fp"] for i in ids) + GAPY * (len(ids) - 1)
            need[(s["era"], b)] = max(need[(s["era"], b)], hh)
    lane_h = {}
    for lane, bs in LANE_BANDS.items():
        lane_h[lane] = max([sum(need[(e, b)] + 2 * BAND_PAD for b in bs if need[(e, b)] > 0) for e in range(n_era)] + [200])
    y = 0.0
    ch_box, band_y, band_h, lane_box = {}, {}, {}, {}
    for li, (lane, _) in enumerate(model.LANES):
        nt, nb = ch_counts.get(li, (0, 0))
        hch = max(CH_MIN, 2 * CH_PAD + (nt + nb) * PITCH) if nt + nb else CH_MIN
        ch_box[li] = (y, y + hch)
        y += hch
        top = y
        for e in range(n_era):
            live = [b for b in LANE_BANDS[lane] if need[(e, b)] > 0]
            if not live:
                continue
            slack = lane_h[lane] - sum(need[(e, b)] + 2 * BAND_PAD for b in live)
            yy = top
            for b in live:
                hh = need[(e, b)] + 2 * BAND_PAD + slack / len(live)
                band_y[(e, b)], band_h[(e, b)] = yy, hh
                yy += hh
        y = top + lane_h[lane]
        lane_box[lane] = (top, y)
    nt, nb = ch_counts.get(NL, (0, 0))
    hch = max(CH_MIN, 2 * CH_PAD + (nt + nb) * PITCH) if nt + nb else CH_MIN
    ch_box[NL] = (y, y + hch)
    total_h = y + hch
    for s in slots:
        for b, ids in s["stacks"].items():
            stack_h = sum(nodes[i]["fp"] for i in ids) + GAPY * (len(ids) - 1)
            yy = band_y[(s["era"], b)] + (band_h[(s["era"], b)] - stack_h) / 2
            for i in ids:
                n = nodes[i]
                n["cy"] = yy + n["up"]
                n["y"] = n["cy"] - n["h"] / 2
                yy += n["fp"] + GAPY
    return dict(ch_box=ch_box, band_y=band_y, band_h=band_h, lane_box=lane_box, h=total_h)


def ch_track_y(r, L):
    top, bot = L["ch_box"][r["ch"]]
    return top + CH_PAD + r["ch_i"] * PITCH if r["pool"] == "T" else bot - CH_PAD - r["ch_i"] * PITCH


def place_rows(nodes, routes, L):
    for r in routes:
        if r["kind"] in ("far", "back"):
            r["ych"] = ch_track_y(r, L)

    def arrival(row):
        r = row["r"]
        return (r["ych"] if r["kind"] in ("far", "back") else nodes[r["a"]]["cy"], nodes[r["a"]]["slot"])

    for n in nodes.values():
        U = sorted(n["rows_U"], key=arrival)
        D = sorted(n["rows_D"], key=arrival)
        O = sorted(n["rows_O"], key=lambda o: (o["r"].get("ych", nodes[o["r"]["b"]]["cy"])))
        cy = n["cy"]
        if not O:
            rows = U + D
            tot = sum(x["h"] for x in rows) + ROW_GAP * max(0, len(rows) - 1)
            y = cy - tot / 2
            for x in rows:
                x["cy"] = y + x["h"] / 2
                y += x["h"] + ROW_GAP
        else:
            ob = len(O) * n["thin"]
            y = cy - ob / 2
            for o in O:
                o["cy"] = y + n["thin"] / 2
                y += n["thin"]
            y = cy - ob / 2 - ROW_GAP
            for x in reversed(U):
                x["cy"] = y - x["h"] / 2
                y -= x["h"] + ROW_GAP
            y = cy + ob / 2 + ROW_GAP
            for x in D:
                x["cy"] = y + x["h"] / 2
                y += x["h"] + ROW_GAP
        n["rows_U"], n["rows_D"], n["rows_O"] = U, D, O
        # Ports. A row beside the node enters through the left side; a row above the node's top edge enters
        # through the top edge (the higher the row, the further right), a row below through the bottom edge.
        # That keeps the fan of arrows open instead of crowding them onto one short side.
        for o in O:
            o["pf"] = min(max((o["cy"] - n["y"]) / n["h"], 0.08), 0.92)
        top_rows = [x for x in U + D if x["cy"] + x["h"] / 2 <= n["y"] - 4]
        bot_rows = [x for x in U + D if x["cy"] - x["h"] / 2 >= n["y"] + n["h"] + 4]
        side_rows = [x for x in U + D if x not in top_rows and x not in bot_rows]
        for rows, side in ((sorted(top_rows, key=lambda x: -x["cy"]), "t"), (sorted(bot_rows, key=lambda x: x["cy"]), "b")):
            k = len(rows)
            for j, x in enumerate(rows):
                x["side"] = side
                x["pf"] = 0.2 if k == 1 else 0.09 + 0.33 * j / (k - 1)
        lo, hi = 0.14, 0.86
        if O:
            f0 = min(max((O[0]["cy"] - n["thin"] / 2 - n["y"]) / n["h"], lo), hi)
            f1 = min(max((O[-1]["cy"] + n["thin"] / 2 - n["y"]) / n["h"], lo), hi)
            groups = [([x for x in side_rows if x["cy"] < cy], lo, max(lo, f0 - 0.05)),
                      ([x for x in side_rows if x["cy"] >= cy], min(hi, f1 + 0.05), hi)]
        else:
            groups = [(side_rows, lo, hi)]
        for rows, a, b in groups:
            rows.sort(key=lambda x: x["cy"])
            k = len(rows)
            for j, x in enumerate(rows):
                x["side"] = "l"
                natural = (x["cy"] - n["y"]) / n["h"]
                if a <= natural <= b and all(a <= (q["cy"] - n["y"]) / n["h"] <= b for q in rows):
                    f = natural                      # the whole group sits beside the node: straight arrows
                else:
                    f = (a + b) / 2 if k == 1 else a + (b - a) * j / (k - 1)
                x["pf"] = f
    # ports on the right side, ordered by where the edge is heading
    out = collections.defaultdict(list)
    for r in routes:
        if r["kind"] in ("near", "far"):
            tgt = r["ych"] if r["kind"] == "far" else r["row"]["cy"]
            out[r["a"]].append((tgt, nodes[r["b"]]["slot"], id(r), r))
    for nid, lst in out.items():
        lst.sort()
        k = len(lst)
        for j, (_, _, _, r) in enumerate(lst):
            r["sf"] = 0.5 if k == 1 else 0.2 + 0.6 * j / (k - 1)


def alloc_corridors(nodes, routes, n_slots):
    """Vertical tracks. Corridor c lies right of column c (c = -1: left of the first column)."""
    segs = collections.defaultdict(lambda: {"L": [], "R": []})
    for r in routes:
        k = r["kind"]
        if k == "adj":
            continue
        A, B = nodes[r["a"]], nodes[r["b"]]
        ka, kb = A["slot"], B["slot"]
        ry = r["row"]["cy"]
        if k in ("near", "far"):
            r["py"] = A["y"] + r["sf"] * A["h"]
        else:
            r["py"] = r["orow"]["cy"]
        if k == "near":
            segs[ka]["L"].append((r, "t1", r["py"], ry, r["py"]))
        elif k == "far":
            segs[ka]["L"].append((r, "t1", r["py"], r["ych"], r["py"]))
            segs[kb - 1]["R"].append((r, "t2", r["ych"], ry, ry))
        elif k == "u":
            segs[ka - 1]["R"].append((r, "t1", r["py"], ry, ry))
        else:
            segs[ka - 1]["R"].append((r, "t1", r["py"], r["ych"], r["py"]))
            segs[kb - 1]["R"].append((r, "t2", r["ych"], ry, ry))
    counts = {}
    for c in range(-1, n_slots):
        s = segs[c]
        # left group: entered from the left at `anchor`; the lower source takes the track nearer its column
        tracks = []
        down = sorted((x for x in s["L"] if x[3] >= x[2]), key=lambda x: -x[4])
        up = sorted((x for x in s["L"] if x[3] < x[2]), key=lambda x: x[4])
        for r, key, y0, y1, _ in down + up:
            r[key] = ("L", first_fit(tracks, min(y0, y1), max(y0, y1), 9))
        nl = len(tracks)
        # right group: leaves to the right at `anchor`; the upper row takes the track nearer the boxes
        tracks = []
        down = sorted((x for x in s["R"] if x[4] >= min(x[2], x[3]) + 1e-6 and x[4] >= max(x[2], x[3]) - 1e-6), key=lambda x: x[4])
        rest = sorted((x for x in s["R"] if x not in down), key=lambda x: -x[4])
        for r, key, y0, y1, _ in down + rest:
            r[key] = ("R", first_fit(tracks, min(y0, y1), max(y0, y1), 9))
        counts[c] = (nl, len(tracks))
    return counts


def layout_x(nodes, slots, cor):
    """x of gutters, node columns and corridor tracks."""
    x = 0.0
    era_edge = {}
    geo = {}

    def corridor(c, x0, extra):
        nl, nr = cor.get(c, (0, 0))
        w = OUTM + nl * PITCH + (MID if nl and nr else 0) + nr * PITCH + INM + extra
        geo[("cor", c)] = (x0, x0 + w, nl, nr, extra)
        return w

    x += corridor(-1, x, 0)
    for k, s in enumerate(slots):
        s["gx"] = x
        s["nx"] = x + LBW + FAN
        s["nw"] = max(nodes[i]["w"] for i in s["ids"])
        for i in s["ids"]:
            nodes[i]["x"] = s["nx"]
        x = s["nx"] + s["nw"]
        last_of_era = k + 1 < len(slots) and slots[k + 1]["era"] != s["era"]
        x0 = x
        x += corridor(k, x, ERA_GAP if last_of_era else 0)
        if last_of_era:
            nl = cor.get(k, (0, 0))[0]
            era_edge[s["era"]] = x0 + OUTM + nl * PITCH + ERA_GAP / 2
    return geo, era_edge, x


def track_x(geo, c, t):
    x0, x1, nl, nr, extra = geo[("cor", c)]
    pool, i = t
    return x0 + OUTM + i * PITCH if pool == "L" else x1 - INM - i * PITCH


def plan(nodes, order, edges, photos, verbose=False):
    idx = {nid: i for i, nid in enumerate(order)}
    for nid in order:
        measure(nodes[nid], nid in photos)
    slots = make_slots(nodes, order, idx, lambda i: nodes[i]["h"] * 1.25)
    for it in range(3):          # footprints depend on the columns and the columns on the footprints
        routes = classify(nodes, edges)
        assign_dirs(nodes, routes)
        build_rows(nodes, routes)
        slots = make_slots(nodes, order, idx, lambda i: nodes[i]["fp"])
    routes = classify(nodes, edges)
    assign_dirs(nodes, routes)
    build_rows(nodes, routes)
    ch_counts = alloc_channels(nodes, routes)
    L = layout_y(nodes, slots, ch_counts)
    # second pass with real positions: pick the nearer channel, the real arrival side
    assign_dirs(nodes, routes, L["lane_box"])
    build_rows(nodes, routes)
    ch_counts = alloc_channels(nodes, routes)
    L = layout_y(nodes, slots, ch_counts)
    place_rows(nodes, routes, L)
    cor = alloc_corridors(nodes, routes, len(slots))
    geo, era_edge, total_w = layout_x(nodes, slots, cor)
    L.update(slots=slots, routes=routes, cor=cor, geo=geo, era_edge=era_edge, w=total_w, ch_counts=ch_counts)
    # era boxes
    L["era_box"] = {}
    left = geo[("cor", -1)][0] - 30
    for e in range(len(model.ERAS)):
        right = era_edge.get(e, total_w + 30)
        L["era_box"][e] = (left, right)
        left = right
    # polylines of every route
    for r in routes:
        A, B = nodes[r["a"]], nodes[r["b"]]
        k = r["kind"]
        if k == "adj":
            r["pts"] = [(A["x"] + A["w"] / 2, A["y"] + A["h"]), (B["x"] + B["w"] / 2, B["y"])]
            continue
        row = r["row"]
        sb = slots[B["slot"]]
        bx = sb["gx"]                                  # left edge of the label boxes of B's column
        row["x"] = bx
        ry = row["cy"]
        if k in ("near", "far"):
            px, py = port_on(A["poly"], "r", r["sf"])
            r["pa"] = (round(px, 4), round(py, 4))
            p0 = (A["x"] + px * A["w"], A["y"] + py * A["h"])
        else:
            f = r["orow"]["pf"]
            px, py = port_on(A["poly"], "l", f)
            r["pa"] = (round(px, 4), round(py, 4))
            p0 = (A["x"] + px * A["w"], A["y"] + py * A["h"])
        r["p0"] = p0
        if k == "near":
            xt = track_x(geo, A["slot"], r["t1"])
            r["xt1"] = xt
            r["pts"] = [p0, (xt, p0[1]), (xt, ry), (bx, ry)]
        elif k == "u":
            xt = track_x(geo, A["slot"] - 1, r["t1"])
            r["xt1"] = xt
            r["pts"] = [p0, (xt, p0[1]), (xt, ry), (bx, ry)]
        else:
            c1 = A["slot"] if k == "far" else A["slot"] - 1
            xa = track_x(geo, c1, r["t1"])
            xb = track_x(geo, B["slot"] - 1, r["t2"])
            r["xt1"], r["xt2"] = xa, xb
            r["pts"] = [p0, (xa, p0[1]), (xa, r["ych"]), (xb, r["ych"]), (xb, ry), (bx, ry)]
        # fan: label box → node
        fx, fy = port_on(B["poly"], row["side"], row["pf"])
        r["pb"] = (round(fx, 4), round(fy, 4))
        r["fan"] = [(bx + LBW, ry), (B["x"] + fx * B["w"], B["y"] + fy * B["h"])]
    if verbose:
        kc = collections.Counter(r["kind"] for r in routes)
        print("routes:", dict(kc))
        print("corridor tracks (L,R) max:", max(a for a, b in cor.values()), max(b for a, b in cor.values()),
              " avg total:", round(sum(a + b for a, b in cor.values()) / len(cor), 1))
        print("channel tracks (T,B):", {k: v for k, v in sorted(ch_counts.items())})
    return L


# ───────────────────────── commands ─────────────────────────
def load_photos():
    """People who have a portrait: id -> {file, width, height, …}. A card with a portrait is laid out wider."""
    if os.path.exists(PORTRAITS):
        return json.load(open(PORTRAITS, encoding="utf-8"))
    return {}


def cmd_stats():
    nodes, order, edges = model.load()
    L = plan(nodes, order, edges, load_photos(), verbose=True)
    lanes = {lane: round(b - a) for lane, (a, b) in L["lane_box"].items()}
    widths = [round(L["geo"][("cor", c)][1] - L["geo"][("cor", c)][0]) for c in range(-1, len(L["slots"]))]
    print(f"design {L['w']:.0f} x {L['h']:.0f}; time slots={len(L['slots'])}")
    print("  field heights:", lanes)
    print("  channel heights:", [round(b - a) for a, b in L["ch_box"].values()])
    print("  corridor widths: min/avg/max", min(widths), round(sum(widths) / len(widths)), max(widths))



def seg_hits_rect(p, q, r, inset=1.5):
    """Does segment p-q pass through the inside of rect r = (x0, y0, x1, y1)?"""
    x0, y0, x1, y1 = r[0] + inset, r[1] + inset, r[2] - inset, r[3] - inset
    if x0 >= x1 or y0 >= y1:
        return False
    dx, dy = q[0] - p[0], q[1] - p[1]
    t0, t1 = 0.0, 1.0
    for d, lo, hi, o in ((dx, x0, x1, p[0]), (dy, y0, y1, p[1])):
        if abs(d) < 1e-9:
            if o <= lo or o >= hi:
                return False
        else:
            a, b = (lo - o) / d, (hi - o) / d
            if a > b:
                a, b = b, a
            t0, t1 = max(t0, a), min(t1, b)
            if t0 >= t1:
                return False
    return True


def cmd_verify():
    """Check on the planned geometry what the design promises."""
    nodes, order, edges = model.load()
    L = plan(nodes, order, edges, load_photos())
    node_r = {nid: (n["x"], n["y"], n["x"] + n["w"], n["y"] + n["h"]) for nid, n in nodes.items()}
    box_r = {}
    for i, r in enumerate(L["routes"]):
        if "row" in r and r["row"]["lines"]:
            row = r["row"]
            box_r[i] = (row["x"], row["cy"] - row["h"] / 2, row["x"] + LBW, row["cy"] + row["h"] / 2)

    def overlap(a, b):
        return min(a[2], b[2]) - max(a[0], b[0]) > 0.5 and min(a[3], b[3]) - max(a[1], b[1]) > 0.5

    bl = list(box_r.items())
    grid = collections.defaultdict(list)
    G = 600
    for i, b in bl:
        for gx in range(int(b[0] // G), int(b[2] // G) + 1):
            for gy in range(int(b[1] // G), int(b[3] // G) + 1):
                grid[(gx, gy)].append(i)
    ll = set()
    for cell in grid.values():
        for a in range(len(cell)):
            for b in range(a + 1, len(cell)):
                if overlap(box_r[cell[a]], box_r[cell[b]]):
                    ll.add((cell[a], cell[b]))
    ln = [(i, nid) for i, b in bl for nid, nr in node_r.items() if overlap(b, nr)]
    nn = [(a, b) for ai, a in enumerate(order) for b in order[ai + 1:] if overlap(node_r[a], node_r[b])]
    line_box, line_node = [], []
    vsegs, hsegs = collections.defaultdict(list), collections.defaultdict(list)
    for i, r in enumerate(L["routes"]):
        segs = list(zip(r["pts"], r["pts"][1:])) + ([tuple(r["fan"])] if "fan" in r else [])
        for p, q in segs:
            for j, b in bl:
                if j != i and seg_hits_rect(p, q, b):
                    line_box.append((r["a"], r["b"], L["routes"][j]["a"], L["routes"][j]["b"]))
            for nid, nr in node_r.items():
                if nid not in (r["a"], r["b"]) and seg_hits_rect(p, q, nr):
                    line_node.append((r["a"], r["b"], nid))
        for p, q in zip(r["pts"], r["pts"][1:]):
            if abs(p[0] - q[0]) < 1e-6 and abs(p[1] - q[1]) > 1:
                vsegs[round(p[0], 1)].append((min(p[1], q[1]), max(p[1], q[1]), i))
            elif abs(p[1] - q[1]) < 1e-6 and abs(p[0] - q[0]) > 1:
                hsegs[round(p[1], 1)].append((min(p[0], q[0]), max(p[0], q[0]), i))
    shared = 0
    for d in (vsegs, hsegs):
        for lst in d.values():
            lst.sort()
            for (a0, a1, i), (b0, b1, j) in zip(lst, lst[1:]):
                if i != j and b0 < a1 - 2:
                    shared += 1
    # crossings between perpendicular segments of different links (legible, but worth knowing)
    print(f"labels: {len(bl)}  label/label overlaps: {len(ll)}  label/node overlaps: {len(ln)}  node/node overlaps: {len(nn)}")
    print(f"links running through a foreign label box: {len(line_box)}  through a foreign node: {len(line_node)}")
    print(f"pairs of links sharing a stretch of the same track: {shared}")
    for name, lst in (("line/box", line_box), ("line/node", line_node), ("label/node", ln)):
        for item in lst[:12]:
            print("   ", name, item)
    return not (ll or ln or nn or line_box or line_node or shared)


def cmd_export(outdir):
    """Write the planned layout, in design units, for the website.

    scene.json: cards with their wrapped text, links with their polylines and label boxes, eras, fields, slots.
    credits.json: portrait sources. Portrait files live in public/portraits, named as in data/portraits.json.
    """
    nodes, order, edges = model.load()
    photos = load_photos()
    L = plan(nodes, order, edges, photos)

    def r1(v):
        return round(v, 1)

    def flat(pts):
        return [r1(c) for p in pts for c in p]

    n_out = []
    for nid in order:
        n, b = nodes[nid], nodes[nid]["box"]
        d = {"id": nid, "kind": n["kind"], "tier": n["tier"], "year": n["year"], "band": n["band"], "title": n["title"],
             "short": short_name(n), "sub": n["sub"], "x": r1(n["x"]), "y": r1(n["y"]), "w": n["w"], "h": n["h"], "tl": b["tl"], "sl": b["sl"],
             "tx": r1(b["tx"]), "ty": r1(b["ty"]), "sy": r1(b["sy"]), "tw": r1(b["tw"])}
        if n["kind"] == "P":
            d["life"], d["wiki"] = n["life"], n["wiki"]
        if b["photo"]:
            d["photo"] = [r1(v) for v in b["photo"]]
            if nid in photos:
                d["img"] = {"file": photos[nid]["file"], "w": photos[nid]["width"], "h": photos[nid]["height"]}
        n_out.append(d)
    e_out = []
    for r in L["routes"]:
        e = r["e"]
        d = {"a": r["a"], "b": r["b"], "type": e["type"], "label": e["label"]}
        if e["unsure"]:
            d["unsure"] = True
        pts = list(r["pts"])
        if r["kind"] != "adj":
            row = r["row"]
            if row["lines"]:
                d["box"] = [r1(row["x"]), r1(row["cy"] - row["h"] / 2), LBW, r1(row["h"])]
                d["head"], d["body"] = row["head"], row["body"]
            else:
                pts.append(r["fan"][0])      # no box: the line runs straight through its own row of the gutter
            d["fan"] = flat(r["fan"])
        d["pts"] = flat(pts)
        e_out.append(d)
    names = dict(model.BANDS)
    scene = {
        "meta": {
            "x0": r1(L["era_box"][0][0]), "y0": 0, "x1": r1(L["w"] + 30), "y1": r1(L["h"]),
            "lbw": LBW, "labelFs": LABEL_FS, "lpadx": LPADX, "lpady": LPADY, "lh": LH,
            "tiers": {str(k): {"tf": t["tf"], "sf": t["sf"], "sw": t["sw"]} for k, t in TIER.items()},
            "kinds": model.KINDS, "linkTypes": model.ETYPES, "bandNames": names,
        },
        "eras": [{"name": model.ERAS[i][2], "short": model.ERA_SHORT[i], "x0": r1(L["era_box"][i][0]), "x1": r1(L["era_box"][i][1])}
                 for i in range(len(model.ERAS))],
        "lanes": [{"id": lane, "name": name, "y0": r1(L["lane_box"][lane][0]), "y1": r1(L["lane_box"][lane][1])}
                  for lane, name in model.LANES],
        "bands": [{"id": b, "era": e, "y0": r1(L["band_y"][(e, b)]), "h": r1(L["band_h"][(e, b)])}
                  for e in range(len(model.ERAS)) for b in BAND_IDS if (e, b) in L["band_y"]],
        "slots": [{"era": s["era"], "x": r1(s["nx"]), "w": s["nw"], "gx": r1(s["gx"]), "from": s["y0"], "to": s["y1"]}
                  for s in L["slots"]],
        "nodes": n_out,
        "edges": e_out,
    }
    credits = []
    tsv = os.path.join(model.DATA, "portrait_credits.tsv")
    if os.path.exists(tsv):
        rows = [ln.rstrip("\n").split("\t") for ln in open(tsv, encoding="utf-8") if ln.strip()]
        for row in rows[1:]:
            row += [""] * (5 - len(row))
            nid, page, image, lic, artist = row[:5]
            if nid not in nodes or nid not in photos:
                continue
            half = len(artist) // 2
            if artist and len(artist) % 2 == 0 and artist[:half] == artist[half:]:
                artist = artist[:half]               # the scraped credit sometimes repeats itself
            if len(artist) > 120:
                artist = artist[:119].rstrip() + "…"
            credits.append({"id": nid, "name": nodes[nid]["title"], "page": page, "image": image, "license": lic, "artist": artist})
    os.makedirs(outdir, exist_ok=True)
    for name, obj in (("scene.json", scene), ("credits.json", credits)):
        with open(os.path.join(outdir, name), "w", encoding="utf-8") as f:
            json.dump(obj, f, ensure_ascii=False, separators=(",", ":"))
    print(f"exported {len(n_out)} nodes, {len(e_out)} links, {sum('box' in d for d in e_out)} label boxes, "
          f"{sum('img' in d for d in n_out)} portraits, {len(credits)} credits -> {outdir}")
    print(f"  design size {scene['meta']['x1'] - scene['meta']['x0']:.0f} x {scene['meta']['y1']:.0f}")


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else ""
    if cmd == "verify":
        sys.exit(0 if cmd_verify() else 1)
    elif cmd == "export" and len(sys.argv) > 2:
        cmd_export(sys.argv[2])
    elif cmd == "stats":
        cmd_stats()
    else:
        raise SystemExit(__doc__)
