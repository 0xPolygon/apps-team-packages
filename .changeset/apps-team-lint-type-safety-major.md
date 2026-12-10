---
'@polygonlabs/apps-team-lint': major
---

Report type escape hatches as errors in `typescript()`

`typescript()` now reports these as errors in production code: explicit `any`, non-null assertions (`value!`), unsafe use of `any` values (the five `@typescript-eslint/no-unsafe-*` rules), a `@ts-expect-error` without a description of at least ten characters, and the new `polygon/no-double-type-assertion` rule, which flags a type assertion whose operand is itself a type assertion (`x as unknown as T`, `x as never as T`, `(x as unknown)! as T`), except an inner `as const`, and the new `polygon/no-never-assertion` rule, which flags a single assertion to `never` (`x as never`), whose result fits any type. Where the language cannot express a type, one line may still turn a rule off, with the reason written after it: `// eslint-disable-next-line <rule> -- <why>`. The new `polygon/require-reasoned-disable` rule reports such a disable without a reason, a block, file-wide or configuration comment that turns one of these rules off, and a bare disable that names no rule. Unused disable directives are now errors rather than warnings, for every rule. The rules apply to `.ts`, `.tsx`, `.mts` and `.cts` files.

Not checked, so still left to review: a single assertion from `unknown` or `any` (`JSON.parse(raw) as User`; typescript-eslint's `no-unsafe-type-assertion` is not enabled); two assertions that are not directly stacked, or an assertion to an alias of `never`; whether a written reason is true; a disable of `polygon/require-reasoned-disable` itself; and `.astro` frontmatter.

Test files (`**/*.{test,spec}.{ts,tsx,mts,cts}` and `**/{test,tests,__tests__}/**`) keep an allowance: `any`, unsafe `any` use, double assertions and `as never` are allowed there, Non-null assertions and `@ts-ignore` are still reported in tests, and a disable there needs a reason, as in production code. The directory glob relaxes every file under any directory named `test`, `tests` or `__tests__`, at any depth, and the allowance follows name and directory only, so a production file named or placed to match it is relaxed too. Existing `eslint-disable` comments for `no-explicit-any` in test files become unused-directive errors; `eslint --fix` removes them.

## Other breaking changes

- `eslint-plugin-jsx-a11y` is now an optional peer dependency instead of a dependency. Install it yourself if you use `astro()` with accessibility on.
- The optional `typescript` peer range is now `>=5.0.0 <6.1.0`, matching what `typescript-eslint` supports.

See MIGRATION.md (2.x → 3.0) for the adoption path, including recording a baseline of existing violations with `eslint --suppress-all`.
