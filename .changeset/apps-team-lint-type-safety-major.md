---
'@polygonlabs/apps-team-lint': major
---

Report type escape hatches as errors in `typescript()`, and allow one with a written reason

`typescript()` now reports these as errors: explicit `any`, non-null assertions (`value!`), unsafe use of `any` values (the five `@typescript-eslint/no-unsafe-*` rules), `@ts-ignore`, `@ts-nocheck` and a `@ts-expect-error` without a description of at least ten characters, and two new rules: `polygon/no-double-type-assertion`, which flags a type assertion whose operand is itself a type assertion (`x as unknown as T`, `x as never as T`, `(x as unknown)! as T`, but not an inner `as const`), and `polygon/no-never-assertion`, which flags a single assertion to `never` (`x as never`), whose result fits any type. The rules apply to `.ts`, `.tsx`, `.mts` and `.cts` files.

Where the language cannot express a type, an escape is still possible, with its reason written down: `// eslint-disable-next-line <rule> -- <why>` on the one line, or `// @ts-expect-error -- <why>`. The new `polygon/require-reasoned-disable` rule reports a disable of these rules without a reason of at least ten characters, a block or file-wide disable of one of them, a `/* eslint <rule>: ... */` configuration comment that names one of them whatever it sets, any disable of `ban-ts-comment` (a reasoned disable of it is not possible, since it would admit `@ts-ignore` and the file-wide `@ts-nocheck`; use a described `@ts-expect-error`), any disable of `polygon/require-reasoned-disable` itself, and a bare disable that names no rule; disables of other rules are not affected. A whole file that cannot be typed yet is turned off in your ESLint config instead, with a comment saying why. `recommended()` now makes unused disable directives errors rather than warnings, in every file it lints and for every rule; `eslint --fix` deletes them, and generated code that carries such comments should be kept out of lint with `ignores`.

The order of preference is: narrow or validate first; where the language cannot express the type, a single assertion; and only then a disable with a reason that names the constraint. The messages of `polygon/no-double-type-assertion` and `polygon/no-never-assertion` give it in full, and the message for a disable without a reason starts from its first step and says to delete the directive if nothing on that line needs it.

Not checked, so left to review: a single assertion from `unknown` or `any` (`JSON.parse(raw) as User`; typescript-eslint's `no-unsafe-type-assertion` is not enabled); two assertions that are not directly stacked, or an assertion to a type other than the `never` keyword that evaluates to `never` (an alias, `never | never`, `string & number`); a generic cast helper; a type predicate or assertion function that checks nothing; whether a written reason is true; a configuration comment that turns `polygon/require-reasoned-disable` itself off or down to a warning, which nothing in the package can stop (a block disable of it, or a configuration comment that replaces its options, is reported); and `.astro` frontmatter.

Test code (`**/*.{test,spec}.{ts,tsx,mts,cts}`, every file under a `test`, `tests`, `__tests__`, `e2e`, `__fixtures__` or `__mocks__` directory, and vitest setup files named `vitest.setup.*`, `vitest-setup.*`, `vitest.<name>.setup.*` or `vitest.globalSetup.*`) keeps an allowance: `any`, unsafe `any` use, non-null assertions, double assertions and `as never` are allowed there. `@ts-ignore` is still reported in tests, and a disable there needs a reason, as in production code. The directory glob relaxes every file under any directory with one of those names, at any depth, and the allowance follows name and directory only, so a production file named or placed to match it is relaxed too.

`polygon/require-reasoned-disable` parses disable and configuration comments with the comment parser ESLint itself has installed, loaded from ESLint's own dependencies, so it reads every rule name with the same code as the ESLint that runs it, including quoted names and escapes inside a quoted key. This is tested with pnpm installs; npm and yarn layouts have not been exercised.

## Other breaking changes

- `eslint-plugin-jsx-a11y` is now an optional peer dependency instead of a dependency. Install it yourself if you use `astro()` with accessibility on.
- A star re-export of a generated module is exempt from the `export *` ban: one whose specifier has a `generated` or `__generated__` path segment, or names a `*.gen` module (`export * from './generated/index'`, `export * from './client.gen'`). Every other `export *` stays an error.
- The optional `typescript` peer range is now `>=5.0.0 <6.1.0`, matching what `typescript-eslint` supports.

See MIGRATION.md (2.x → 3.0) for the adoption path: a reasoned disable for a line, a config block for a file, and ESLint's bulk suppressions only for a whole repository mid-migration.
