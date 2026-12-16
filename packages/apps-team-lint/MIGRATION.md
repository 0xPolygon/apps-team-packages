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
and let `tsc` list what is now missing. From 3.0, a star re-export of a
generated module is exempt: one whose specifier has a `generated` or
`__generated__` path segment, or names a `*.gen` module
(`export * from './generated/index'`, `export * from './client.gen'`). The
exemption follows the specifier as written: a hand-written module placed
under `generated/`, named `*.gen`, or reached through `generated/..` is
exempt too, and review has to catch it. For any other you cannot list, add
`// eslint-disable-next-line no-restricted-syntax -- <reason>`.
If your config already sets `no-restricted-syntax`, add the
`ExportAllDeclaration` selector, exemption included (the README shows it),
to its array, because ESLint replaces rather than merges a rule's options
across config objects.

---

## 2.x → 3.0

3.0 makes `typescript()` report the type escape hatches listed below as
errors. Most repositories will see new errors on upgrade; the adoption path
below lets you upgrade first and pay the errors down afterwards.

### Breaking: type-safety rules are errors

**Parse at the boundary.** Most of what these rules report is untyped data
used as if it were typed: a parsed request body, an HTTP response, a JSON
file, a remote config. Validate it with a schema where it enters
(`const body = BodySchema.parse(await res.json())`); the inferred type then
flows on, and the reports downstream of that value go with it. Where you
validate on the next line, annotate the raw value as `unknown`
(`const raw: unknown = JSON.parse(text)`), which the rules allow. A bare
`as T` on an `any` value passes these rules more cheaply, but it asserts a
shape nothing checked and moves the error to wherever the data turns out to
be different: it is not the intended answer.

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
| `@typescript-eslint/ban-ts-comment` | `@ts-ignore` and `@ts-nocheck`, as before, and a `@ts-expect-error` whose description is shorter than ten characters | a description of at least three characters (typescript-eslint's default) |
| [`polygon/require-reasoned-disable`](./README.md#require-reasoned-disable) | a disable of a rule in this table that has no `-- reason` of at least ten characters after the rule name, or that is a block (`/* eslint-disable */`), file-wide or configuration comment; any disable of `ban-ts-comment` or of the rule itself, with or without a reason; a bare disable naming no rule | new |
| [`polygon/no-double-type-assertion`](./README.md#no-double-type-assertion) | a type assertion whose operand is itself a type assertion, through parentheses, `satisfies` or `!`: `x as unknown as T`, `<T><unknown>x`, `x as never as T`, `(x as unknown)! as T`; an inner `as const` is allowed | new |
| [`polygon/no-never-assertion`](./README.md#no-never-assertion) | a single assertion to `never` (`x as never`, `<never>x`), whose result fits any type | new |

`recommended()` now sets `linterOptions.reportUnusedDisableDirectives` to
`'error'` for every file it lints, JavaScript as well as TypeScript: a disable
directive that suppresses nothing fails lint (ESLint's default is a warning).
This applies to every rule's directives, not only the type-safety rules, so a
stale `eslint-disable` that you used to see as a warning is now an error.
Delete it, or run `pnpm exec eslint . --fix`, which removes unused directives.
Code generators often emit disable comments that suppress nothing in the
output they produce; keep generated directories out of lint with `ignores`
(for example `{ ignores: ['src/generated/**'] }`), or the upgrade fails on
them.

Fix each in this order (the messages of the two assertion rules give it in
full, and `polygon/require-reasoned-disable`'s message for a disable without a
reason starts from its first step): first narrow or
validate (a Zod schema, where `schema.parse(raw)` returns the typed value; an
`instanceof` guard or a type predicate that actually checks the value; or a fix to the upstream type); where
the language cannot express the type, a single assertion to the precise type,
or `as never` where nothing else fits; and if that is reported, disable the
rule on that one line with the reason:
`// eslint-disable-next-line <rule> -- <the constraint>`. For example,
TypeScript requires a mixin's constructor type to take `...args: any[]` (error
TS2545 otherwise):

```ts
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TS2545: a mixin constructor must take ...args: any[]
type Constructor = new (...args: any[]) => object;
```

If you followed `@polygonlabs/zod-to-openapi-heyapi`'s earlier advice to
write `registryPlugin({ ... }) as never` in your `openapi-ts.config.ts`, 3.0
reports that line. Use the package's `defineRegistryClientConfig()` instead:
it returns a typed `UserConfig`, so your config needs no assertion. If you
must assemble the plugin list yourself, `@hey-api/openapi-ts` types its
`plugins` slot as a closed union of its own plugins, so the assertion is
still needed there: keep that one line with a reason,
`// eslint-disable-next-line polygon/no-never-assertion -- <the reason>`.

These rules now apply to `.mts` and `.cts` files as well as `.ts` and `.tsx`.
Type-aware linting needs every file it lints to belong to a TypeScript
project, so a `.mts` or `.cts` file outside every tsconfig (a
`vitest.config.mts`, say) that 2.x skipped now fails with a parsing error,
"... was not found by the project service". Add the file to a tsconfig's
`include` (a package's `tsconfig.spec.json` is the usual home), or list it in
`allowDefaultProject` in a block after `typescript()`:

```js
{
  languageOptions: {
    parserOptions: { projectService: { allowDefaultProject: ['vitest.config.mts'] } }
  }
}
```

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
- an assertion to any type that evaluates to `never` other than the keyword
  itself: an alias (`type N = never; x as N`), `never | never`,
  `string & number` or `Extract<string, number>`, for the same reason;
- a generic cast helper (`function cast<T>(x: unknown): T { return x as T; }`),
  whose one assertion is from `unknown`;
- a type predicate or assertion function that checks nothing
  (`(x: unknown): x is User => true`, or an `asserts x is User` function
  with an empty body);
- whether a reason is true: `polygon/require-reasoned-disable` checks that
  one is written, and review judges it;
- a configuration comment that turns `polygon/require-reasoned-disable`
  itself off or down to a warning
  (`/* eslint polygon/require-reasoned-disable: "off" */`, or `"warn"`): a
  rule that is off does not run, and a warning does not fail lint, so nothing
  in this package can stop it; look for it in review. A block disable of the
  rule, and a configuration comment that replaces its options, are reported;
- `.astro` frontmatter, which gets none of the rules above (see below).

### Test files keep an allowance

Files matching any of these globs (relative to the directory of the ESLint
config that applies) relax these for mocking ergonomics:

- `**/*.{test,spec}.{ts,tsx,mts,cts}`;
- `**/{test,tests,__tests__,e2e,__fixtures__,__mocks__}/**`;
- `**/vitest{.,-}setup.{ts,tsx,mts,cts}`, `**/vitest.*.setup.{ts,tsx,mts,cts}`
  and `**/vitest.globalSetup.{ts,tsx,mts,cts}` (vitest setup files: vitest
  has no default name, so these are the names our repositories use).

The directory glob matches every file under any directory named `test`,
`tests`, `__tests__`, `e2e`, `__fixtures__` or `__mocks__`, at any depth,
whether or not the file is a test: `src/routes/test/handler.ts` is relaxed
too. Tooling that is not test code, such as a load-test harness, is not
covered. The allowance follows
the name and directory only, so a production module can opt into it by being
named `*.test.ts` or placed under a `test/` directory, and nothing stops other
production code importing it; review such names and paths outside your test
suites.

- `no-explicit-any`, `no-non-null-assertion` and all five `no-unsafe-*` rules
  are off;
- `polygon/no-double-type-assertion` and `polygon/no-never-assertion` are off.

`ban-ts-comment` and `polygon/require-reasoned-disable` apply in test files as
in production code.

`ban-ts-comment` may not be disabled anywhere, with or without a reason: a
disable of it would admit `@ts-ignore`, and `@ts-nocheck`, which turns the type
checker off for the whole file. Where TypeScript reports an error the language
cannot avoid, use `// @ts-expect-error -- <why>`.

`no-non-null-assertion` is off in test files: a wrong `!` in a test throws and
fails the test, which is what a test wants. Where a testing library offers a
throwing query (`getByTestId` rather than `queryByTestId(...)!`), it is still
the better code. An existing `eslint-disable` for it in a test file now
disables nothing and is reported as unused, like the `no-explicit-any` ones
below.

Test helpers that live elsewhere (for example `src/testing/`) are production
code to these globs. If your repository has such a directory, add a block for
it to your own config after `typescript()`.

Because the allowance turns `no-explicit-any` off in test files, an existing
`eslint-disable` comment for `@typescript-eslint/no-explicit-any` in a test
file now disables nothing, and ESLint reports it as an unused directive, which
is an error. If it has no reason, `polygon/require-reasoned-disable` reports it
too, with a message that says to delete the directive if nothing on that line
needs it: do that, since a reason would clear neither error. Delete those
comments (`pnpm exec eslint . --fix` does).

`astro()` turns the five `no-unsafe-*` rules off inside `<script>` blocks,
whose extracted files have no type information, as it already did for the
other type-aware rules; `no-explicit-any`, `no-non-null-assertion`,
`polygon/no-double-type-assertion` and `polygon/no-never-assertion` still run
there. `.astro` templates and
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
2. Run `pnpm exec eslint . --fix` to delete the disable directives that no
   longer suppress anything, then `pnpm exec eslint .` to see what the new
   rules report.
3. Fix what you can by narrowing or validating. For what is left, choose the
   smallest escape that fits, always with a reason:

   - **A line.** Where the language cannot express one type, disable the rule
     on that line with a comment that names the constraint:
     `// eslint-disable-next-line <rule> -- <the constraint>`, or a
     `// @ts-expect-error -- <why>`.
   - **A file.** Where a whole file cannot be typed yet (code generated
     against an untyped interface, say), turn the rules off for that file in
     your ESLint config, in a block placed after `typescript()` whose comment
     says why and links the issue for the work that will remove it:

     ```js
     {
       // Built on <library>'s untyped plugin interface; removed by <issue link>.
       files: ['src/generated-plugin.ts'],
       rules: {
         '@typescript-eslint/no-explicit-any': 'off',
         '@typescript-eslint/no-unsafe-member-access': 'off'
       }
     }
     ```

   - **A whole repository, mid-migration only.** If the count is too large to
     fix or explain in one pull request, ESLint's bulk suppressions can hold
     the existing violations while you work through them:
     `pnpm exec eslint . --suppress-all` writes `eslint-suppressions.json`,
     which you commit, and ESLint then fails only on violations not in it.
     Treat it as temporary, and know its limits: it records a count per rule
     per file, so a violation added in a file where one was removed is not
     seen; and it is read from, and its file paths are relative to, the
     directory ESLint runs in, so in a monorepo a root file holds only when
     every package is linted from the repository root, not by its own `lint`
     script. Run `pnpm exec eslint . --prune-suppressions` as
     entries are fixed, and delete the file once it is empty.

This repository has one file that cannot be typed yet:
`packages/zod-to-openapi-heyapi/src/index.ts` builds on hey-api's untyped
plugin DSL. Its package's `eslint.config.js` turns the `any` and
double-assertion rules off for that file alone, in a block that says why and
names the issue whose typed wrapper removes it
([apps-team-packages#106](https://github.com/0xPolygon/apps-team-packages/issues/106)).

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
