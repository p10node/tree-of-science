#!/usr/bin/env python3
"""Portraits and a life-date check for every person card. Run it after adding or renaming a person.

    python3 generator/fetch_portraits.py

- downloads, for each person without one, the lead image of their English Wikipedia article
  (250 px thumbnail, free images only) into public/portraits/
- writes data/portraits.json (file, source, pixel size) and data/portrait_credits.tsv (licence, author)
- compares the `life` field of data/nodes_*.txt with the birth and death years on Wikidata and
  prints every disagreement; it changes nothing in the data

Standard library only. It talks to en.wikipedia.org and www.wikidata.org.
"""
import json
import os
import re
import struct
import time
import urllib.parse
import urllib.request

import model

UA = {"User-Agent": "tree-of-science-generator/1.0 (https://github.com/p10node/tree-of-science)"}
HERE = os.path.dirname(os.path.abspath(__file__))
IMG_DIR = os.path.join(HERE, "..", "public", "portraits")


def get(url, params=None, binary=False):
    if params:
        url += "?" + urllib.parse.urlencode(params)
    last = None
    for attempt in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=40) as r:
                data = r.read()
                return data if binary else json.loads(data)
        except Exception as e:  # noqa: BLE001
            time.sleep(2 + attempt * 3)
            last = e
    raise RuntimeError(f"GET failed {url[:120]}: {last}")


def chunks(seq, n):
    for i in range(0, len(seq), n):
        yield seq[i:i + n]


def life_years(life):
    """'~570–~495 BC' -> (-570, -495); '1943–' -> (1943, None); 'fl. ~300 BC' -> (None, None)."""
    if life.startswith("fl."):
        return None, None
    bc_all = life.strip().endswith("BC")
    parts = re.split(r"[–-]", life.replace("BC", "").strip())
    out = []
    for p in parts[:2]:
        m = re.search(r"\d+", p)
        out.append((-int(m.group()) if bc_all else int(m.group())) if m else None)
    while len(out) < 2:
        out.append(None)
    return out[0], out[1]


def wd_year(claims, prop):
    for c in claims.get(prop, []):
        try:
            t = c["mainsnak"]["datavalue"]["value"]["time"]  # +1643-01-04T00:00:00Z / -0384-00-00T..
            sign = -1 if t[0] == "-" else 1
            return sign * int(t[1:].split("-")[0])
        except (KeyError, ValueError):
            continue
    return None


def extension(data):
    """File extension for image bytes, from their signature (a thumbnail's URL does not always tell)."""
    for signature, ext in ((b"\x89PNG\r\n\x1a\n", ".png"), (b"\xff\xd8", ".jpg"), (b"GIF8", ".gif")):
        if data.startswith(signature):
            return ext
    raise ValueError("not a PNG, JPEG or GIF image")


def image_size(path):
    """(width, height) of a PNG, GIF or JPEG file, read from its header."""
    with open(path, "rb") as f:
        head = f.read(26)
        if head[:8] == b"\x89PNG\r\n\x1a\n":
            return struct.unpack(">II", head[16:24])
        if head[:4] == b"GIF8":
            return struct.unpack("<HH", head[6:10])
        if head[:2] != b"\xff\xd8":
            raise ValueError(f"not a PNG, GIF or JPEG: {path}")
        f.seek(2)
        while True:
            marker = f.read(2)
            if len(marker) < 2 or marker[0] != 0xFF:
                raise ValueError(f"no size found in {path}")
            if marker[1] in (0xD8, 0x01) or 0xD0 <= marker[1] <= 0xD7:
                continue
            (length,) = struct.unpack(">H", f.read(2))
            if 0xC0 <= marker[1] <= 0xCF and marker[1] not in (0xC4, 0xC8, 0xCC):   # a start-of-frame segment
                height, width = struct.unpack(">HH", f.read(5)[1:])
                return width, height
            f.seek(length - 2, 1)


