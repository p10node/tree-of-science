# Contributing

Corrections are the most useful thing you can send: a wrong date, a description that misleads, a link
that should not be there, one that is missing. The dataset was compiled with an AI model and only partly
checked, so there is work to do.

## The quick way

[Open a correction](https://github.com/p10node/tree-of-science/issues/new?template=correction.yml) and say
what is wrong, what it should be, and where that can be read. Someone will make the change.

## Changing the data yourself

Everything on the map comes from the text files in [generator/data](generator/data).

### Cards: `nodes_*.txt`

```text
KIND|id|year|band|tier|title|subtitle
P|id|year|band|tier|name|subtitle|life|Wikipedia title
```

```text
D|periodic|1869|chem.atom|1|Periodic table (1869)|leaves gaps for undiscovered elements
P|newton|1672|phys.mech|1|Isaac Newton|Cambridge|1643–1727|Isaac Newton
```

| Field  | Meaning                                                                                                                                                      |
|--------|--------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `KIND` | `P` person, `W` work, `D` discovery or theory, `F` superseded theory, `X` experiment or observation, `I` invention or instrument, `M` institution, `E` event |
| `id`   | lower case, digits and `_`; it becomes the card's address, so do not rename one lightly                                                                      |
| `year` | where the card stands on the time axis; negative for BC. A person stands at the year of their main contribution, not their birth                             |
| `band` | the sub-field (`phys.mech`, `bio.gen`, …); the list is `BANDS` in [generator/model.py](generator/model.py)                                                   |
| `tier` | `1` turning point (large card), `2`, `3` (small)                                                                                                             |
| `life` | people only: `1643–1727`, `~570–~495 BC`, `1943–`                                                                                                            |

### Links: `edges_*.txt`

```text
TYPE|from|to|label
```

```text
pre|karlsruhe|periodic|agreed atomic weights → the pattern appears
au|mendeleev|periodic|
```

| Type   | Meaning                       | Type   | Meaning                             |
|--------|-------------------------------|--------|-------------------------------------|
| `au`   | author (no label)             | `ctx-` | context that hindered               |
| `pre`  | prerequisite: without A, no B | `ref`  | refutes or replaces (newer → older) |
| `inf`  | influence                     | `uni`  | unifies or generalises              |
| `tool` | enabling tool or technique    | `men`  | teacher → student                   |
| `data` | data for a theory             | `col`  | collaborators                       |
| `ctx+` | context that pushed           | `sim`  | simultaneous, or a priority dispute |

- The label says **what was passed on**, in a few words. Every link except `au` needs one.
- A link runs forward in time (`from` is not later than `to`), except `ref`.
- Add `?` to the type (`inf?`) when historians dispute the link.

### Then

```sh
python3 generator/model.py     # reports unknown ids, duplicates, links that run backward, missing labels
bun run data                   # lays the map out again, checks it, rewrites public/data
bun run dev                    # look at it
```

`bun run data` fails if the layout breaks one of its promises (a label over a card, a line through a
box, two lines on one track). Commit the changed files in `generator/data` **and** `public/data`: CI checks
that the two agree.

For a new person, `python3 generator/fetch_portraits.py` fetches the portrait from their Wikipedia article
and compares your life dates with Wikidata. Run it before `bun run data`: a card with a portrait is wider.

### What makes a good change

- **Say where it can be read.** Put the source in the pull request: a book, a paper, a reference work.
- **One claim per link.** If the label needs "and", it is probably two links.
- **Prefer the specific.** "Kepler's area law → a central force" tells more than "influenced Newton".
- **Leave things out.** The map is readable because most of history is not on it. A new card should
  change what a reader understands about the cards around it.

## Changing the code

```sh
bun install
bun run dev
bun run build && bun run scripts/check-links.ts
```

- TypeScript is strict; `bun run build` type-checks.
- There are no automated tests yet. Say in the pull request how you checked the change, and in which
  browsers.
- Colours and typefaces live in `src/theme.ts` and `src/styles.css`; the canvas and the page use the same
  values.

## Licence of contributions

By contributing you agree that your code is under the [MIT licence](LICENSE) and your changes to the data
and text under [CC BY 4.0](LICENSE-DATA.md).
