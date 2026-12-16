// Placeholder test-file path for the config-level type-safety tests: a
// `*.spec.ts` name falls inside `typescript()`'s test-file allowance, while
// vitest (which only collects `*.test.ts`) never runs it. The tests lint
// their own snippets against this path through `ESLint#lintText`.
export {};
