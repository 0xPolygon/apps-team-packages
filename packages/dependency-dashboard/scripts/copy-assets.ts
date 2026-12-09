// tsc emits only the TypeScript modules. The Astro component and the style
// sheets ship as they are, because the consuming site's Astro/Vite build compiles
// them. The component's frontmatter imports its siblings by their source name
// (./config.ts), which exists only in src/, so the copy in dist/ points at the
// compiled ./config.js instead.

import { copyFileSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const src = join(root, 'src');
const dist = join(root, 'dist');

const astro = readFileSync(join(src, 'Dashboard.astro'), 'utf8');
const rewritten = astro.replace(/from '(\.\/[^']+)\.ts';/g, "from '$1.js';");
if (rewritten.includes(".ts';")) {
  throw new Error('Dashboard.astro still imports a .ts module after the rewrite');
}
writeFileSync(join(dist, 'Dashboard.astro'), rewritten);

mkdirSync(join(dist, 'styles'), { recursive: true });
for (const sheet of readdirSync(join(src, 'styles'))) {
  copyFileSync(join(src, 'styles', sheet), join(dist, 'styles', sheet));
}
