/**
 * Second half of `bun run build`, after Vite has written the app to dist/<path>/.
 *
 * It adds what a search engine, a link preview and the host need, none of which the app (one page
 * that draws on a canvas) can give them:
 *
 *   dist/<path>/cards/<id>/      a plain page per card: what it is, what it built on, what it led to
 *   dist/<path>/cards/           every card
 *   dist/<path>/browse/…         the categories and their lists
 *   dist/<path>/sitemap.xml
 *   dist/robots.txt, dist/404.html
 *   dist/_redirects              the host's root → the site's folder (temporary, until the root has a page)
 *   dist/_headers                caching
 *
 * The pages are built from the same scene.json and the same grouping code as the app.
 */
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import pkg from '../package.json' with { type: 'json' };
import site from '../site.json' with { type: 'json' };
import { buildGraph, formatYear, relationsOf } from '../src/lib/graph';
import { buildGroups, SECTION_NAME, type Group } from '../src/lib/groups';
import type { Scene, SceneNode } from '../src/types';

const root = path.resolve(import.meta.dir, '..');
const dist = path.join(root, 'dist');
const out = path.join(dist, site.path);
/** Absolute address of the site's folder, for canonical links, previews and the sitemap. */
const BASE = site.origin + site.path;

if (!(await Bun.file(path.join(out, 'index.html')).exists())) {
  throw new Error(`${path.relative(root, out)}/index.html is missing: run "vite build" first (bun run build does both)`);
}

const scene = (await Bun.file(path.join(root, 'public/data/scene.json')).json()) as Scene;
const graph = buildGraph(scene);
const groups = buildGroups(graph);
const { nodes, edges, meta } = scene;

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const clip = (s: string, max: number) => (s.length <= max ? s : `${s.slice(0, max - 1).replace(/\s+\S*$/, '')}…`);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

interface Page {
  /** Folder of the page inside the site, '' for none: 'cards/newton/'. */
  path: string;
  title: string;
  description: string;
  body: string;
  /** Preview image inside the site; the map's by default. */
  image?: string;
  jsonLd?: object[];
}

const written: string[] = [];

