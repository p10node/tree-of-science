# The Tree of Science

[![CI](https://github.com/p10node/tree-of-science/actions/workflows/ci.yml/badge.svg)](https://github.com/p10node/tree-of-science/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/p10node/tree-of-science)](https://github.com/p10node/tree-of-science/releases)
[![Code: MIT](https://img.shields.io/badge/code-MIT-12161C)](LICENSE)
[![Data: CC BY 4.0](https://img.shields.io/badge/data-CC%20BY%204.0-12161C)](LICENSE-DATA.md)

Who built on what in science, and what pushed it: an explorable map from the first writing to today.

**Open it: <https://science.p10node.org/tree-of-science/>**

[![The map with everything general relativity built on lit up](docs/screenshot.jpg)](https://science.p10node.org/tree-of-science/#gr1915)

580 cards (scientists, works, discoveries, superseded theories, experiments, instruments, institutions,
events) and 938 links between them. Every link has a type (prerequisite, influence, enabling tool, data,
context that pushed or hindered, refutation, teacher and student) and a label that says what was passed on.
Time runs left to right in eight eras; each row is a field.

## What you can do with it

- **Follow a link.** Every link is drawn at right angles in a lane of its own and ends in a small box
  beside its target: "source → what was passed on". Hover or select a line and it lights up end to end.
- **Trace a lineage.** Select a card, then "All it built on": everything behind it lights up, back to the
  first writing. "All it led to" does the same forward.
- **Read from far away.** Hold Alt for a square magnifier, or rest the pointer on the time ruler or the
  field rail.
- **Browse instead.** The [index](https://science.p10node.org/tree-of-science/#/index) lists every card by
  field, sub-field, kind, era, or A to Z, and can light a whole category on the map.
- **Share anything.** A card, a link or a category each has an address. Every card also has a
  [plain page](https://science.p10node.org/tree-of-science/browse/) that works without JavaScript.

![The index: fields, kinds of card and eras](docs/index.jpg)

## How far to trust it

- The cards, the dates and the links were compiled with an AI model, then laid out by a script.
- The life dates of the 124 people were checked against Wikidata
  (`python3 generator/fetch_portraits.py` prints the comparison).
- The dates of works, discoveries and events were **not** checked one by one. Treat them as a starting
  point, and [correct what is wrong](#correcting-the-data).
- 12 links are marked `?` because historians dispute them. Which links are drawn at all is a judgement:
  a map this size leaves most of history out.

## Correcting the data

The cards and links are plain text in [generator/data](generator/data), one per line:

```text
D|periodic|1869|chem.atom|1|Periodic table (1869)|leaves gaps for undiscovered elements
pre|karlsruhe|periodic|agreed atomic weights → the pattern appears
```

Change a line, run `bun run data`, open a pull request. [CONTRIBUTING.md](CONTRIBUTING.md) has the format
and the rules. No time for that? [Open a correction](https://github.com/p10node/tree-of-science/issues/new?template=correction.yml)
or write to team@p10node.com.

## Run it

Needs [Bun](https://bun.sh) 1.4. Changing the data also needs Python 3 (standard library only; checked
with 3.12 and 3.15).

```sh
bun install
bun run dev          # the app, on DEV_PORT of .env
bun run build        # type-check, build the app, then the plain pages, sitemap and host files into dist/
bun run pages        # serve dist/ the way Cloudflare Pages will, on PAGES_PORT
bun run data         # regenerate public/data from generator/data
```

| Script               | What it does                                                            |
|----------------------|-------------------------------------------------------------------------|
| `bun run dev`        | Vite dev server                                                         |
| `bun run build`      | empties `dist/`, runs `tsc`, `vite build`, `scripts/build-site.ts`      |
| `bun run preview`    | serves the built app alone (without redirects and headers)              |
| `bun run pages`      | serves `dist/` with Cloudflare's local Pages runtime                    |
| `bun run typecheck`  | `tsc -b`                                                                |
| `bun run data`       | verifies the layout, writes `public/data/scene.json` and `credits.json` |
| `bun run data:check` | the same, and fails if the committed files were out of date (CI)        |

Ports are declared once, in `.env`. The dev server refuses to start without them instead of falling back
to a default port.

## How it is put together

The layout is computed ahead of time, not in the browser. `generator/build.py` places the cards in a grid
of time slots and fields, gives every link its own track in the corridors between columns and the channels
between fields, stacks the label boxes beside their targets, and then checks its own promises: no label
over another label or a card, no line through a foreign box or card, no two lines on the same stretch of
track. The site only draws what it is given.

| Path                           | Role                                                                    |
|--------------------------------|-------------------------------------------------------------------------|
| `generator/data/*.txt`         | the cards and the links: the source of everything                       |
| `generator/build.py`           | layout, self-check (`verify`), export to `public/data`                  |
| `generator/fetch_portraits.py` | portraits from Wikipedia, credits, life dates against Wikidata          |
| `public/data/scene.json`       | generated: positions and text of every card, link and label box         |
| `public/portraits/`            | portraits (Wikimedia Commons, their own licences)                       |
| `src/map/controller.ts`        | owns the canvas: camera, pointer / wheel / keyboard input, frame loop   |
| `src/map/render.ts`            | draws one frame: ground, links, label boxes, cards, names, rulers, lens |
| `src/map/paths.ts`             | static geometry as `Path2D` batches, built once                         |
| `src/lib/graph.ts`             | indices, lineage tracing                                                |
| `src/lib/groups.ts`            | the categories: fields, sub-fields, kinds of card, eras, turning points |
| `src/lib/route.ts`             | address ⇄ page                                                          |
| `src/components/*`             | search, detail panel, index pages, key, about, zoom bar, overview map   |
| `scripts/build-site.ts`        | plain page per card and category, sitemap, robots, redirects, headers   |
| `scripts/check-links.ts`       | every internal link of the build leads to a file                        |
| `site.json`                    | name, address, repository and contact of the site                       |

React never sees the camera: it tells the controller what is selected and listens for picks, so panning
and zooming do not re-render the interface. Static geometry is batched into a few dozen `Path2D` objects,
so a frame costs about the same at any zoom.

## Addresses

| Address                             | Shows                                       |
|-------------------------------------|---------------------------------------------|
| `/tree-of-science/`                 | the map                                     |
| `…/#newton`                         | the map, a card selected                    |
| `…/#calculus~principia`             | the map, a link selected                    |
| `…/#/field/phys`                    | the map, a category lit                     |
| `…/#/index`                         | the index                                   |
| `…/#/index/field/phys`              | the index, one category                     |
| `…/cards/newton/`                   | plain page of a card (no JavaScript needed) |
| `…/browse/`, `…/browse/field/phys/` | plain lists of the categories               |
| `…/sitemap.xml`                     | every plain page, for search engines        |

Category paths: `field/<id>`, `sub/<id>`, `kind/<plural>`, `era/<1-8>`, `turning-points`.

## Deploying

The site is static: `dist/` can go to any static host. This repository deploys it to
[Cloudflare Pages](https://pages.cloudflare.com). Its free plan covered a site like this when this was
written: check the current limits before relying on it.

`dist/` is laid out for one host, `science.p10node.org`, with the site in a folder:

```text
dist/
  _redirects          /  ->  /tree-of-science/  (302: the root is only lent to this site for now)
  _headers            caching
  robots.txt, 404.html
  tree-of-science/    the app, cards/, browse/, sitemap.xml
```

To move it, change `origin` and `path` in [site.json](site.json).

CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)) builds on every push and pull request. On `main`
it also deploys, once two repository secrets exist:

| Secret                  | Value                                                                     |
|-------------------------|---------------------------------------------------------------------------|
| `CLOUDFLARE_API_TOKEN`  | an API token with the permission Account → Cloudflare Pages → Edit        |
| `CLOUDFLARE_ACCOUNT_ID` | the account id (Cloudflare dashboard → Workers & Pages → right-hand side) |

The first deployment creates the Pages project (`science-p10node`, or the repository variable
`CLOUDFLARE_PAGES_PROJECT`). After it, add the custom domain once: Pages project → Custom domains →
`science.p10node.org`. Without the secrets the deploy job ends with a warning instead of failing, so forks
can run CI.

## Releases

Versions follow [semantic versioning](https://semver.org); changes are listed in
[CHANGELOG.md](CHANGELOG.md). To release: set `version` in `package.json`, add its section to the
changelog, then

```sh
git tag v1.2.3 && git push origin v1.2.3
```

The [release workflow](.github/workflows/release.yml) builds the site and attaches it to a GitHub release.

## Licence

- Code: [MIT](LICENSE).
- Cards, links, text: [CC BY 4.0](LICENSE-DATA.md). Credit "The Tree of Science, p10node".
- Portraits: Wikimedia Commons, each under its own licence, listed in
  [generator/data/portrait_credits.tsv](generator/data/portrait_credits.tsv).

## Contact

team@p10node.com
