import type { Selection } from '../types';
import { hashToSelection, selectionToHash, type Graph } from './graph';
import type { Groups } from './groups';

/**
 * Where the reader is, as written after # in the address:
 *
 *   (nothing)              the map
 *   #newton                the map, a card selected
 *   #calculus~principia    the map, a link selected
 *   #/field/phys           the map, a category lit
 *   #/index                the index: its table of contents
 *   #/index/all            the index: every card
 *   #/index/field/phys     the index: one category
 */
export type Route =
  | { page: 'map'; selection: Selection }
  /** `list`: a group id, 'all', or null for the table of contents. */
  | { page: 'index'; list: string | null };

export const ALL = 'all';

export function parseRoute(graph: Graph, groups: Groups, hash: string): Route {
  const raw = decodeURIComponent(hash.replace(/^#/, ''));
  if (!raw.startsWith('/')) return { page: 'map', selection: hashToSelection(graph, hash) };
  const path = raw.slice(1).replace(/\/+$/, '');
  if (path === 'index') return { page: 'index', list: null };
  if (path.startsWith('index/')) {
    const list = path.slice('index/'.length);
    return { page: 'index', list: list === ALL || groups.byId.has(list) ? list : null };
  }
  return { page: 'map', selection: groups.byId.has(path) ? { type: 'group', id: path } : null };
}

export function routeToHash(graph: Graph, route: Route): string {
  if (route.page === 'map') return selectionToHash(graph, route.selection);
  return route.list ? `#/index/${route.list}` : '#/index';
}
