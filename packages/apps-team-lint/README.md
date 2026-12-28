# @polygonlabs/apps-team-lint

Shared lint configurations for Polygon TypeScript repositories.

Bundles ESLint, markdownlint, and commitlint configs into a single
package so repos update by bumping one dependency version instead of
copying config files.

## Upgrading

| From | To | Guide |
| ---- | -- | ----- |
| 2.x  | 3.0 | [MIGRATION.md](./MIGRATION.md#2x--30) |
| 1.x  | 2.0 | [MIGRATION.md](./MIGRATION.md#1x--20) |
| 0.x  | 1.0 | [MIGRATION.md](./MIGRATION.md#0x--10) |

## Install

```bash
pnpm add -D @polygonlabs/apps-team-lint eslint typescript
```

`eslint` and `typescript` are peer dependencies — keep them in your repo's
devDependencies.

The main entry point (`@polygonlabs/apps-team-lint`) exports only the ESLint
config functions. Markdownlint and commitlint configs are available via explicit
subpath imports:

- `@polygonlabs/apps-team-lint/markdownlint`
- `@polygonlabs/apps-team-lint/commitlint`

The following packages are now provided transitively and
can be removed from your devDependencies:

- `eslint-config-prettier`
- `eslint-import-resolver-typescript`
- `eslint-plugin-import-x`
- `eslint-plugin-perfectionist`
- `globals`
- `typescript-eslint`
- `@commitlint/config-conventional`

### Testing an unpublished build

To consume an unpublished build of this package in another repo (e.g. to trial
a change before release), **`link:` the package directory — do not `file:` it**:

```bash
pnpm add -D "link:../path/to/apps-team-packages/packages/apps-team-lint"
```

`link:` points at the live package directory, so the exports resolve the
TypeScript source directly — no build step. `file:` instead *packs* the
directory honoring `files` (which ships only `dist/`), which is publish-shaped
and omits `src/`, so the source exports fail to resolve. Use `file:` / `pnpm
pack` only to validate the published artifact.

## ESLint

Three composable function exports from the main entry point, each returning a
flat config array. Always spread `recommended()` first. Astro projects also get
an [`astro()`](#astro-components) export from the `/astro` subpath.

### Single-package repo — Node.js

```js
// eslint.config.js
import { defineConfig } from 'eslint/config';

import { recommended, typescript } from '@polygonlabs/apps-team-lint';

export default defineConfig([
  ...recommended({ globals: 'node' }),
  ...typescript(),
]);
```

### Single-package repo — Frontend (browser globals)

```js
// eslint.config.js
import { defineConfig } from 'eslint/config';

import { frontend, recommended, typescript } from '@polygonlabs/apps-team-lint';

export default defineConfig([
  ...recommended({ globals: 'browser' }),
  ...typescript(),
  ...frontend(),
]);
```

> **Monorepo?** Each workspace package needs its own `eslint.config.js` and
> must pass `tsconfigRootDir: import.meta.dirname` to `typescript()`. See
> [Monorepo setup](#monorepo-setup) below.

### Astro components

Astro support ships as a separate subpath export —
`@polygonlabs/apps-team-lint/astro` — because most repos have no `.astro` files
and shouldn't pay to load the Astro toolchain just by importing the package.
Spread `astro()` **after** `recommended()` and `typescript()`:

```js
// eslint.config.js
import { defineConfig } from 'eslint/config';

import { recommended, typescript } from '@polygonlabs/apps-team-lint';
import { astro } from '@polygonlabs/apps-team-lint/astro';

export default defineConfig([
  ...recommended({ globals: 'browser' }),
  ...typescript(),
  ...astro(),
]);
```

`eslint-plugin-astro` is provided transitively. `eslint-plugin-jsx-a11y`, which
the accessibility ruleset needs, is an optional peer dependency: install it in a
repository that uses `astro()` with accessibility on (the default):

```bash
pnpm add -D eslint-plugin-jsx-a11y
```

`astro()` builds on `eslint-plugin-astro`'s recommended
config (the Astro parser, the `<script>`-extracting processor, and per-region
globals: Node for the build-time frontmatter, browser for client `<script>`
blocks) and adds:

- the `client-side-ts` processor, so client `<script>` blocks are linted as
  **TypeScript** — inline `<script>` (including TS) is Astro's first-class,
  bundled pattern, and the team's rules apply inside it;
- the TypeScript parser for the frontmatter, so typed frontmatter
  (`interface Props`, `const x: T = …`) parses instead of erroring;
- the team's import-sorting, `import-x/no-duplicates`, and `no-param-reassign`
  rules on the `.astro` frontmatter (which `recommended()`/`typescript()` skip,
  since their file globs match the virtual `<script>` files but not the
  `.astro` file itself);
- `astro/no-set-html-directive` as a security error;
- the jsx-a11y **recommended** accessibility ruleset.

**Accessibility is on by default.** Pass `astro({ a11y: false })` only for
genuinely internal tooling where a11y findings are noise rather than defects.
The a11y rules surface under the **`astro/jsx-a11y/*`** namespace (the plugin
re-exports jsx-a11y through its own `astro/` prefix) — grepping for a bare
`jsx-a11y/` will wrongly read as "a11y is off".

`astro()` takes no `tsconfigRootDir`. Type-*aware* rules (e.g.
`no-floating-promises`) do **not** run inside `<script>` blocks or `.astro`
files — those virtual files are not part of any tsconfig project, so type-aware
rules are disabled there. Type errors in `.astro` are `astro check`/`tsc`'s job,
not ESLint's. In a monorepo, still pass `tsconfigRootDir` to `typescript()` as
usual.

> **Expected install warning.** `eslint-plugin-jsx-a11y@6` declares an ESLint
> `^3 – ^9` peer range, so pnpm prints an unmet-peer warning on ESLint 10. This
> is why it is an optional peer here rather than a dependency: repositories that
> do not use `astro()` no longer see the warning. It is harmless — the a11y rules run correctly on ESLint 10; the package simply
> hasn't widened its peer range yet (track upstream at
> <https://github.com/jsx-eslint/eslint-plugin-jsx-a11y/issues>). To silence it,
> add to the consuming repo's `package.json`:
>
> ```jsonc
> // package.json
> "pnpm": {
>   "peerDependencyRules": {
>     "allowedVersions": { "eslint-plugin-jsx-a11y>eslint": "10" }
>   }
> }
> ```

#### A deliberate omission

**`astro/no-unsafe-inline-scripts` is not enabled.** Despite its name it bans
*every* inline `<script>` without a `src` — including Astro's idiomatic
`<script>import './client.js'</script>` bundling pattern. Strict-CSP,
external-only scripts is an app-level policy a repo can opt into, not a sensible
team-wide error. Add it to your own config if your app needs it; don't add it to
this preset.

### Adding repo-specific overrides

Append additional config objects after the presets:

```js
import { defineConfig } from 'eslint/config';

import { recommended, typescript } from '@polygonlabs/apps-team-lint';

export default defineConfig([
  ...recommended({ globals: 'node' }),
  ...typescript(),
  { ignores: ['**/generated/**'] },
  {
    files: ['scripts/**/*.js'],
    rules: { 'no-console': 'off' },
  },
]);
```

### Monorepo setup

ESLint v10 discovers configs per-file, so each workspace package can have
its own `eslint.config.js`. The root config acts as a thin safety net for
root-level files and any packages missing their own config.

**Monorepo — per-package `eslint.config.js` (recommended):**

Each workspace package gets its own `eslint.config.js`. Pass
`tsconfigRootDir: import.meta.dirname` to `typescript()` — this is required
when running `eslint .` from the repo root with multiple packages.

```js
// packages/service/eslint.config.js
import { defineConfig } from 'eslint/config';

import { recommended, typescript } from '@polygonlabs/apps-team-lint';

export default defineConfig([
  ...recommended({ globals: 'node' }),
  ...typescript({ tsconfigRootDir: import.meta.dirname }),
]);
```

**Frontend package:**

```js
// packages/example-frontend/eslint.config.js
import { defineConfig } from 'eslint/config';

import { frontend, recommended, typescript } from '@polygonlabs/apps-team-lint';

export default defineConfig([
  ...recommended({ globals: 'browser' }),
  ...typescript({ tsconfigRootDir: import.meta.dirname }),
  ...frontend(),
]);
```

**Root `eslint.config.js`** (thin safety net — lints root-level files and
provides fallback for packages without their own config; no `tsconfigRootDir`
needed at the root level):

```js
import { defineConfig } from 'eslint/config';

import { recommended, typescript } from '@polygonlabs/apps-team-lint';

export default defineConfig([
  ...recommended({ globals: 'node' }),
  ...typescript(),
  { ignores: ['.claude/**'] },
]);
```

Root `package.json` lint script: `"lint": "eslint ."` — ESLint v10's
per-file config discovery means this single command uses each package's
own config automatically.

### Exports reference

| Export | Options | What it configures |
| --- | --- | --- |
| `recommended(options?)` | `{ globals?: 'node' \| 'browser' \| Record<string, boolean> }` | Global ignores, import sorting (perfectionist), import-x rules, core rules (`no-param-reassign`, the [`export *` ban](#no-export-star), etc.), default-export exemptions for config files and the OpenCode plugin at `.opencode/plugins/daystrom.js`, Prettier compatibility, environment globals, unused disable directives as errors |
| `typescript(options?)` | `{ tsconfigRootDir?: string }` — required in monorepo per-package configs | TS-ESLint recommended rules, type-aware linting (`projectService`), TS import resolver, `consistent-type-imports`, `no-floating-promises`, the [type-safety rules](#type-safety-rules) (`no-explicit-any`, `no-non-null-assertion`, the five `no-unsafe-*` rules, `ban-ts-comment`, [`polygon/no-double-type-assertion`](#no-double-type-assertion), [`polygon/no-never-assertion`](#no-never-assertion), each disable needing a reason: [`polygon/require-reasoned-disable`](#require-reasoned-disable)) with a test-file allowance, [`polygon/no-discarded-typed-registry-chain`](#no-discarded-typed-registry-chain) |
| `frontend()` | none | `no-default-export` exemption for `.tsx` files |
| [`astro(options?)`](#astro-components) — imported from `@polygonlabs/apps-team-lint/astro` | `{ a11y?: boolean }` — accessibility ruleset, default `true` | `eslint-plugin-astro` recommended, `client-side-ts` processor (TypeScript in `<script>`), TypeScript parser + team import rules on the frontmatter, `astro/no-set-html-directive` error, jsx-a11y recommended (on by default) |

## Type-safety rules

`typescript()` reports these type escape hatches as errors:

- `@typescript-eslint/no-explicit-any`
- `@typescript-eslint/no-non-null-assertion`
- `@typescript-eslint/no-unsafe-argument`, `no-unsafe-assignment`,
  `no-unsafe-call`, `no-unsafe-member-access` and `no-unsafe-return`: using a
  value typed `any`, wherever the `any` came from
- `@typescript-eslint/ban-ts-comment`: `@ts-ignore` and `@ts-nocheck`, and a
  `@ts-expect-error` without a description of at least ten characters
- [`polygon/no-double-type-assertion`](#no-double-type-assertion)
- [`polygon/no-never-assertion`](#no-never-assertion)
- [`polygon/require-reasoned-disable`](#require-reasoned-disable): a disable of
  any rule above that is not on one line with a written reason, and any
  disable of `ban-ts-comment`, which may not be disabled at all

They apply to `.ts`, `.tsx`, `.mts` and `.cts` files.

Start at the boundary: validate untyped data with a schema where it enters; a
bare `as T` on an `any` value passes these rules more cheaply, but is not the
intended answer.

The order of preference is:

1. Narrow or validate: parse untyped data with a Zod schema, guard with
   `instanceof` or a type predicate that actually checks the value, or fix
   the upstream type.
2. Where the language cannot express the type, a single assertion to the
   precise type (`value as T`), or `as never` where nothing else fits.
3. If what is left is still reported, keep that one line with a reason that
   names the constraint.

The messages of `polygon/no-double-type-assertion` and
`polygon/no-never-assertion` give this order in full, and
`polygon/require-reasoned-disable`'s message for a disable without a reason
starts from its first step, and says to delete the directive if nothing on its
line needs it (a rule cannot know which directives ESLint will find unused, so
a disable that suppresses nothing gets this message as well as the unused
directive error, and deleting it clears both). The typescript-eslint rules keep their own
messages, which do not.

**When the language cannot express it.** Some code needs an escape: a type
TypeScript cannot infer, or a library that ships no types. Write it on one
line, and say why:

```ts
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- TS2545: a mixin constructor must take ...args: any[]
type Constructor = new (...args: any[]) => object;

// @ts-expect-error -- the library's types omit the optional second argument
legacy.init(config, hooks);
```

A reasoned disable of `ban-ts-comment` is not possible: it would admit
`@ts-ignore`, and `@ts-nocheck`, which turns the type checker off for the
whole file. A TypeScript error the language cannot avoid takes a described
`@ts-expect-error`, as above.

The reason goes after `--` (with a space each side) and should name the
constraint, so a reviewer can judge it and a later reader can tell when it no longer holds. A disable that
no longer suppresses anything is a lint error, and TypeScript reports a
`@ts-expect-error` whose error is gone, so a stale escape cannot stay behind. A whole file that cannot
be typed (code generated against an untyped interface, for example) is turned
off in your ESLint config instead, in a block whose comment says why and names
the issue that removes it; see [MIGRATION.md](./MIGRATION.md#adopting-30).

**Not checked.** These still pass lint, so review has to catch them:

- a single assertion from `unknown` or `any` (`JSON.parse(raw) as User`);
  typescript-eslint's `no-unsafe-type-assertion` reports these and is left
  out for now (see [MIGRATION.md](./MIGRATION.md#what-30-does-not-check));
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
- whether a reason is true: the rule checks that one is written, and review
  judges it;
- a configuration comment that turns `polygon/require-reasoned-disable`
  itself off or down to a warning
  (`/* eslint polygon/require-reasoned-disable: "off" */`, or `"warn"`): a
  rule that is off does not run, and a warning does not fail lint, so nothing
  in this package can stop it; look for it in review. A block disable of the
  rule, and a configuration comment that replaces its options, are reported;
- `.astro` frontmatter, which gets none of these rules.

**Test-file allowance.** In test code, `no-explicit-any`, `no-non-null-assertion`,
the five `no-unsafe-*` rules, `polygon/no-double-type-assertion` and
`polygon/no-never-assertion` are
off, for mocking ergonomics. Test code is a file matching any of:

- `**/*.{test,spec}.{ts,tsx,mts,cts}`;
- `**/{test,tests,__tests__,e2e,__fixtures__,__mocks__}/**`: every file
  under a test, end-to-end, fixtures or mocks directory;
- `**/vitest{.,-}setup.{ts,tsx,mts,cts}`, `**/vitest.*.setup.{ts,tsx,mts,cts}`
  and `**/vitest.globalSetup.{ts,tsx,mts,cts}`: vitest setup files, by the
  names our repositories use (vitest itself has no default name).

`ban-ts-comment` stays on, and a disable in a test
file needs a reason, as in production code. The globs are matched relative
to the directory of the ESLint config in use, and the directory glob relaxes
every file under any directory with one of those names, at any depth, test
or not. The allowance follows the file's name and directory
only: a production module named `*.test.ts` or placed under a `test/`
directory gets the relaxed rules, and nothing stops other production code
importing it. Review new files with those names or paths outside your test
suites. Test helpers outside the globs (such as `src/testing/`) count as
production code unless your own config adds a block for them.

Upgrading an existing repository with many violations? See
[MIGRATION.md](./MIGRATION.md#adopting-30).

`astro()` turns the type-aware `no-unsafe-*` rules off inside `<script>`
blocks, along with the other type-aware rules (see
[Astro components](#astro-components)); the other type-safety rules still run
there.

## Barrel exports

### no-export-star

`recommended()` forbids `export * from '…'` and `export * as ns from '…'`
(via `no-restricted-syntax` on `ExportAllDeclaration`) at `'error'`
severity. Barrels list their names explicitly: values in `export { … }`,
types in `export type { … }`. A star re-export hides which names are
types, so it silently pulls them through as values and slips past
`@typescript-eslint/consistent-type-exports`.

A star re-export of a generated module is exempt, because its names change
whenever the generator runs and a hand-kept list would go stale. A
specifier counts as generated when one of its path segments is `generated`
or `__generated__` (`./generated/index`, `./generated`), or when the module
is named `*.gen`, with or without a JS or TS extension (`./client.gen`,
`./sdk.gen.ts`). Names that only contain the word, such as
`../generated-utils`, `./generated.ts` or `./regenerated/index`, are not
exempt. The exemption follows the specifier as written, not the file it
resolves to: a hand-written module placed under `generated/`, named `*.gen`,
or reached through a path that passes through `generated/..` is exempt too,
and review has to catch it.

ESLint replaces rather than merges a rule's options across config
objects, so if your own config sets `no-restricted-syntax`, repeat this
selector in it:

```js
'ExportAllDeclaration:not([source.value=/(^|\\x2F)(generated|__generated__)(\\x2F|$)|\\.gen(\\.[cm]?[jt]sx?)?$/])'
```

For any other star re-export you cannot list, use a scoped
`eslint-disable-next-line no-restricted-syntax -- reason`.

## Custom rules

The `typescript()` preset registers an internal `polygon/*` plugin
holding the team's own rules.

### no-double-type-assertion

Flags a type assertion whose operand is itself a type assertion:
`x as unknown as T`, `<T><unknown>x`, `x as any as T`, `x as never as T`,
`x as U as T` where `U` is an alias of `unknown`. Parentheses, `satisfies` and
a non-null `!` between the two do not hide the pair:
`(x as unknown satisfies unknown) as T` and `(x as unknown)! as T` are flagged.
The inner hop changes the type the outer assertion is checked against, so the
pair can claim a shape a single `x as T` would be refused. A single `x as T`
is still checked against the type of `x` and is not flagged, and neither is an
inner `as const` (`(['a', 'b'] as const) as readonly string[]`).

A single assertion to `never` is left to
[`no-never-assertion`](#no-never-assertion); a pair with `never` inside
(`x as never as T`) is reported here.

Two assertions that are not directly stacked are not flagged: split across
statements, or with a comma, conditional, logical or assignment expression, a
call or an `await` between them. That is a known limit of a syntactic rule;
review has to catch it.

Enabled at `'error'` severity in production code and off in test files
(see [Type-safety rules](#type-safety-rules)). It is a dedicated rule
rather than a `no-restricted-syntax` selector so that it and the
[`export *` ban](#no-export-star) cannot replace each other's options.

```ts
// flagged
const user = body as unknown as User;

// narrowed instead
const user = UserSchema.parse(body);
```

### no-never-assertion

Flags a single assertion to `never` (`x as never`, `<never>x`). `never` is
assignable to every type, so `const user: User = body as never` escapes the
check as fully as `body as unknown as User`, with one assertion. Only the
`never` keyword is matched, not another type that evaluates to `never` (an
alias, `never | never`, `string & number`); inside a pair (`x as never as T`)
[`no-double-type-assertion`](#no-double-type-assertion) reports the pair
instead. `x as unknown as never` is reported by both rules, so keeping it
takes a disable that names both:
`// eslint-disable-next-line polygon/no-double-type-assertion, polygon/no-never-assertion -- <why>`.
The other half: `x as never as T` is left to the double-assertion rule, so a
config block that turns `no-double-type-assertion` off for a file and leaves
`no-never-assertion` on lets that pair through unreported. Using `never` as a type (`(): never`,
`Promise<never>`) is not an assertion and is not flagged.

`as never` has honest uses: making TypeScript accept a value in a slot whose
type it cannot widen or resolve, such as a library's closed union. It is a
rule of its own so that such a line can be kept with a reason, without
turning off the double-assertion check:

```ts
// eslint-disable-next-line polygon/no-never-assertion -- the plugins slot is a closed union of the library's own plugins
plugins: [customPlugin as never],
```

Enabled at `'error'` severity in production code and off in test files.

### require-reasoned-disable

Lets a type-safety rule be turned off only for one line, and only with a
written reason. Given the rules it guards (in `typescript()`, the
[type-safety rules](#type-safety-rules)), it reports:

- an `// eslint-disable-next-line` or `// eslint-disable-line` comment naming
  one of them without a `-- <reason>` after the rule names, or with a reason
  shorter than ten characters, counted after the `--`. (`typescript()` asks
  ten characters of a `@ts-expect-error` description too, but
  typescript-eslint counts that description from just after the directive,
  the ` -- ` included, so `// @ts-expect-error -- abcdefg` passes.) A
  `--` with nothing after it, a single `-` or an en or em dash in its place,
  or `--` with no space around it is no separator to ESLint, which reads it
  as part of the rule name; the rule reports it as a disable with no reason;
- a `/* eslint-disable */` block comment naming one of them, with or without
  a reason, since it reaches past one line;
- a `/* eslint <rule>: ... */` configuration comment that names one of them,
  whatever severity or options it sets, since the configuration already runs
  them at `'error'` and an inline setting can only loosen them;
- a bare disable that names no rule, in any form.

Comments are parsed with the comment parser ESLint itself has installed
(`ConfigCommentParser` from `@eslint/plugin-kit`, loaded from ESLint's own
dependencies), so a rule name is read by the same code as the ESLint that
runs the rule: a quoted name, or an escape inside a quoted key of a
configuration comment (`"@typescript-eslint\/no-explicit-any"`), names the
rule. A copy of the parser at another version could read a comment
differently, so the package does not install one of its own; if ESLint's
cannot be loaded, loading the package fails with an error saying so. This is
tested with pnpm's `node_modules` layout; npm and yarn layouts have not been
exercised.

A rule listed under `{ never: [...] }` in its options may not be disabled in
any form, with or without a reason. `typescript()` lists
`@typescript-eslint/ban-ts-comment` there. The rule itself may not be
disabled either, whatever its options say: a line disable of it cannot take
effect, since its reports sit before the comment. Disables of other rules are not looked at,
whatever their form.

Setting this rule's options in your own config replaces the whole list
`typescript()` passes, its `{ never }` entry included (the rule's own id is
never-disabled regardless).
The list is not exported, so to guard one more rule, copy it from
[Type-safety rules](#type-safety-rules) and add yours:

```js
{
  rules: {
    'polygon/require-reasoned-disable': [
      'error',
      '@typescript-eslint/no-explicit-any',
      '@typescript-eslint/no-non-null-assertion',
      '@typescript-eslint/no-unsafe-argument',
      '@typescript-eslint/no-unsafe-assignment',
      '@typescript-eslint/no-unsafe-call',
      '@typescript-eslint/no-unsafe-member-access',
      '@typescript-eslint/no-unsafe-return',
      'polygon/no-double-type-assertion',
      'polygon/no-never-assertion',
      'your-plugin/your-rule',
      { never: ['@typescript-eslint/ban-ts-comment'] }
    ]
  }
}
```

```ts
// flagged: no reason
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const raw: any = legacy();

// flagged: a block disable of a type-safety rule
/* eslint-disable @typescript-eslint/no-explicit-any -- generated code */

// allowed
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- legacy() ships no types
const raw: any = legacy();
```

### no-discarded-typed-registry-chain

Flags discarded chain returns from `@polygonlabs/openapi-registry`'s
`TypedRegistry`. The chainable API returns a registry typed with the
just-registered entry added — `r.registerPath({…});` (with the result
dropped) still mutates the underlying registry at runtime, but the
type-level narrow is lost. Downstream
`OperationsOf<typeof buildRegistry>` then under-reports operations,
even though the OpenAPI spec contains them.

The rule is type-aware (uses `parserServices` from the
`projectService: true` setup) so it only fires on real `TypedRegistry`
receivers — same-named methods on unrelated classes are not flagged.
The flagged methods are the narrow-carrying ones: `registerPath`,
`registerSecurityScheme`, and `with`. The forwarded chain methods
(`registerComponent`, `registerWebhook`, `register`,
`registerParameter`) don't carry type-level narrows, so discarding
them is safe and not flagged.

Enabled at `'error'` severity. To opt out for a deliberate fixture
that demonstrates the failure mode (e.g. an internal test pinning
runtime side-effect behaviour), add a scoped
`eslint-disable polygon/no-discarded-typed-registry-chain` directive with a `--`
comment explaining why.

```ts
// chain (idiomatic) — no flag
return r.registerPath(a).registerPath(b);

// capture (acceptable when imperative branching matters) — no flag
let r1 = r.registerPath(a);
if (cond) r1 = r1.registerPath(b);
return r1;

// silent failure — flagged
r.registerPath(a);                     // return discarded
r.registerPath(b);                     // return discarded
return r;                              // type unchanged from input
```

## Markdownlint

Use a `.markdownlint-cli2.mjs` file rather than a static `.jsonc` so the
config stays centrally managed — rule and ignore updates propagate to all
repos on the next `pnpm update`, with no manual copying required.

```js
// .markdownlint-cli2.mjs
import { markdownlint } from '@polygonlabs/apps-team-lint/markdownlint';

export default markdownlint();
```

Delete your `.markdownlint-cli2.jsonc` after adding this file.

When passed, `ignores` replaces the base ignore list entirely. Import
`baseIgnores` to compose with it:

```js
// .markdownlint-cli2.mjs
import { baseIgnores, markdownlint } from '@polygonlabs/apps-team-lint/markdownlint';

// Default — uses base ignore list as-is:
export default markdownlint();

// Add ignores:
export default markdownlint({ ignores: [...baseIgnores, '**/generated/**'] });

// Remove an ignore:
export default markdownlint({ ignores: baseIgnores.filter(i => i !== '**/CHANGELOG.md') });
```

Pass `config` to override specific rules — shallow-merged with the base, so
only the rules you specify are affected:

```js
export default markdownlint({ config: { MD013: { line_length: 120 } } });
```

### What the config enforces

All [built-in markdownlint rules](https://github.com/DavidAnson/markdownlint/blob/main/doc/Rules.md)
are enabled by default. The following rules are explicitly overridden:

| Rule | Setting | Why |
| ---- | ------- | --- |
| MD013 line-length | disabled | Long lines are unavoidable in practice — URLs, table cells, and inline code cannot be wrapped without breaking formatting or readability. |
| MD024 no-duplicate-heading | `siblings_only` | Duplicate headings are only flagged when they are direct siblings in the same section. Same-named headings in different sections (e.g. `### Parameters` in multiple API entries) are intentional and common. |
| MD041 first-line-heading | disabled | Not all markdown files should begin with a heading — preamble, front matter, or files like `MIGRATION.md` that open with prose are legitimate. |
| MD060 table-column-style | disabled | Prettier formats tables by padding columns to equal width, which produces spacing that MD060 misreads as inconsistent style. With Prettier already owning table formatting, MD060 produces false positives. |

`CHANGELOG.md` files are excluded from linting entirely. They are auto-generated
by changesets and committed by the release bot without running hooks. The generated
structure (version headings, changeset body embedded in list items) reliably triggers
MD022 and MD024 violations that `--fix` cannot resolve.

## Commitlint

```js
// commitlint.config.js
import { commitlint } from '@polygonlabs/apps-team-lint/commitlint';

export default commitlint();
```

This extends `@commitlint/config-conventional`, which is provided as a
transitive dependency — no need to install it separately.

## What stays in your repo

This package provides lint *configuration*. Your repo still needs its own:

- **`eslint`** and **`typescript`** as devDependencies (peer deps)
- **`eslint-plugin-jsx-a11y`** as a devDependency, if you use `astro()` with
  accessibility on (optional peer dep)
- **`@commitlint/cli`** (the CLI runner — the config is provided by this package)
- **`markdownlint-cli2`** (the CLI runner)
- **`prettier`** and **`.prettierrc.json`** (Prettier config is not distributed here)
- **`.husky/`** hooks
- **`.nvmrc`**
