import type { ESLint } from 'eslint';

import eslintCommentsConfigs from '@eslint-community/eslint-plugin-eslint-comments/configs';
import { createTypeScriptImportResolver } from 'eslint-import-resolver-typescript';
import { flatConfigs as importXConfigs } from 'eslint-plugin-import-x';
import tseslint from 'typescript-eslint';

import { testFiles, tsFiles } from './constants.ts';
import { polygonPlugin } from './plugin.ts';

// The type-safety rules an inline `eslint-disable` may not turn off in
// production code. The ban lists itself too, so a separate comment that
// disables it above a disable of one of these rules is reported. One comment
// that disables this rule and another at once, or an
// `/* eslint rule: "off" */` configuration comment, still gets past it: ESLint
// applies a disable to the report about the comment itself, and a
// configuration comment turns the rule off before it runs, so no rule can
// close that. `linterOptions.noInlineConfig` does (README, "Not checked").
const typeSafetyRules = [
  '@typescript-eslint/no-explicit-any',
  '@typescript-eslint/no-non-null-assertion',
  '@typescript-eslint/no-unsafe-argument',
  '@typescript-eslint/no-unsafe-assignment',
  '@typescript-eslint/no-unsafe-call',
  '@typescript-eslint/no-unsafe-member-access',
  '@typescript-eslint/no-unsafe-return',
  '@typescript-eslint/ban-ts-comment',
  'polygon/no-double-type-assertion',
  '@eslint-community/eslint-comments/no-restricted-disable'
];

// Registered under the plugin's own namespace and as the plugin's own object,
// so a consumer that also spreads the plugin's `recommended` config registers
// the same object under the same name instead of clashing with it.
const eslintCommentsNamespace = '@eslint-community/eslint-comments';
function eslintCommentsPlugin(): ESLint.Plugin {
  const plugin = eslintCommentsConfigs.recommended.plugins?.[eslintCommentsNamespace];
  if (plugin === undefined) {
    throw new Error(
      `@eslint-community/eslint-plugin-eslint-comments no longer registers '${eslintCommentsNamespace}' in its recommended config`
    );
  }
  return plugin;
}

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
        polygon: polygonPlugin,
        [eslintCommentsNamespace]: eslintCommentsPlugin()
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
        // A bare `eslint-disable` (no rule named) is reported too.
        [`${eslintCommentsNamespace}/no-restricted-disable`]: ['error', ...typeSafetyRules],
        // Catches the partial-discard case in @polygonlabs/openapi-registry's
        // chainable API that the type-level `OperationsOf` brand can't detect.
        // See @polygonlabs/apps-team-lint/src/rules/no-discarded-typed-registry-chain.ts.
        'polygon/no-discarded-typed-registry-chain': 'error'
      }
    },
    {
      // The standard's allowance for test files: `any`, unsafe use of `any`
      // and double assertions are tolerated for mocking ergonomics, so inline
      // disables of them are too, and a described `@ts-expect-error` may pin
      // a deliberately wrong call.
      // `no-non-null-assertion` stays on: the standard applies it to tests
      // too, so an inline disable of it stays banned here, as does one of
      // `ban-ts-comment` (which would let `@ts-ignore` through) and of the
      // ban itself. Each glob is paired with the TypeScript glob so the block never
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
        'polygon/no-double-type-assertion': 'off',
        [`${eslintCommentsNamespace}/no-restricted-disable`]: [
          'error',
          '@typescript-eslint/no-non-null-assertion',
          '@typescript-eslint/ban-ts-comment',
          `${eslintCommentsNamespace}/no-restricted-disable`
        ]
      }
    }
  );
}
