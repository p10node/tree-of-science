import type { Kind } from '../types';
import type { Graph } from './graph';

export type GroupSection = 'field' | 'sub' | 'kind' | 'era' | 'pick';

/** A category of cards: one page of the index, and something the map can light up as a whole. */
export interface Group {
  /** Also its path in the address: field/phys, sub/phys.qm, kind/scientists, era/3, turning-points. */
  id: string;
  section: GroupSection;
  label: string;
  /** One line under the title of its page. */
  note: string;
  /** Node indices, oldest first. */
  nodes: number[];
  /** A sub-field's field. */
  parent?: string;
  kind?: Kind;
}

export interface Groups {
  byId: Map<string, Group>;
  fields: Group[];
  /** Sub-fields, in the order of the map's rows. */
  subs: Group[];
  kinds: Group[];
  eras: Group[];
  picks: Group[];
  /** Every card, oldest first. */
  all: number[];
  /** Era index of each node. */
  eraOf: number[];
}

export const SECTION_NAME: Record<GroupSection, string> = {
  field: 'Field',
  sub: 'Sub-field',
  kind: 'Kind of card',
  era: 'Era',
  pick: 'Pick',
};

const KINDS: { kind: Kind; slug: string; label: string; note: string }[] = [
  { kind: 'P', slug: 'scientists', label: 'Scientists', note: 'Each one stands at the year of their main contribution, not their birth.' },
  { kind: 'W', slug: 'works', label: 'Works', note: 'Books, papers and lectures.' },
  { kind: 'D', slug: 'discoveries', label: 'Discoveries and theories', note: 'Laws, theories and concepts.' },
  { kind: 'F', slug: 'superseded', label: 'Superseded theories', note: 'Wrong, but each was the best account of its time, and the next one had to answer it.' },
  { kind: 'X', slug: 'experiments', label: 'Key experiments and observations', note: 'The measurements and sightings that settled a question, or opened one.' },
  { kind: 'I', slug: 'inventions', label: 'Inventions, instruments, techniques', note: 'What made new observations and new work possible.' },
  { kind: 'M', slug: 'institutions', label: 'Institutional milestones', note: 'Societies, institutes, prizes and big projects.' },
  { kind: 'E', slug: 'events', label: 'Context events', note: 'Wars, epidemics, revolutions: the circumstances science happened in.' },
];

/** "MATHEMATICS & LOGIC" → "Mathematics & logic" */
const sentenceCase = (s: string) => s.charAt(0).toUpperCase() + s.slice(1).toLowerCase();

/** "3 · RENAISSANCE & SCIENTIFIC REVOLUTION (1450–1700)" → "Renaissance & Scientific Revolution (1450–1700)" */
const eraLabel = (name: string) =>
  name
    .replace(/^\d+\s*·\s*/, '')
    .toLowerCase()
    .replace(/(^|[\s(])([a-z])/g, (_, lead: string, letter: string) => lead + letter.toUpperCase());

export function buildGroups(graph: Graph): Groups {
  const { scene } = graph;
  const { nodes } = scene;
  const byTime = (p: number, q: number) => nodes[p].year - nodes[q].year || nodes[p].title.localeCompare(nodes[q].title);
  const all = nodes.map((_, i) => i).sort(byTime);
  const pick = (test: (i: number) => boolean) => all.filter(test);

  const eraOf = nodes.map((n) => {
    const i = scene.eras.findIndex((e) => n.x >= e.x0 && n.x < e.x1);
    return i < 0 ? scene.eras.length - 1 : i;
  });

  const bandIds = Object.keys(scene.meta.bandNames);
  const fields: Group[] = scene.lanes.map((lane) => ({
    id: `field/${lane.id}`,
    section: 'field',
    label: sentenceCase(lane.name),
    note: bandIds
      .filter((b) => b.startsWith(`${lane.id}.`))
      .map((b) => scene.meta.bandNames[b])
      .join(' · '),
    nodes: pick((i) => nodes[i].band.startsWith(`${lane.id}.`)),
  }));
  const subs: Group[] = bandIds.map((band) => {
    const parent = `field/${band.split('.')[0]}`;
    return {
      id: `sub/${band}`,
      section: 'sub',
      label: scene.meta.bandNames[band],
      note: `Part of ${fields.find((f) => f.id === parent)?.label ?? 'the map'}.`,
      nodes: pick((i) => nodes[i].band === band),
      parent,
    };
  });
  const kinds: Group[] = KINDS.map((k) => ({
    id: `kind/${k.slug}`,
    section: 'kind',
    label: k.label,
    note: k.note,
    nodes: pick((i) => nodes[i].kind === k.kind),
    kind: k.kind,
  }));
  const eras: Group[] = scene.eras.map((era, e) => ({
    id: `era/${e + 1}`,
    section: 'era',
    label: eraLabel(era.name),
    note: '',
    nodes: pick((i) => eraOf[i] === e),
  }));
  const picks: Group[] = [
    {
      id: 'turning-points',
      section: 'pick',
      label: 'Turning points',
      note: 'The largest cards on the map: where the course of a field changed.',
      nodes: pick((i) => nodes[i].tier === 1),
    },
  ];

  const byId = new Map<string, Group>();
  for (const g of [...fields, ...subs, ...kinds, ...eras, ...picks]) byId.set(g.id, g);
  return { byId, fields, subs, kinds, eras, picks, all, eraOf };
}
