# Changelog

## 3.0.1

### Patch Changes

- [#118](https://github.com/0xPolygon/apps-team-packages/pull/118) [`ed1fab5`](https://github.com/0xPolygon/apps-team-packages/commit/ed1fab51367ababcc960ed83953bae423f187934) Thanks [@MaximusHaximus](https://github.com/MaximusHaximus)! - Allow a default export in the OpenCode plugin at `.opencode/plugins/daystrom.js`

  OpenCode 2.x loads only a module's default export, so `recommended()` no longer reports
  `import-x/no-default-export` for that file. Every other file keeps the same rules.

## 3.0.0

### Major Changes

- [#105](https://github.com/0xPolygon/apps-team-packages/pull/105) [`f3b57fe`](https://github.com/0xPolygon/apps-team-packages/commit/f3b57feaec1d83d4e556495e1fb1060b86384245) Thanks [@MaximusHaximus](https://github.com/MaximusHaximus)! - Report type escape hatches as errors in `typescript()`, and allow one with a written reason

  `typescript()` now reports these as errors: explicit `any`, non-null assertions (`value!`), unsafe use of `any` values (the five `@typescript-eslint/no-unsafe-*` rules), `@ts-ignore`, `@ts-nocheck` and a `@ts-expect-error` without a description of at least ten characters, and two new rules: `polygon/no-double-type-assertion`, which flags a type assertion whose operand is itself a type assertion (`x as unknown as T`, `x as never as T`, `(x as unknown)! as T`, but not an inner `as const`), and `polygon/no-never-assertion`, which flags a single assertion to `never` (`x as never`), whose result fits any type. The rules apply to `.ts`, `.tsx`, `.mts` and `.cts` files.

  Where the language cannot express a type, an escape is still possible, with its reason written down: `// eslint-disable-next-line <rule> -- <why>` on the one line, or `// @ts-expect-error -- <why>`. The new `polygon/require-reasoned-disable` rule reports a disable of these rules without a reason of at least ten characters, a block or file-wide disable of one of them, a `/* eslint <rule>: ... */` configuration comment that names one of them whatever it sets, any disable of `ban-ts-comment` (a reasoned disable of it is not possible, since it would admit `@ts-ignore` and the file-wide `@ts-nocheck`; use a described `@ts-expect-error`), any disable of `polygon/require-reasoned-disable` itself, and a bare disable that names no rule; disables of other rules are not affected. A whole file that cannot be typed yet is turned off in your ESLint config instead, with a comment saying why. `recommended()` now makes unused disable directives errors rather than warnings, in every file it lints and for every rule; `eslint --fix` deletes them, and generated code that carries such comments should be kept out of lint with `ignores`.

  The order of preference is: narrow or validate first; where the language cannot express the type, a single assertion; and only then a disable with a reason that names the constraint. The messages of `polygon/no-double-type-assertion` and `polygon/no-never-assertion` give it in full, and the message for a disable without a reason starts from its first step and says to delete the directive if nothing on that line needs it.

  Not checked, so left to review: a single assertion from `unknown` or `any` (`JSON.parse(raw) as User`; typescript-eslint's `no-unsafe-type-assertion` is not enabled); two assertions that are not directly stacked, or an assertion to a type other than the `never` keyword that evaluates to `never` (an alias, `never | never`, `string & number`); a generic cast helper; a type predicate or assertion function that checks nothing; whether a written reason is true; a configuration comment that turns `polygon/require-reasoned-disable` itself off or down to a warning, which nothing in the package can stop (a block disable of it, or a configuration comment that replaces its options, is reported); and `.astro` frontmatter.

  Test code (`**/*.{test,spec}.{ts,tsx,mts,cts}`, every file under a `test`, `tests`, `__tests__`, `e2e`, `__fixtures__` or `__mocks__` directory, and vitest setup files named `vitest.setup.*`, `vitest-setup.*`, `vitest.<name>.setup.*` or `vitest.globalSetup.*`) keeps an allowance: `any`, unsafe `any` use, non-null assertions, double assertions and `as never` are allowed there. `@ts-ignore` is still reported in tests, and a disable there needs a reason, as in production code. The directory glob relaxes every file under any directory with one of those names, at any depth, and the allowance follows name and directory only, so a production file named or placed to match it is relaxed too.

  `polygon/require-reasoned-disable` parses disable and configuration comments with the comment parser ESLint itself has installed, loaded from ESLint's own dependencies, so it reads every rule name with the same code as the ESLint that runs it, including quoted names and escapes inside a quoted key. This is tested with pnpm installs; npm and yarn layouts have not been exercised.

  ## Other breaking changes
  - `eslint-plugin-jsx-a11y` is now an optional peer dependency instead of a dependency. Install it yourself if you use `astro()` with accessibility on.
  - A star re-export of a generated module is exempt from the `export *` ban: one whose specifier has a `generated` or `__generated__` path segment, or names a `*.gen` module (`export * from './generated/index'`, `export * from './client.gen'`). The exemption follows the specifier as written, so a hand-written module placed under `generated/`, named `*.gen`, or reached through `generated/..` is exempt too and is left to review. Every other `export *` stays an error.
  - The optional `typescript` peer range is now `>=5.0.0 <6.1.0`, matching what `typescript-eslint` supports.

  See MIGRATION.md (2.x → 3.0) for the adoption path: a reasoned disable for a line, a config block for a file, and ESLint's bulk suppressions only for a whole repository mid-migration.

## 2.3.0

### Minor Changes

- [#91](https://github.com/0xPolygon/apps-team-packages/pull/91) [`7ead8ee`](https://github.com/0xPolygon/apps-team-packages/commit/7ead8ee8a80ea39389084644781a906b323369a3) Thanks [@MaximusHaximus](https://github.com/MaximusHaximus)! - Forbid `export * from '…'` and `export * as ns from '…'` in `recommended()`

  Barrels must now list their re-exports explicitly, values in `export { … }` and types in `export type { … }`. A star re-export hides which names are types, so it silently pulls them through as values and slips past `@typescript-eslint/consistent-type-exports`.

  The rule is an error, so repos that still use `export *` will fail lint on upgrade. See [MIGRATION.md](./MIGRATION.md#export--ban) for how to fix each case. If your config sets `no-restricted-syntax` itself, add the `ExportAllDeclaration` selector to it, since ESLint replaces rather than merges a rule's options.

## 2.2.2

### Patch Changes

- [#73](https://github.com/0xPolygon/apps-team-packages/pull/73) [`006cf08`](https://github.com/0xPolygon/apps-team-packages/commit/006cf081e794bb156cee0f37fabc450c5b03e7c5) Thanks [@MaximusHaximus](https://github.com/MaximusHaximus)! - Ship the LICENSE file inside the published npm package

  The previous release added the Apache-2.0 license at the repo root and
  declared it in package.json, but npm only auto-includes a LICENSE file
  in the packed tarball when it lives in the same directory as the
  package's own package.json. The license metadata was correct but the
  actual license text was missing from the published package — this adds
  it.

## 2.2.1

### Patch Changes

- [#71](https://github.com/0xPolygon/apps-team-packages/pull/71) [`aa81b1a`](https://github.com/0xPolygon/apps-team-packages/commit/aa81b1a73e0b4711d195c12e12120f5f67191305) Thanks [@MaximusHaximus](https://github.com/MaximusHaximus)! - Add Apache-2.0 license: the package now declares `"license": "Apache-2.0"` in its `package.json`, and the repository carries the full Apache License 2.0 text. Previously no license was declared.

## 2.2.0

### Minor Changes

- 9db9fd9: Add first-class Astro support via a new `astro()` ESLint config, available from the `@polygonlabs/apps-team-lint/astro` subpath.

  Astro lives on its own subpath so repos without `.astro` files don't load the Astro toolchain. Compose it after `recommended()` and `typescript()`:

  ```js
  import { recommended, typescript } from '@polygonlabs/apps-team-lint';
  import { astro } from '@polygonlabs/apps-team-lint/astro';

  export default defineConfig([
    ...recommended({ globals: 'browser' }),
    ...typescript(),
    ...astro()
  ]);
  ```

  `astro()` builds on `eslint-plugin-astro`'s recommended config (Astro parser, the `<script>`-extracting processor, and per-region globals) and adds:
  - the `client-side-ts` processor, so client `<script>` blocks lint as TypeScript — Astro's first-class inline pattern is fully supported;
  - the TypeScript parser for the frontmatter, so typed frontmatter (`interface Props`, `const x: T`) parses instead of erroring;
  - the team's import-sorting, `import-x/no-duplicates`, and `no-param-reassign` rules on the `.astro` frontmatter;
  - `astro/no-set-html-directive` as a security error;
  - the jsx-a11y **recommended** accessibility ruleset, **on by default** — pass `astro({ a11y: false })` to disable it for internal tooling.

  `eslint-plugin-astro` and `eslint-plugin-jsx-a11y` are provided transitively, so you don't install them yourself.

  `astro/no-unsafe-inline-scripts` is deliberately not enabled — it bans Astro's idiomatic inline `<script>import>` pattern, and strict CSP is an app-level policy. Type-aware rules don't run inside `<script>` blocks (that's `astro check`'s job). See the README and MIGRATION guide for adoption details.

## 2.1.0

### Minor Changes

- 50edeeb: Add `polygon/no-discarded-typed-registry-chain` rule to the `typescript()` preset.

  Catches the partial-discard case in `@polygonlabs/openapi-registry`'s chainable API that the type-level `OperationsOf<F>` brand can't detect: `r.registerPath({…});` (or `.registerSecurityScheme(…)`, or `.with(…)`) in expression-statement position on a `TypedRegistry` receiver still mutates the underlying registry at runtime, but the type-level narrow is dropped — downstream consumers reading `OperationsOf<typeof buildRegistry>` see a manifest with that operation missing, even though the OpenAPI spec contains it. The rule is type-aware (uses `parserServices` from the existing `projectService: true` setup) so it only fires on `TypedRegistry` receivers — same-named methods on unrelated classes are not flagged.

  The rule is enabled at `'error'` severity in the `typescript()` preset, so consuming repos pick it up automatically when they update.

  To opt out for a deliberate test fixture (e.g. demonstrating the failure mode), add a scoped `eslint-disable polygon/no-discarded-typed-registry-chain` directive with a `--` comment explaining why.

## 2.0.2

### Patch Changes

- 04e690a: Underscore-prefixed variables and parameters no longer trigger the unused-vars error.

  Overrides `@typescript-eslint/no-unused-vars` from `tseslint.configs.recommended` to add
  `argsIgnorePattern` and `varsIgnorePattern` matching `/^_/`, restoring the conventional
  behaviour where a leading underscore signals an intentionally unused name — most commonly
  needed for the mandatory fourth parameter in Express error-handling middleware.

## 2.0.1

### Patch Changes

- 820c80a: `MIGRATION.md` is now included in the published npm bundle.

  Previously, `MIGRATION.md` was present in the repository but absent from the `files`
  allowlist in `package.json`, so it was silently dropped when packages were published
  to the registry. Consumers who installed a package and looked for migration guidance
  would find no file. Adding `"MIGRATION.md"` to `files` ensures it ships alongside
  `dist/` in every release.

## 2.0.0

### Major Changes

- f5938b5: ## Breaking changes

  **`markdownlint` and `commitlint` are now functions.** Call them to get the config:

  ```diff
  -export default markdownlint;
  +export default markdownlint();

  -export default commitlint;
  +export default commitlint();
  ```

  **`markdownlint` and `commitlint` removed from the main entry point.** Import
  from the subpath instead:

  ```diff
  -import { markdownlint } from '@polygonlabs/apps-team-lint';
  +import { markdownlint } from '@polygonlabs/apps-team-lint/markdownlint';

  -import { commitlint } from '@polygonlabs/apps-team-lint';
  +import { commitlint } from '@polygonlabs/apps-team-lint/commitlint';
  ```

  ## New

  **`markdownlint()` accepts `config` and `ignores` overrides.** `ignores`
  replaces the base ignore list — import `baseIgnores` to compose with it:

  ```js
  import { baseIgnores, markdownlint } from '@polygonlabs/apps-team-lint/markdownlint';

  markdownlint({ ignores: [...baseIgnores, '**/generated/**'] });
  markdownlint({ config: { MD013: { line_length: 120 } } });
  ```

  The `config` parameter is typed as `Configuration` from `markdownlint`.

  **`baseIgnores` is now a named export** from
  `@polygonlabs/apps-team-lint/markdownlint`.

  **`CHANGELOG.md` excluded from linting.** Changelog files are auto-generated
  by changesets — the generated structure reliably triggers MD022 and MD024
  violations that `--fix` cannot resolve.

### Patch Changes

- a7c5dfb: `@polygonlabs/apps-team-lint` has moved to a new monorepo. The package name, version, and public API are unchanged — no code changes required.

## 1.0.0

### Major Changes

- df9cb08: ## Dependencies
  - Bump `eslint` peer dependency from `^9.0.0` to `^10.0.0`
  - Pin `eslint-plugin-import-x` to `^4.16.2` — minimum version with ESLint v10
    peer support (fixes runtime crash in `no-default-export` rule on v10)

  ## API changes

  **`javascript()` removed.** Use `recommended({ globals: 'node' })` instead.

  **`typescript(options?)`** — `globals` option removed; `tsconfigRootDir` option
  kept and now the sole option:

  ```diff
  - ...javascript({ globals: 'node' }),
  - ...typescript({ globals: 'node', tsconfigRootDir: import.meta.dirname }),
  + ...recommended({ globals: 'node' }),
  + ...typescript({ tsconfigRootDir: import.meta.dirname }),
  ```

  - **`globals`** — moved to `recommended({ globals })`, applied to all code
    files uniformly.
  - **`tsconfigRootDir`** — kept. Required in monorepo per-package configs; omit
    for single-package repos. When `eslint .` runs from the repo root across
    multiple packages, `typescript-eslint` detects multiple candidate directories
    and errors without this explicit declaration.

  **`recommended(options?)`** — gains `{ globals?: 'node' | 'browser' | Record<string, boolean> }`.

  **`frontend()`** — browser globals removed internally. Set browser globals via
  `recommended({ globals: 'browser' })` alongside it. `frontend()` now only
  provides the `.tsx` default-export exemption.

  See [MIGRATION.md](./MIGRATION.md) for the full migration guide.

## 0.2.0

### Minor Changes

- 47d0cc1: Add `release` as a valid conventional commit type. Extends `@commitlint/config-conventional`'s `type-enum` rule and interactive `prompt` configuration so that `release: version packages` (used by the changesets release pipeline) passes commitlint validation in all team repositories.

## 0.1.1

### Fixed

- Use `resolver-next` with `createTypeScriptImportResolver()` instead of
  the string-based `'import-x/resolver': { typescript: true }` config.
  This resolves the `eslint-import-resolver-typescript` module inside
  `@polygonlabs/apps-team-lint` (where it is a declared dependency)
  rather than relying on the consumer's project root to find it.
  Consumers no longer need `eslint-import-resolver-typescript` as a
  direct devDependency.

## 0.1.0

Initial release. Composable ESLint, commitlint, and markdownlint
configurations for the Polygon Apps Team.
