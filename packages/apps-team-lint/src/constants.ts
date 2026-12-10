export const internalPattern = '^@(polygonlabs|maticnetwork|agglayer|0xsequence|0xtrails)/';

export const allCodeFiles = '**/*.{ts,tsx,js,jsx,mjs,cjs}';
export const tsFiles = '**/*.{ts,tsx,mts,cts}';

// Test files, where the team standard allows `any`, unsafe `any` use and
// double assertions for mocking ergonomics. Non-null assertions are NOT
// relaxed here: the standard applies that ban to tests too.
//
// Besides test files and test directories, this covers the other places test
// code lives: `e2e/` (the end-to-end tier's package), `__fixtures__/` and
// `__mocks__/`, and vitest setup files. Vitest has no default name for a setup
// file (`setupFiles` and `globalSetup` are empty unless configured), so the
// globs match the names our repositories use: `vitest.setup.ts`,
// `vitest-setup.ts`, a per-project `vitest.<name>.setup.ts` and
// `vitest.globalSetup.ts`. A setup file under `test/` is already covered.
export const testFiles = [
  '**/*.{test,spec}.{ts,tsx,mts,cts}',
  '**/{test,tests,__tests__,e2e,__fixtures__,__mocks__}/**',
  '**/vitest{.,-}setup.{ts,tsx,mts,cts}',
  '**/vitest.*.setup.{ts,tsx,mts,cts}',
  '**/vitest.globalSetup.{ts,tsx,mts,cts}'
];

// `.astro` frontmatter (the `---` fenced module) is matched directly; the
// component's client-side `<script>` blocks are exposed by the Astro processor
// as virtual files under a `<name>.astro/` path with a `.js`/`.ts` extension.
export const astroFiles = '**/*.astro';
export const astroScriptFiles = ['**/*.astro/*.js', '**/*.astro/*.ts'];

// Shared import-sorting options. `recommended()` applies these to all code
// files and `astro()` reuses the exact same object for `.astro` frontmatter,
// so the two can never drift apart.
export const sortImportsOptions = {
  type: 'natural',
  internalPattern: [internalPattern],
  groups: [
    'type-import',
    'value-builtin',
    'value-external',
    'type-internal',
    'value-internal',
    ['type-parent', 'type-sibling', 'type-index'],
    ['value-parent', 'value-sibling', 'value-index'],
    'ts-equals-import',
    'unknown'
  ]
};