async function write(page: Page): Promise<void> {
  const up = '../'.repeat(page.path.split('/').filter(Boolean).length);
  const large = !page.image;
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(page.title)} · ${esc(site.name)}</title>
<meta name="description" content="${esc(page.description)}">
<link rel="canonical" href="${BASE}${page.path}">
<meta property="og:site_name" content="${esc(site.name)}">
<meta property="og:type" content="article">
<meta property="og:title" content="${esc(page.title)}">
<meta property="og:description" content="${esc(page.description)}">
<meta property="og:url" content="${BASE}${page.path}">
<meta property="og:image" content="${BASE}${page.image ?? 'og.jpg'}">
<meta name="twitter:card" content="${large ? 'summary_large_image' : 'summary'}">
<meta name="theme-color" content="#EEF1F3">
<link rel="icon" type="image/svg+xml" href="${up}favicon.svg">
<link rel="stylesheet" href="${up}text.css">
${(page.jsonLd ?? []).map((o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('\n')}
</head>
<body>
<header class="top">
<a class="brand" href="${up}">${esc(site.name)}</a>
<nav aria-label="Site"><a href="${up}">Map</a><a href="${up}browse/">Browse</a><a href="${up}cards/">All cards</a></nav>
</header>
<main>
${page.body}
</main>
<footer class="foot">
<p>${esc(site.name)}: ${nodes.length} cards and ${edges.length} links, from ${formatYear(Math.min(...nodes.map((n) => n.year)))} to today. The cards, dates and links were compiled with an AI model; only the life dates of people were checked against Wikidata.</p>
<p>Text and data: <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>. Portraits: Wikimedia Commons, under their own licences. <a href="${site.repository}">Source</a>. Corrections: <a href="mailto:${site.contact}">${site.contact}</a>.</p>
</footer>
</body>
</html>
`;
  const file = path.join(out, page.path, 'index.html');
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, html);
  written.push(page.path);
}

const when = (n: SceneNode) => n.life ?? formatYear(n.year);

/** A list of cards with their year and subtitle, under one heading per era. */
function cardLists(indices: number[], up: string): string {
  return groups.eras
    .map((era, e) => {
      const here = indices.filter((i) => groups.eraOf[i] === e);
      if (!here.length) return '';
      const rows = here
        .map((i) => {
          const n = nodes[i];
          return `<li><a href="${up}cards/${n.id}/">${esc(n.title)}</a><span class="year">${esc(when(n))}</span>${n.sub ? `<span class="sub">${esc(n.sub)}</span>` : ''}</li>`;
        })
        .join('\n');
      return `<h3>${esc(era.label)} <span class="count">${here.length}</span></h3>\n<ul class="cards">\n${rows}\n</ul>`;
    })
    .join('\n');
}

const crumb = (items: { name: string; path: string }[]) => ({
  '@context': 'https://schema.org',
  '@type': 'BreadcrumbList',
  itemListElement: items.map((item, i) => ({ '@type': 'ListItem', position: i + 1, name: item.name, item: BASE + item.path })),
});

// ───────────────────────── one page per card ─────────────────────────

for (let i = 0; i < nodes.length; i++) {
  const n = nodes[i];
  const rel = relationsOf(graph, i);
  const field = groups.byId.get(`field/${n.band.split('.')[0]}`) as Group;
  const sub = groups.byId.get(`sub/${n.band}`) as Group;
  const era = groups.eras[groups.eraOf[i]];
  const other = (e: number) => nodes[graph.ea[e] === i ? graph.eb[e] : graph.ea[e]];
  const up = '../../';

  const section = (title: string, list: number[]) =>
    list.length === 0
      ? ''
      : `<h2>${title} <span>${list.length}</span></h2>\n<ul class="links">\n${list
          .map((e) => {
            const o = other(e);
            const edge = edges[e];
            return `<li><a href="../${o.id}/">${esc(o.title)}</a><span class="year">${formatYear(o.year)}</span>${
              edge.label ? `<span class="what">${esc(edge.label)}</span>` : ''
            }<span class="type">${esc(meta.linkTypes[edge.type])}${edge.unsure ? ' · disputed' : ''}</span></li>`;
          })
          .join('\n')}\n</ul>`;

  const some = (list: number[]) => `${list.slice(0, 3).map((e) => other(e).short).join(', ')}${list.length > 3 ? ' and more' : ''}`;
  let description = n.sub ? `${n.title}: ${n.sub}.` : `${n.title} (${meta.kinds[n.kind].toLowerCase()}, ${when(n)}).`;
  if (rel.builtOn.length) description += ` Built on ${some(rel.builtOn)}.`;
  if (rel.ledTo.length) description += ` Led to ${some(rel.ledTo)}.`;

  const wiki = n.wiki ? `https://en.wikipedia.org/wiki/${encodeURIComponent(n.wiki.replace(/ /g, '_'))}` : null;
  const jsonLd: object[] = [
    crumb([
      { name: site.name, path: '' },
      { name: field.label, path: `browse/${field.id}/` },
      { name: sub.label, path: `browse/${sub.id}/` },
      { name: n.title, path: `cards/${n.id}/` },
    ]),
  ];
  if (n.kind === 'P') {
    jsonLd.push({
      '@context': 'https://schema.org',
      '@type': 'Person',
      name: n.title,
      ...(n.sub ? { description: n.sub } : {}),
      ...(n.img ? { image: `${BASE}portraits/${n.img.file}` } : {}),
      ...(wiki ? { sameAs: wiki } : {}),
      url: `${BASE}cards/${n.id}/`,
    });
  }

  await write({
    path: `cards/${n.id}/`,
    title: n.life ? `${n.title} (${n.life})` : n.title,
    description: clip(description, 200),
    image: n.img ? `portraits/${n.img.file}` : undefined,
    jsonLd,
    body: `<nav class="crumbs" aria-label="Breadcrumb"><a href="${up}browse/">Browse</a> / <a href="${up}browse/${field.id}/">${esc(field.label)}</a> / <a href="${up}browse/${sub.id}/">${esc(sub.label)}</a></nav>
<article>
<p class="eyebrow">${esc(meta.kinds[n.kind])}</p>
<h1>${esc(n.title)}</h1>
<p class="when">${esc(when(n))} · <a href="${up}browse/${era.id}/">${esc(era.label)}</a></p>
${n.img ? `<img class="portrait" src="${up}portraits/${n.img.file}" alt="Portrait of ${esc(n.title)}" width="${n.img.w}" height="${n.img.h}">` : ''}
${n.sub ? `<p class="lead">${esc(n.sub)}</p>` : ''}
<p class="actions"><a class="btn primary" href="${up}#${n.id}">Open on the map</a>${wiki ? `<a class="btn" href="${wiki}" rel="noopener">Wikipedia</a>` : ''}</p>
${section('Built on', rel.builtOn)}
${section('Led to', rel.ledTo)}
${section('Alongside', rel.alongside)}
${section('Replaced', rel.replaced)}
${section('Replaced by', rel.replacedBy)}
${graph.degree[i] === 0 ? '<p class="note">No links to other cards.</p>' : ''}
</article>`,
  });
}

// ───────────────────────── lists ─────────────────────────

await write({
  path: 'cards/',
  title: `All ${nodes.length} cards`,
  description: `Every card of ${site.name} in order of time: ${nodes.length} scientists, works, discoveries, instruments, institutions and events.`,
  jsonLd: [crumb([{ name: site.name, path: '' }, { name: 'All cards', path: 'cards/' }])],
  body: `<nav class="crumbs" aria-label="Breadcrumb"><a href="../browse/">Browse</a></nav>
<h1>All cards</h1>
<p class="note">${nodes.length} cards, oldest first. Each has a page that says what it built on and what it led to.</p>
${cardLists(groups.all, '../')}`,
});

const tocLine = (g: Group, up: string) => `<a href="${up}browse/${g.id}/">${esc(g.label)}</a> <span class="count">${g.nodes.length}</span>`;

await write({
  path: 'browse/',
  title: 'Browse by field, kind and era',
  description: `The ${nodes.length} cards of ${site.name}, by field (${groups.fields.map((f) => f.label.toLowerCase()).slice(1, 5).join(', ')}…), by kind and by era.`,
  jsonLd: [crumb([{ name: site.name, path: '' }, { name: 'Browse', path: 'browse/' }])],
  body: `<h1>Browse</h1>
<p class="note">The ${nodes.length} cards of the map, by field, by kind and by time. Or see <a href="../cards/">all of them in one list</a>.</p>
<h2>By field</h2>
<ul class="toc">
${groups.fields
  .map(
    (f) =>
      `<li>${tocLine(f, '../')}<ul>${groups.subs
        .filter((s) => s.parent === f.id)
        .map((s) => `<li>${tocLine(s, '../')}</li>`)
        .join('')}</ul></li>`,
  )
  .join('\n')}
</ul>
<h2>By kind</h2>
<ul class="toc">
${groups.kinds.map((g) => `<li>${tocLine(g, '../')}</li>`).join('\n')}
</ul>
<h2>By time</h2>
<ul class="toc">
${groups.eras.map((g) => `<li>${tocLine(g, '../')}</li>`).join('\n')}
</ul>
<h2>Picks</h2>
<ul class="toc">
${groups.picks.map((g) => `<li>${tocLine(g, '../')}</li>`).join('\n')}
</ul>`,
});

for (const g of groups.byId.values()) {
  const up = '../'.repeat(g.id.split('/').length + 1);
  const parent = g.parent ? groups.byId.get(g.parent) : undefined;
  const subs = g.section === 'field' ? groups.subs.filter((s) => s.parent === g.id) : [];
  const first = g.nodes.slice(0, 4).map((i) => nodes[i].short).join(', ');
  await write({
    path: `browse/${g.id}/`,
    title: `${g.label}: ${plural(g.nodes.length, 'card')}`,
    description: clip(`${g.label} on ${site.name}: ${plural(g.nodes.length, 'card')} in order of time, starting with ${first}. ${g.note}`.trim(), 200),
    jsonLd: [
      crumb([
        { name: site.name, path: '' },
        { name: 'Browse', path: 'browse/' },
        ...(parent ? [{ name: parent.label, path: `browse/${parent.id}/` }] : []),
        { name: g.label, path: `browse/${g.id}/` },
      ]),
    ],
    body: `<nav class="crumbs" aria-label="Breadcrumb"><a href="${up}browse/">Browse</a>${parent ? ` / <a href="${up}browse/${parent.id}/">${esc(parent.label)}</a>` : ''}</nav>
<p class="eyebrow">${SECTION_NAME[g.section]}</p>
<h1>${esc(g.label)}</h1>
${g.note && g.section !== 'field' ? `<p class="lead">${esc(g.note)}</p>` : ''}
${subs.length ? `<p class="actions">${subs.map((s) => `<a class="btn" href="${up}browse/${s.id}/">${esc(s.label)} · ${s.nodes.length}</a>`).join('')}</p>` : ''}
<p class="actions"><a class="btn primary" href="${up}#/${g.id}">Show on the map</a></p>
${cardLists(g.nodes, up)}`,
  });
}

// ───────────────────────── files next to the pages ─────────────────────────

await writeFile(path.join(out, 'text.css'), await Bun.file(path.join(root, 'scripts/text-edition.css')).text());
await mkdir(path.join(out, 'fonts'), { recursive: true });
const fonts: [string, string][] = [
  ['ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-400-normal.woff2', 'plex-sans-condensed-400.woff2'],
  ['ibm-plex-sans-condensed/files/ibm-plex-sans-condensed-latin-600-normal.woff2', 'plex-sans-condensed-600.woff2'],
  ['stix-two-text/files/stix-two-text-latin-600-italic.woff2', 'stix-two-text-600-italic.woff2'],
  ['ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2', 'plex-mono-400.woff2'],
];
for (const [from, to] of fonts) await copyFile(path.join(root, 'node_modules/@fontsource', from), path.join(out, 'fonts', to));

const urls = ['', ...written];
await writeFile(
  path.join(out, 'sitemap.xml'),
  `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `<url><loc>${BASE}${u}</loc></url>`).join('\n')}
</urlset>
`,
);

// ───────────────────────── the host's root ─────────────────────────

await writeFile(path.join(dist, 'robots.txt'), `User-agent: *\nAllow: /\n\nSitemap: ${BASE}sitemap.xml\n`);

// 302, not 301: the root is only lent to this site until it gets a page of its own.
await writeFile(path.join(dist, '_redirects'), `/ ${site.path} 302\n`);

await writeFile(
  path.join(dist, '_headers'),
  `# File names under assets/ carry a hash of their content: they can be kept for a year.
${site.path}assets/*
  Cache-Control: public, max-age=31536000, immutable

${site.path}fonts/*
  Cache-Control: public, max-age=2592000

${site.path}portraits/*
  Cache-Control: public, max-age=604800

${site.path}data/*
  Cache-Control: public, max-age=300

/*
  X-Content-Type-Options: nosniff
  Referrer-Policy: strict-origin-when-cross-origin
`,
);

await writeFile(
  path.join(dist, '404.html'),
  `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Page not found · ${esc(site.name)}</title>
<meta name="robots" content="noindex">
<link rel="icon" type="image/svg+xml" href="${site.path}favicon.svg">
<link rel="stylesheet" href="${site.path}text.css">
</head>
<body>
<header class="top"><a class="brand" href="${site.path}">${esc(site.name)}</a></header>
<main>
<h1>There is no page at this address.</h1>
<p class="lead">The card may have been renamed. Look for it on the map or in the lists.</p>
<p class="actions"><a class="btn primary" href="${site.path}">Open the map</a><a class="btn" href="${site.path}browse/">Browse the cards</a></p>
</main>
</body>
</html>
`,
);

console.log(`site v${pkg.version}: ${written.length} text pages, sitemap with ${urls.length} addresses, root files in dist/`);
