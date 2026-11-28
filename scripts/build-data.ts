/**
 * Regenerates what the site draws from the generator next door (../science-tree-en):
 *   public/data/scene.json    layout: cards, links, label boxes, eras, fields
 *   public/data/credits.json  portrait sources
 *   public/portraits/*        the portrait files the scene refers to
 *
 *   bun run data
 */
import { $ } from 'bun';
import { copyFile, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';

const root = path.resolve(import.meta.dir, '..');
const generator = path.resolve(root, '../science-tree-en');
const dataDir = path.join(root, 'public/data');
const portraitDir = path.join(root, 'public/portraits');
const portraitSource = path.join(generator, '.state/people');

await $`python3 build.py verify`.cwd(generator);
await $`python3 build.py export ${dataDir}`.cwd(generator);

const scene = (await Bun.file(path.join(dataDir, 'scene.json')).json()) as {
  nodes: { id: string; img?: { file: string } }[];
};
const wanted = scene.nodes.flatMap((n) => (n.img ? [n.img.file] : []));

await rm(portraitDir, { recursive: true, force: true });
await mkdir(portraitDir, { recursive: true });
const missing: string[] = [];
for (const file of wanted) {
  const from = path.join(portraitSource, file);
  if (await Bun.file(from).exists()) await copyFile(from, path.join(portraitDir, file));
  else missing.push(file);
}
console.log(`portraits: ${wanted.length - missing.length} copied to ${path.relative(root, portraitDir)}`);
if (missing.length) {
  console.error(`missing in ${portraitSource}: ${missing.join(', ')}`);
  process.exit(1);
}
