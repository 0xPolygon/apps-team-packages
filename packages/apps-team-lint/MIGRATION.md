# Migration Guide

Each section covers a single version jump. Follow them in order if you are
upgrading across multiple versions.

| From | To | Section |
| ---- | -- | ------- |
| 2.x  | 3.0 | [2.x → 3.0](#2x--30) |
| 1.x  | 2.0 | [1.x → 2.0](#1x--20) |
| 0.x  | 1.0 | [0.x → 1.0](#0x--10) |

Feature adoption (non-breaking): [Adopting `astro()`](#adopting-astro).

New lint rules that can fail CI on upgrade: [`export *` ban](#export--ban);
the type-safety rules of [2.x → 3.0](#2x--30).

---

## Adopting `astro()`

> Shipped in the minor release that introduces the `/astro` subpath — the exact
> version is minted by changesets at release time.

`@polygonlabs/apps-team-lint/astro` is a new, additive subpath export — nothing
changes for repos without `.astro` files, and no upgrade step is required to
keep using `recommended()`/`typescript()`/`frontend()`.

If you previously wired `eslint-plugin-astro` into your config by hand (a common
stopgap before this export existed), switch to `astro()` and delete the manual
plumbing it now owns — the Astro parser/processor, the TypeScript parser for the
frontmatter, browser globals for the inline `<script>` virtual files
(`**/*.astro/*.{js,ts}`), and the generated `.astro/**` ignore:

```diff
 // eslint.config.js
 import { defineConfig } from 'eslint/config';
-import eslintPluginAstro from 'eslint-plugin-astro';
 import globals from 'globals';

 import { recommended, typescript } from '@polygonlabs/apps-team-lint';
+import { astro } from '@polygonlabs/apps-team-lint/astro';

 export default defineConfig([
   ...recommended({ globals: 'node' }),
   ...typescript(),
-  ...eslintPluginAstro.configs.recommended,
+  ...astro(),

-  // Browser globals for client code: inline <script> blocks AND the
-  // standalone client modules they import.
+  // astro() sets browser globals for inline <script> blocks itself. A
+  // standalone client module imported by a <script> (e.g. src/scripts/app.ts)
+  // is an ordinary file, NOT an Astro virtual — so it still needs browser
+  // globals here. Keep this block, just drop the **/*.astro/*.{js,ts} glob
+  // that astro() now owns.
   {
-    files: ['src/scripts/**/*.{js,ts}', '**/*.astro/*.{js,ts}'],
+    files: ['src/scripts/**/*.{js,ts}'],
     languageOptions: { globals: { ...globals.browser } },
   },

   {
-    ignores: ['dist/**', '.astro/**'],
+    ignores: ['dist/**'],
   },
 ]);
```

Then remove `eslint-plugin-astro` from your `devDependencies`; this package
provides it. Keep `eslint-plugin-jsx-a11y` (add it if you have not): from 3.0
it is an optional peer dependency, and `astro()`'s accessibility rules need it
(see [2.x → 3.0](#breaking-eslint-plugin-jsx-a11y-is-an-optional-peer-dependency)).
Keep the `globals` import if you still have a browser-globals block for
standalone client modules (above); drop it only if you have none.

Notes when adopting:

- **Accessibility (jsx-a11y recommended) is on by default.** Expect new a11y
  findings on existing templates; fix them, or pass `astro({ a11y: false })` for
  genuinely internal tooling.
- **`astro/no-set-html-directive` is enforced as an error.** `astro/no-unsafe-inline-scripts`
  is deliberately *not* enabled — see the [README](./README.md#a-deliberate-omission).
- **Client `<script>` blocks lint as TypeScript** via the `client-side-ts`
  processor — Astro's first-class inline pattern is supported. Type-*aware*
  rules don't run inside `<script>` or `.astro` files (those virtual files
  aren't in a tsconfig project); `astro check` covers type errors there.
- **Trialing this from a worktree before release?** Consume it with `link:`,
  not `file:` — see [Testing an unpublished build](./README.md#testing-an-unpublished-build).

---

## `export *` ban

`recommended()` now reports `export * from '…'` and
`export * as ns from '…'` as errors. Replace each with explicit
re-exports, values in `export { … }` and types in `export type { … }`:

```diff
-export * from './widgets.ts';
+export { buildWidget, type Widget, type WidgetOptions } from './widgets.ts';
```

For `export * as ns from './x.ts'`, either import and export the
namespace explicitly (`import * as ns from './x.ts'; export { ns };`) or
list the names. Not sure which names a star re-exports? Delete the line
and let `tsc` list what is now missing. For a generated barrel you do not
own, add `// eslint-disable-next-line no-restricted-syntax -- <reason>`.
If your config already sets `no-restricted-syntax`, add the
`ExportAllDeclaration` selector to its array, because ESLint replaces
rather than merges a rule's options across config objects.

---

## 2.x → 3.0

3.0 makes `typescript()` report the type escape hatches listed below as
errors. Most repositories will see new errors on upgrade; the adoption path
below lets you upgrade first and pay the errors down afterwards.

### Breaking: type-safety rules are errors

`typescript()` now reports each of these at `'error'`:

| Rule | What it reports | Was |
| ---- | --------------- | --- |
| `@typescript-eslint/no-explicit-any` | an explicit `any` type | warn |
| `@typescript-eslint/no-non-null-assertion` | `value!` | off |
| `@typescript-eslint/no-unsafe-argument` | passing an `any` value as an argument | off |
| `@typescript-eslint/no-unsafe-assignment` | assigning an `any` value | off |
| `@typescript-eslint/no-unsafe-call` | calling an `any` value | off |
| `@typescript-eslint/no-unsafe-member-access` | reading a member of an `any` value | off |
| `@typescript-eslint/no-unsafe-return` | returning an `any` value | off |
| `@typescript-eslint/ban-ts-comment` | `@ts-expect-error`, even with a description (as well as `@ts-ignore` and `@ts-nocheck`, as before) | allowed with a description |
| `@eslint-community/eslint-comments/no-restricted-disable` | an inline `eslint-disable` comment, bare or naming any rule in this table, this rule included | new |
| [`polygon/no-double-type-assertion`](./README.md#no-double-type-assertion) | a type assertion whose operand is itself a type assertion, through parentheses, `satisfies` or `!`: `x as unknown as T`, `<T><unknown>x`, `x as never as T`, `(x as unknown)! as T`; an inner `as const` is allowed. Also a single assertion to `never` (`x as never`, `<never>x`), whose result fits any type | new |

The fix for each is to narrow rather than assert: validate untyped data with a
Zod schema (`schema.parse(raw)` returns the typed value), guard with
`instanceof` or a type predicate, or fix the upstream type. If a third-party
type genuinely forces an assertion, keep one single assertion in a typed
helper at that boundary.

One construct cannot be rewritten: TypeScript requires a mixin's constructor
type to take `...args: any[]` (error TS2545 otherwise). Keep that type in one
file and turn `no-explicit-any` off for that file in your own config.

If you followed `@polygonlabs/zod-to-openapi-heyapi`'s earlier advice to
write `registryPlugin({ ... }) as never` in your `openapi-ts.config.ts`, 3.0
reports that line. Use the package's `defineRegistryClientConfig()` instead:
it returns a typed `UserConfig`, so your config needs no assertion. If you
must assemble the plugin list yourself, `@hey-api/openapi-ts` types its
`plugins` slot as a closed union of its own plugins, so the assertion is
still needed there: record that one line in your lint baseline.

These rules now apply to `.mts` and `.cts` files as well as `.ts` and `.tsx`.
`typescript()` registers `@eslint-community/eslint-plugin-eslint-comments`
(a new dependency) for the inline-disable rule; if your config already
registers that plugin, register it under its own name,
`@eslint-community/eslint-comments`, as its `recommended` config does.

### What 3.0 does not check

These still pass lint; review has to catch them:

- a single assertion from `unknown` or `any`: `JSON.parse(raw) as User`, or
  `value as T` where `value` is `unknown`. typescript-eslint's
  `no-unsafe-type-assertion` reports these, but it is left out of 3.0: when
  measured it reported 10 such assertions in the team's reference template,
  180 in this repository and 182 in one service, too many to adopt in the
  same release. You can enable it in your own config;
- two assertions that are not directly stacked: split across statements, or
  with a comma, conditional, logical or assignment expression, a call or an
  `await` between them (`(0, x as unknown) as T`). This is a known limit:
  the rule is syntactic and matches only an assertion whose operand is
  itself an assertion;
- an assertion to an alias of `never` (`type N = never; x as N`), for the
  same reason;
- an inline comment that gets past the disable ban. The ban reports a
  disable of itself, including a `// eslint-disable-next-line` of the ban
  placed above a disable of another rule. It cannot report one comment that
  disables the ban and another rule at once, a `/* eslint-disable */` block
  comment that names the ban (it also covers the report on itself), or an
  `/* eslint <rule>: "off" */` configuration comment, which is not a disable
  comment and turns the rule off before it runs. No lint rule can close these.
  **To make the ban hold, set `linterOptions: { noInlineConfig: true }` in
  your own config.** This package does not set it, because it also turns off
  every other inline directive, such as a scoped disable for generated code;
  without it, look for `eslint-comments/` and `/* eslint` in review;
- `.astro` frontmatter, which gets none of the rules above (see below).

### Test files keep an allowance

Files matching `**/*.{test,spec}.{ts,tsx,mts,cts}` or `**/{test,tests,__tests__}/**`
(relative to the directory of the ESLint config that applies) relax these for
mocking ergonomics. The second glob matches every file under any directory
named `test`, `tests` or `__tests__`, at any depth, whether or not the file is
a test: `src/routes/test/handler.ts` is relaxed too. The allowance follows
the name and directory only, so a production module can opt into it by being
named `*.test.ts` or placed under a `test/` directory, and nothing stops other
production code importing it; review such names and paths outside your test
suites.

- `no-explicit-any` and all five `no-unsafe-*` rules are off;
- `polygon/no-double-type-assertion` is off;
- inline `eslint-disable` comments for the relaxed rules are allowed; a
  disable of `no-non-null-assertion`, `ban-ts-comment` or the ban itself is
  still reported;
- `@ts-expect-error` is allowed when it carries a description.

`no-non-null-assertion` stays **on** in test files: narrow with a guard or a
destructuring default there too.

Test helpers that live elsewhere (for example `src/testing/`) are production
code to these globs. If your repository has such a directory, add a block for
it to your own config after `typescript()`.

Because the allowance turns `no-explicit-any` off in test files, an existing
`eslint-disable` comment for `@typescript-eslint/no-explicit-any` in a test
file now disables nothing, and ESLint reports it as an "Unused eslint-disable
directive" warning. Delete those comments. If your `lint` script sets
`--max-warnings`, count them before you upgrade.

`astro()` turns the five `no-unsafe-*` rules off inside `<script>` blocks,
whose extracted files have no type information, as it already did for the
other type-aware rules; `no-explicit-any`, `no-non-null-assertion` and
`polygon/no-double-type-assertion` still run there. `.astro` templates and
frontmatter get none of the type-safety rules.

### Breaking: `eslint-plugin-jsx-a11y` is an optional peer dependency

`eslint-plugin-jsx-a11y` declares an ESLint peer range that ends at 9, while
this package requires ESLint 10. Shipping it as a dependency put an unmet-peer
warning in every install, including repositories that never use it. It is now
an optional peer dependency, needed only by `astro()` with accessibility on
(the default). If you use `astro()`, add it yourself:

```bash
pnpm add -D eslint-plugin-jsx-a11y
```

Without it the accessibility rules cannot load, and `astro()` throws an error
that says so; either install it or pass `astro({ a11y: false })`. Repositories that do not use `astro()` need do
nothing. `frontend()` does not use it.

ESLint 10 is still outside its declared peer range, so pnpm prints an
unmet-peer warning for it; the rules run correctly on ESLint 10. To silence the
warning, see the README's note under
[Astro components](./README.md#astro-components).

### `typescript` peer range

The optional `typescript` peer is now `>=5.0.0 <6.1.0`, the range
`typescript-eslint` itself supports, so TypeScript 6.0 no longer prints an
unmet-peer warning. The `typescript-eslint` and `@typescript-eslint/utils`
dependencies now start at 8.58.0, the first release whose own `typescript`
range includes 6.0, so an upgrade cannot keep an older locked copy that still
warns.

### Adopting 3.0

1. Upgrade `@polygonlabs/apps-team-lint` to `^3.0.0` (and add
   `eslint-plugin-jsx-a11y` if you use `astro()`).
2. Run `pnpm exec eslint .` to see what the new rules report.
3. If the count is too large to fix in the same pull request, record a
   baseline with ESLint's bulk suppressions: `pnpm exec eslint . --suppress-all`
   writes `eslint-suppressions.json`, which you commit. ESLint then fails only
   on violations that are not in the file, so new code meets the rules at once.
4. Pay the baseline down in later pull requests. After fixing entries, run
   `pnpm exec eslint . --prune-suppressions` so the file shrinks; ESLint fails
   on suppressions that no longer match until you do. Consider a CI check
   that fails if any rule's suppressed count rises against the base branch,
   so the baseline can only fall.

This repository follows the same path for one file. The root
`eslint-suppressions.json` holds a baseline for
`packages/zod-to-openapi-heyapi/src/index.ts` only: 444 `no-unsafe-*` errors,
one double assertion, one assertion to `never` (the plugin-list entry in
`defineRegistryClientConfig`), and the file's 202 inline disables of `no-explicit-any`,
which the disable ban now reports. They come from the untyped hey-api DSL
surface the plugin builds on. A follow-up change will put a typed wrapper over that DSL interface
and remove the baseline
([apps-team-packages#ISSUE_WRAPPER](https://github.com/0xPolygon/apps-team-packages/issues/ISSUE_WRAPPER)).

---

## 1.x → 2.0

### Breaking: `markdownlint` and `commitlint` are now functions

Both were previously plain config objects. Call them to get the config:

```diff
 // .markdownlint-cli2.mjs
 import { markdownlint } from '@polygonlabs/apps-team-lint/markdownlint';

-export default markdownlint;
+export default markdownlint();
```

```diff
 // commitlint.config.js
 import { commitlint } from '@polygonlabs/apps-team-lint/commitlint';

-export default commitlint;
+export default commitlint();
```

`markdownlint()` accepts optional `config` and `ignores` overrides — see the
README for details.

### Breaking: `markdownlint` and `commitlint` removed from the main entry point

If you imported either from `@polygonlabs/apps-team-lint` directly rather than
the subpath, update the import:

```diff
-import { markdownlint } from '@polygonlabs/apps-team-lint';
+import { markdownlint } from '@polygonlabs/apps-team-lint/markdownlint';

-import { commitlint } from '@polygonlabs/apps-team-lint';
+import { commitlint } from '@polygonlabs/apps-team-lint/commitlint';
```

Imports from `@polygonlabs/apps-team-lint` for ESLint functions (`recommended`,
`typescript`, `frontend`) are unchanged.

---

## 0.x → 1.0

### Breaking: Dependencies

**`eslint` must be `^10.0.0`.**

Update your root `package.json`:

```diff
-    "eslint": "^9.x.x",
+    "eslint": "^10.0.0",
```

Run `pnpm install` to pull the new version. ESLint v10 raises the minimum
Node.js engine to `^20.19.0 || ^22.13.0 || >=24` — ensure your `.nvmrc`
and CI use a supported version.

### Breaking: API changes

#### `javascript()` removed

`javascript()` only ever set globals on `.js` files. That responsibility
moves to `recommended()`, which now accepts a `globals` option that applies
to all code files uniformly.

```diff
-import { recommended, javascript, typescript } from '@polygonlabs/apps-team-lint';
+import { recommended, typescript } from '@polygonlabs/apps-team-lint';

 export default [
-  ...recommended(),
-  ...javascript({ globals: 'node' }),
-  ...typescript({ globals: 'node', tsconfigRootDir: import.meta.dirname }),
+  ...recommended({ globals: 'node' }),
+  ...typescript(),                      // single-package repo: no options needed
 ];
```

For a **monorepo per-package config**, `tsconfigRootDir` is still required
(see [Per-package `eslint.config.js` in monorepos](#per-package-eslintconfigjs-in-monorepos)):

```diff
-  ...typescript({ globals: 'node', tsconfigRootDir: import.meta.dirname }),
+  ...typescript({ tsconfigRootDir: import.meta.dirname }),
```

#### `typescript()` `globals` option removed

`globals` moves to `recommended({ globals })`. `tsconfigRootDir` is kept as
an optional parameter — it is still required in monorepo per-package configs
(see below).

```diff
-  ...typescript({ globals: 'node', tsconfigRootDir: import.meta.dirname }),
+  ...recommended({ globals: 'node' }),
+  ...typescript({ tsconfigRootDir: import.meta.dirname }),
```

#### `recommended()` gains a `globals` option

Pass `'node'`, `'browser'`, or a custom object. Globals are applied to all
code files (`**/*.{ts,tsx,js,jsx,mjs,cjs}`).

```js
...recommended({ globals: 'node' })    // Node.js globals
...recommended({ globals: 'browser' }) // Browser globals
...recommended({ globals: { MyGlobal: true } }) // Custom
```

#### `frontend()` no longer sets browser globals

`frontend()` now only provides the `.tsx` default-export exemption (and
future React/JSX-specific rules). Browser globals must be set explicitly:

```diff
 export default [
-  ...recommended(),
-  ...typescript(),
+  ...recommended({ globals: 'browser' }),
+  ...typescript(),
   ...frontend(),
 ];
```

---

### Recommended: Adopt ESLint v10 patterns

These changes are not required for the upgrade but are strongly recommended.
They take full advantage of ESLint v10's per-file config discovery.

#### Use `defineConfig`

Wrap your config array with `defineConfig` from `eslint/config` for
type-safe flat config authoring:

```js
import { defineConfig } from 'eslint/config';

import { recommended, typescript } from '@polygonlabs/apps-team-lint';

export default defineConfig([
  ...recommended({ globals: 'node' }),
  ...typescript(),
  { ignores: ['.claude/**'] },
]);
```

#### Per-package `eslint.config.js` in monorepos

In a pnpm monorepo, give each workspace package its own `eslint.config.js`
instead of using a single root config with path-based `files` overrides.
ESLint v10 walks up from each source file to find the nearest config —
packages with their own config use it automatically.

**`tsconfigRootDir` is required in every per-package config.** When ESLint
runs from the repository root (`eslint .`) and loads multiple per-package
`eslint.config.js` files in the same process, `typescript-eslint` detects
multiple candidate directories and errors unless each config explicitly
declares its own root. Always pass `tsconfigRootDir: import.meta.dirname`.

**Node.js package** (`packages/service/eslint.config.js`):

```js
import { defineConfig } from 'eslint/config';

import { recommended, typescript } from '@polygonlabs/apps-team-lint';

export default defineConfig([
  ...recommended({ globals: 'node' }),
  ...typescript({ tsconfigRootDir: import.meta.dirname }),
]);
```

**Frontend package** (`packages/example-frontend/eslint.config.js`):

```js
import { defineConfig } from 'eslint/config';

import { frontend, recommended, typescript } from '@polygonlabs/apps-team-lint';

export default defineConfig([
  ...recommended({ globals: 'browser' }),
  ...typescript({ tsconfigRootDir: import.meta.dirname }),
  ...frontend(),
]);
```

**Root `eslint.config.js`** (thin safety net — lints root-level config files
and catches packages that are missing their own config; `tsconfigRootDir` not
required here since only one config is active at the root level):

```js
import { defineConfig } from 'eslint/config';

import { recommended, typescript } from '@polygonlabs/apps-team-lint';

export default defineConfig([
  ...recommended({ globals: 'node' }),
  ...typescript(),
  { ignores: ['.claude/**'] },
]);
```

#### Root lint script

With per-package configs, a single `eslint .` from the repo root is all you
need. ESLint v10's per-file discovery uses each package's own config for
package files, and the root config for everything else.

```diff
-"lint": "pnpm -r run lint",
+"lint": "eslint .",
```

Each workspace package should still have its own `"lint": "eslint ."` script
for running lint in isolation during development.

#### TypeScript project references

For `projectService: true` to resolve cross-package TypeScript imports
correctly, the root `tsconfig.json` must reference each workspace package:

```json
{
  "files": [],
  "references": [
    { "path": "packages/schemas" },
    { "path": "packages/service" },
    { "path": "packages/client" }
  ]
}
```

Each package keeps its own `tsconfig.json`. No `tsconfigRootDir` needed.

---

*Future migrations will be documented here as new major versions are released.*
