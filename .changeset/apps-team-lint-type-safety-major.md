---
'@polygonlabs/apps-team-lint': major
---

Report type escape hatches as errors in `typescript()`

`typescript()` now reports these as errors in production code: explicit `any`, non-null assertions (`value!`), unsafe use of `any` values (the five `@typescript-eslint/no-unsafe-*` rules), `@ts-expect-error` comments, and the new `polygon/no-double-type-assertion` rule, which flags a type assertion whose operand is itself a type assertion (`x as unknown as T`, `x as never as T`, `(x as unknown)! as T`), except an inner `as const`, and a single assertion to `never` (`x as never`), whose result fits any type. An inline `eslint-disable` comment that turns off any of these rules or the ban itself, or a bare `eslint-disable`, is reported too (`@eslint-community/eslint-comments/no-restricted-disable`; the plugin is a new dependency). The rules apply to `.ts`, `.tsx`, `.mts` and `.cts` files.

Not checked, so still left to review: a single assertion from `unknown` or `any` (`JSON.parse(raw) as User`; typescript-eslint's `no-unsafe-type-assertion` is not enabled); two assertions that are not directly stacked, or an assertion to an alias of `never`; one inline comment that disables the `no-restricted-disable` rule together with another, a `/* eslint-disable */` block comment that names it, or an `/* eslint <rule>: "off" */` configuration comment (set `linterOptions: { noInlineConfig: true }` in your own config to make the ban hold); and `.astro` frontmatter.

Test files (`**/*.{test,spec}.{ts,tsx,mts,cts}` and `**/{test,tests,__tests__}/**`) keep an allowance: `any`, unsafe `any` use and double assertions are allowed there, as are a described `@ts-expect-error` and inline disables of these rules. Non-null assertions are still reported in tests, and so is an inline disable of `no-non-null-assertion` or `ban-ts-comment`. The directory glob relaxes every file under any directory named `test`, `tests` or `__tests__`, at any depth, and the allowance follows name and directory only, so a production file named or placed to match it is relaxed too. Existing `eslint-disable` comments for `no-explicit-any` in test files become "Unused eslint-disable directive" warnings.

## Other breaking changes

- `eslint-plugin-jsx-a11y` is now an optional peer dependency instead of a dependency. Install it yourself if you use `astro()` with accessibility on.
- The optional `typescript` peer range is now `>=5.0.0 <6.1.0`, matching what `typescript-eslint` supports.

See MIGRATION.md (2.x → 3.0) for the adoption path, including recording a baseline of existing violations with `eslint --suppress-all`.
