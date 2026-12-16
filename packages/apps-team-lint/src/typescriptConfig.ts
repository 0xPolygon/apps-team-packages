import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';
import { flatConfigs as importXConfigs } from 'eslint-plugin-import-x';
import tseslint from 'typescript-eslint';

import { testFiles, tsFiles } from './constants.ts';
import { polygonPlugin } from './plugin.ts';

// The type-safety rules. Each may be turned off for one line with a written
// reason (`// eslint-disable-next-line <rule> -- <why>`), never by a block,
// file-wide or bare disable: `polygon/require-reasoned-disable` checks that.
const typeSafetyRules = [
  '@typescript-eslint/no-explicit-any',
  '@typescript-eslint/no-non-null-assertion',
  '@typescript-eslint/no-unsafe-argument',
  '@typescript-eslint/no-unsafe-assignment',
  '@typescript-eslint/no-unsafe-call',
  '@typescript-eslint/no-unsafe-member-access',
  '@typescript-eslint/no-unsafe-return',
  'polygon/no-double-type-assertion',
  'polygon/no-never-assertion'
];

// Rules that may not be disabled in any form. A reasoned disable of
// `ban-ts-comment` would admit `@ts-ignore`, and `@ts-nocheck`, which turns
// the type checker off for the whole file; a TypeScript error the language
// cannot avoid takes a described `@ts-expect-error` instead.
const neverDisabledRules = ['@typescript-eslint/ban-ts-comment'];

export interface TypeScriptOptions {
  tsconfigRootDir?: string;
}

export function typescript(options?: TypeScriptOptions) {
  return tseslint.config(
    {
      files: [tsFiles],
      extends: [
        tseslint.configs.eslintRecommended,
        ...tseslint.configs.recommended,
        importXConfigs.typescript
      ],
      plugins: {
        polygon: polygonPlugin
      },
      languageOptions: {
        parserOptions: {
          projectService: true,
          ...(options?.tsconfigRootDir != null ? { tsconfigRootDir: options.tsconfigRootDir } : {})
        }
      },
      settings: {
        'import-x/resolver-next': [createTypeScriptImportResolver()]
      },
      rules: {
        '@typescript-eslint/consistent-type-imports': ['error'],
        '@typescript-eslint/no-floating-promises': 'error',
        '@typescript-eslint/no-unused-vars': [
          'error',
          { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }
        ],
        // Type-safety rules from the team standard (Code Quality). Untyped
        // data is narrowed by validating it, not by asserting a shape the
        // runtime never checked; where the language cannot express a type,
        // one line is disabled with the reason.
        '@typescript-eslint/no-explicit-any': 'error',
        '@typescript-eslint/no-non-null-assertion': 'error',
        '@typescript-eslint/no-unsafe-argument': 'error',
        '@typescript-eslint/no-unsafe-assignment': 'error',
        '@typescript-eslint/no-unsafe-call': 'error',
        '@typescript-eslint/no-unsafe-member-access': 'error',
        '@typescript-eslint/no-unsafe-return': 'error',
        // `@ts-ignore` and `@ts-nocheck` stay banned; `@ts-expect-error` is
        // allowed with a description, and fails the build once the error it
        // expects is gone.
        '@typescript-eslint/ban-ts-comment': [
          'error',
          { 'ts-expect-error': 'allow-with-description', minimumDescriptionLength: 10 }
        ],
        'polygon/no-double-type-assertion': 'error',
        'polygon/no-never-assertion': 'error',
        // The rule never allows a disable of itself, so `/* eslint-disable
        // polygon/require-reasoned-disable */` cannot open the way for a
        // block disable of the others (its report sits before the comment,
        // where the comment does not reach), and neither can a configuration
        // comment that replaces its options. A configuration comment that turns
        // it off or down to a warning cannot be caught from here: a rule that
        // is off does not run, and a warning does not fail lint.
        'polygon/require-reasoned-disable': [
          'error',
          ...typeSafetyRules,
          { never: neverDisabledRules }
        ],
        // Catches the partial-discard case in @polygonlabs/openapi-registry's
        // chainable API that the type-level `OperationsOf` brand can't detect.
        // See @polygonlabs/apps-team-lint/src/rules/no-discarded-typed-registry-chain.ts.
        'polygon/no-discarded-typed-registry-chain': 'error'
      }
    },
    {
      // The standard's allowance for test files: `any`, unsafe use of `any`
      // and double assertions are tolerated for mocking ergonomics, and so is
      // `as never`, which reaches as far as a double assertion: reporting it
      // here would only push a mock to `as unknown as T`.
      // `no-non-null-assertion` is off too: a wrong `!` in a test throws and
      // fails the test, which is what a test wants, while a guard per use adds
      // ceremony to every case. Each glob is paired with the TypeScript glob so the block never
      // reaches a file the TypeScript plugin is not registered for.
      name: '@polygonlabs/apps-team-lint/typescript-test-allowance',
      files: testFiles.map((glob) => [tsFiles, glob]),
      rules: {
        '@typescript-eslint/no-explicit-any': 'off',
        '@typescript-eslint/no-non-null-assertion': 'off',
        '@typescript-eslint/no-unsafe-argument': 'off',
        '@typescript-eslint/no-unsafe-assignment': 'off',
        '@typescript-eslint/no-unsafe-call': 'off',
        '@typescript-eslint/no-unsafe-member-access': 'off',
        '@typescript-eslint/no-unsafe-return': 'off',
        'polygon/no-double-type-assertion': 'off',
        'polygon/no-never-assertion': 'off'
      }
    }
  );
}
