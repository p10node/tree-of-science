import type { Graph } from './graph';

/** Lower case, accents removed: how text is compared in the search field and the index filter. */
export const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

/** Returns a function that ranks cards against a query and returns node indices, best first. */
export function buildSearch(graph: Graph): (query: string, limit?: number) => number[] {
  const { scene } = graph;
  const entries = scene.nodes.map((n, idx) => {
    const title = fold(n.title);
    return {
      idx,
      title,
      words: title.split(/[^a-z0-9]+/).filter(Boolean),
      short: fold(n.short),
      rest: fold(`${n.sub} ${n.life ?? ''} ${scene.meta.kinds[n.kind]} ${scene.meta.bandNames[n.band] ?? ''}`),
    };
  });
  return (query, limit = 8) => {
    const tokens = fold(query).split(/\s+/).filter(Boolean);
    if (!tokens.length) return [];
    const hits: { idx: number; score: number }[] = [];
    for (const e of entries) {
      let score = 0;
      for (const t of tokens) {
        let s = 0;
        if (e.title.startsWith(t) || e.short.startsWith(t)) s = 100;
        else if (e.words.some((w) => w.startsWith(t))) s = 80;
        else if (e.title.includes(t) || e.short.includes(t)) s = 60;
        else if (e.rest.includes(t)) s = 25;
        if (!s) {
          score = 0;
          break;
        }
        score += s;
      }
      if (!score) continue;
      const n = scene.nodes[e.idx];
      hits.push({ idx: e.idx, score: score + (4 - n.tier) * 4 + Math.min(graph.degree[e.idx], 12) });
    }
    hits.sort((p, q) => q.score - p.score || scene.nodes[p.idx].year - scene.nodes[q.idx].year);
    return hits.slice(0, limit).map((h) => h.idx);
  };
}
