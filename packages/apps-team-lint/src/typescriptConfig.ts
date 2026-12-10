import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';
import { flatConfigs as importXConfigs } from 'eslint-plugin-import-x';
import tseslint from 'typescript-eslint';

import { testFiles, tsFiles } from './constants.ts';
import { polygonPlugin } from './plugin.ts';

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
        // Type-safety rules from the team standard (Code Quality): no type
        // escape hatches in production code. Untyped data is narrowed by
        // validating it, not by asserting a shape the runtime never checked.
        '@typescript-eslint/no-explicit-any': 'error',
        '@typescript-eslint/no-non-null-assertion': 'error',
        '@typescript-eslint/no-unsafe-argument': 'error',
        '@typescript-eslint/no-unsafe-assignment': 'error',
        '@typescript-eslint/no-unsafe-call': 'error',
        '@typescript-eslint/no-unsafe-member-access': 'error',
        '@typescript-eslint/no-unsafe-return': 'error',
        '@typescript-eslint/ban-ts-comment': ['error', { 'ts-expect-error': true }],
        'polygon/no-double-type-assertion': 'error',
        // Catches the partial-discard case in @polygonlabs/openapi-registry's
        // chainable API that the type-level `OperationsOf` brand can't detect.
        // See @polygonlabs/apps-team-lint/src/rules/no-discarded-typed-registry-chain.ts.
        'polygon/no-discarded-typed-registry-chain': 'error'
      }
    },
    {
      // The standard's allowance for test files: `any`, unsafe use of `any`
      // and double assertions are tolerated for mocking ergonomics, and a
      // described `@ts-expect-error` may pin a deliberately wrong call.
      // `no-non-null-assertion` stays on: the standard applies it to tests
      // too. Each glob is paired with the TypeScript glob so the block never
      // reaches a file the TypeScript plugin is not registered for.
      name: '@polygonlabs/apps-team-lint/typescript-test-allowance',
      files: testFiles.map((glob) => [tsFiles, glob]),
      rules: {
        '@typescript-eslint/no-explicit-any': 'off',
        '@typescript-eslint/no-unsafe-argument': 'off',
        '@typescript-eslint/no-unsafe-assignment': 'off',
        '@typescript-eslint/no-unsafe-call': 'off',
        '@typescript-eslint/no-unsafe-member-access': 'off',
        '@typescript-eslint/no-unsafe-return': 'off',
        '@typescript-eslint/ban-ts-comment': [
          'error',
          { 'ts-expect-error': 'allow-with-description' }
        ],
        'polygon/no-double-type-assertion': 'off'
      }
    }
  );
}