def main():
    os.makedirs(IMG_DIR, exist_ok=True)
    nodes, order, _ = model.load()
    people = [nodes[n] for n in order if nodes[n]["kind"] == "P"]
    info = {}
    for group in chunks(people, 40):
        d = get("https://en.wikipedia.org/w/api.php", {
            "action": "query", "format": "json", "redirects": 1, "titles": "|".join(p["wiki"] for p in group),
            "prop": "pageimages|pageprops", "piprop": "thumbnail|name", "pithumbsize": 250, "pilimit": 50,
            "ppprop": "wikibase_item"})
        q = d["query"]
        alias = {r["from"]: r["to"] for r in q.get("normalized", []) + q.get("redirects", [])}
        pages = {p.get("title"): p for p in q["pages"].values()}
        for p in group:
            t = p["wiki"]
            for _ in range(3):
                t = alias.get(t, t)
            pg = pages.get(t)
            if not pg or "missing" in pg:
                print(f"!! no wikipedia page for {p['id']} ({p['wiki']})")
                continue
            info[p["id"]] = {"page": t, "qid": pg.get("pageprops", {}).get("wikibase_item"),
                             "thumb": pg.get("thumbnail", {}).get("source"), "image": pg.get("pageimage")}
        time.sleep(0.5)

    # life dates against Wikidata
    ent = {}
    for group in chunks([v["qid"] for v in info.values() if v["qid"]], 45):
        d = get("https://www.wikidata.org/w/api.php", {"action": "wbgetentities", "format": "json",
                                                        "ids": "|".join(group), "props": "claims"})
        ent.update(d["entities"])
        time.sleep(0.5)
    print("== life-date check (ours vs Wikidata) ==")
    mismatches = 0
    for p in people:
        i = info.get(p["id"])
        if not i or not i["qid"]:
            print(f"?? {p['id']}: no Wikidata item")
            continue
        claims = ent[i["qid"]]["claims"]
        born, died = wd_year(claims, "P569"), wd_year(claims, "P570")
        ours_born, ours_died = life_years(p["life"])
        tol = 12 if ("~" in p["life"] or "BC" in p["life"]) else 0
        bad = []
        if ours_born is not None and born is not None and abs(ours_born - born) > tol:
            bad.append(f"born ours {ours_born} vs Wikidata {born}")
        if ours_died is not None and died is not None and abs(ours_died - died) > tol:
            bad.append(f"died ours {ours_died} vs Wikidata {died}")
        if ours_died is None and died is not None and not p["life"].startswith("fl."):
            bad.append(f"we say alive, Wikidata died {died}")
        if ours_died is not None and died is None and ours_born is not None and ours_born > 1900:
            bad.append(f"we say died {ours_died}, Wikidata has no death date")
        if bad:
            mismatches += 1
            print(f"MISMATCH {p['id']} [{p['life']}]: " + "; ".join(bad))
    print(f"people={len(people)} mismatches={mismatches}")

    # portraits
    out = {}
    for p in people:
        i = info.get(p["id"])
        if not i or not i["thumb"]:
            print(f"-- no portrait: {p['id']}")
            continue
        path = next((c for c in (os.path.join(IMG_DIR, p["id"] + e) for e in (".jpg", ".png", ".gif")) if os.path.exists(c)), None)
        if path is None:
            data = get(i["thumb"], binary=True)
            path = os.path.join(IMG_DIR, p["id"] + extension(data))
            with open(path, "wb") as f:
                f.write(data)
            print(f"   downloaded {os.path.basename(path)}")
            time.sleep(0.35)
        width, height = image_size(path)
        out[p["id"]] = {"file": os.path.basename(path), "page": i["page"], "image": i["image"], "width": width, "height": height}
    with open(os.path.join(model.DATA, "portraits.json"), "w", encoding="utf-8") as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    print(f"portraits: {len(out)}/{len(people)}")

    # credits
    meta = {}
    for group in chunks(sorted({v["image"] for v in out.values() if v["image"]}), 40):
        d = get("https://en.wikipedia.org/w/api.php", {
            "action": "query", "format": "json", "titles": "|".join("File:" + f for f in group),
            "prop": "imageinfo", "iiprop": "extmetadata",
            "iiextmetadatafilter": "LicenseShortName|Artist|Credit"})
        for pg in d["query"]["pages"].values():
            em = (pg.get("imageinfo") or [{}])[0].get("extmetadata", {})
            clean = lambda s: re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", s or "")).strip()[:160]  # noqa: E731
            name = pg["title"].split(":", 1)[1].replace(" ", "_")
            meta[name] = (clean(em.get("LicenseShortName", {}).get("value")), clean(em.get("Artist", {}).get("value")))
        time.sleep(0.5)
    rows = []
    for pid, v in out.items():
        lic, artist = meta.get((v["image"] or "").replace(" ", "_"), ("", ""))
        rows.append(f"{pid}\t{v['page']}\t{v['image']}\t{lic}\t{artist}")
    with open(os.path.join(model.DATA, "portrait_credits.tsv"), "w", encoding="utf-8") as f:
        f.write("id\twikipedia_page\tcommons_file\tlicense\tartist\n" + "\n".join(rows) + "\n")
    licences = {}
    for r in rows:
        licences[r.split("\t")[3]] = licences.get(r.split("\t")[3], 0) + 1
    print("licences:", licences)


if __name__ == "__main__":
    main()
