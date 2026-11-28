# Licence of the data and the text

The code of this repository is under the MIT licence ([LICENSE](LICENSE)). Three other things live here
under other terms.

## Cards, links and text: CC BY 4.0

The dataset and everything written for the site are licensed under
[Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/)
(full text: [LICENSES/CC-BY-4.0.txt](LICENSES/CC-BY-4.0.txt)). That covers:

- `generator/data/nodes_*.txt` and `generator/data/edges_*.txt`: the cards, their dates and descriptions,
  the links and their labels
- `public/data/scene.json`: the same content with its layout
- the text of the site and of its pages

You may copy, change and republish it, also commercially, as long as you give credit, for example:

> The Tree of Science, p10node, https://science.p10node.org/tree-of-science/, CC BY 4.0

## Portraits: their own licences

The files in `public/portraits/` come from Wikimedia Commons. Each keeps the licence it has there: most
are in the public domain, some are under CC BY or CC BY-SA. Source, licence and author of every file are
listed in `generator/data/portrait_credits.tsv` and shown in the site's About window. If you reuse a
portrait, follow that file's licence, not this one.

## Typefaces: SIL Open Font License

IBM Plex Sans Condensed, IBM Plex Mono and STIX Two Text are installed from npm (`@fontsource/*`) and
shipped with the built site under the SIL Open Font License 1.1.
