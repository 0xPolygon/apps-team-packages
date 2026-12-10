---
'@polygonlabs/apps-team-lint': major
---

Enforce the type-safety rules of the team standard in `typescript()`

`typescript()` now reports these as errors in production code: explicit `any`, non-null assertions (`value!`), unsafe use of `any` values (the five `@typescript-eslint/no-unsafe-*` rules), `@ts-expect-error` comments, and the new `polygon/no-double-type-assertion` rule, which flags asserting through `unknown` or `any` (`x as unknown as T`).

Test files (`**/*.{test,spec}.{ts,tsx}` and `**/{test,tests,__tests__}/**`) keep an allowance: `any`, unsafe `any` use and double assertions are allowed there, as is a described `@ts-expect-error`. Non-null assertions are still reported in tests.

## Other breaking changes

- `eslint-plugin-jsx-a11y` is now an optional peer dependency instead of a dependency. Install it yourself if you use `astro()` with accessibility on.
- The optional `typescript` peer range is now `>=5.0.0 <6.1.0`, matching what `typescript-eslint` supports.

See MIGRATION.md (2.x → 3.0) for the adoption path, including recording a baseline of existing violations with `eslint --suppress-all`.
