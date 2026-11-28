/**
 * Regenerates what the site draws from the sources in generator/:
 *   public/data/scene.json    layout: cards, links, label boxes, eras, fields
 *   public/data/credits.json  portrait sources
 *
 *   bun run data          verify the layout, then write the two files
 *   bun run data:check    the same, then fail if the committed files were out of date (used by CI)
 *
 * Needs python3 (standard library only).
 */
import { $ } from 'bun';
import path from 'node:path';

const root = path.resolve(import.meta.dir, '..');
const dataDir = path.join(root, 'public/data');
const check = process.argv.includes('--check');

const files = ['scene.json', 'credits.json'];
const before = check ? await Promise.all(files.map((f) => Bun.file(path.join(dataDir, f)).text())) : [];

await $`python3 generator/build.py verify`.cwd(root);
await $`python3 generator/build.py export ${dataDir}`.cwd(root);

// Every portrait the scene names must be there to serve.
const scene = (await Bun.file(path.join(dataDir, 'scene.json')).json()) as { nodes: { img?: { file: string } }[] };
const missing: string[] = [];
for (const n of scene.nodes) {
  if (n.img && !(await Bun.file(path.join(root, 'public/portraits', n.img.file)).exists())) missing.push(n.img.file);
}
if (missing.length) {
  console.error(`missing in public/portraits: ${missing.join(', ')} (run python3 generator/fetch_portraits.py)`);
  process.exit(1);
}

if (check) {
  const after = await Promise.all(files.map((f) => Bun.file(path.join(dataDir, f)).text()));
  const stale = files.filter((_, i) => before[i] !== after[i]);
  if (stale.length) {
    console.error(`public/data/${stale.join(', ')} did not match generator/data. Run "bun run data" and commit the result.`);
    process.exit(1);
  }
  console.log('public/data is up to date with generator/data');
}
