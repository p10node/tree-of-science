/**
 * Every relative link, image, stylesheet and script of every built page must lead to a file of the build.
 *
 *   bun run build && bun run scripts/check-links.ts
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';

const dist = path.resolve(import.meta.dir, '../dist');
if (!existsSync(dist)) throw new Error('dist/ is missing: run "bun run build" first');

const pages: string[] = [];
const walk = (dir: string) => {
  for (const name of readdirSync(dir)) {
    const file = path.join(dir, name);
    if (statSync(file).isDirectory()) walk(file);
    else if (name.endsWith('.html')) pages.push(file);
  }
};
walk(dist);

let checked = 0;
const broken: string[] = [];
for (const page of pages) {
  const html = readFileSync(page, 'utf8');
  for (const match of html.matchAll(/(?:href|src)="([^"]+)"/g)) {
    const url = match[1].split('#')[0];
    if (!url || /^(https?:|mailto:|data:)/.test(url)) continue;
    checked++;
    let target = url.startsWith('/') ? path.join(dist, url) : path.join(path.dirname(page), decodeURIComponent(url));
    if (existsSync(target) && statSync(target).isDirectory()) target = path.join(target, 'index.html');
    if (!existsSync(target)) broken.push(`${path.relative(dist, page)} -> ${url}`);
  }
}

console.log(`${pages.length} pages, ${checked} internal links, ${broken.length} broken`);
if (broken.length) {
  console.error(broken.slice(0, 40).join('\n'));
  process.exit(1);
}
