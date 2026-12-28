import type { Linter } from 'eslint';

import prettierConfig from 'eslint-config-prettier';
import { flatConfigs as importXConfigs } from 'eslint-plugin-import-x';
import perfectionist from 'eslint-plugin-perfectionist';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';

import { allCodeFiles, internalPattern, sortImportsOptions } from './constants.ts';

export interface RecommendedOptions {
  globals?: 'node' | 'browser' | Record<string, boolean>;
}

export function recommended(options?: RecommendedOptions) {
  const globalsConfig: Linter.Config[] = [];

  if (options?.globals) {
    const resolvedGlobals =
      typeof options.globals === 'string' ? globals[options.globals] : options.globals;

    globalsConfig.push({
      name: '@polygonlabs/apps-team-lint/globals',
      files: [allCodeFiles],
      languageOptions: {
        globals: { ...resolvedGlobals }
      }
    });
  }

  return defineConfig([
    globalIgnores(['**/dist']),
    {
      // A disable that no longer suppresses anything carries a reason that is
      // no longer true; it fails lint so it is deleted (`eslint --fix` does).
      name: '@polygonlabs/apps-team-lint/unused-disable-directives',
      linterOptions: {
        reportUnusedDisableDirectives: 'error'
      }
    },
    {
      name: '@polygonlabs/apps-team-lint/import-sorting',
      files: [allCodeFiles],
      plugins: {
        perfectionist
      },
      rules: {
        'perfectionist/sort-imports': ['error', sortImportsOptions]
      }
    },
    {
      name: '@polygonlabs/apps-team-lint/import-x-recommended',
      files: [allCodeFiles],
      ...importXConfigs.recommended
    },
    {
      name: '@polygonlabs/apps-team-lint/core-rules',
      files: [allCodeFiles],
      settings: {
        'import/internal-regex': internalPattern
      },
      rules: {
        'import-x/consistent-type-specifier-style': ['error', 'prefer-top-level'],
        'import-x/no-duplicates': ['error'],
        'import-x/no-default-export': 'error',
        'import-x/no-extraneous-dependencies': ['off'],
        'import-x/no-relative-packages': ['error'],
        'import-x/no-unresolved': ['off'],
        'import-x/prefer-default-export': ['off'],
        'no-await-in-loop': 'off',
        'no-param-reassign': 'error',
        // ESLint replaces (never merges) a rule's options across config
        // objects, so any sibling config that sets no-restricted-syntax
        // must repeat this selector.
        'no-restricted-syntax': [
          'error',
          {
            // A star re-export of a generated module is exempt: its names
            // change whenever the generator runs, so a hand-kept list would
            // go stale. A specifier is generated when a path segment is
            // `generated` or `__generated__` (`./generated/index`,
            // `./generated`), or the module is named `*.gen` with or without
            // a JS/TS extension (`./client.gen`, `./sdk.gen.ts`). `/` is
            // written `\x2F` because esquery ends a regex at a bare `/`.
            selector:
              'ExportAllDeclaration:not([source.value=/(^|\\x2F)(generated|__generated__)(\\x2F|$)|\\.gen(\\.[cm]?[jt]sx?)?$/])',
            message:
              'Use explicit `export { … }` / `export type { … }` re-exports; `export *` hides which names are types (team standard: explicit barrels).'
          }
        ],
        'no-underscore-dangle': ['off'],
        'no-useless-escape': 'off'
      }
    },
    {
      name: '@polygonlabs/apps-team-lint/config-file-exemptions',
      files: [
        '**/*.config.{js,ts,mjs}',
        '**/*.config.*.{js,ts,mjs}',
        '**/.lintstagedrc.{js,ts,mjs}',
        '**/.markdownlint-cli2.{js,cjs,mjs}',
        '**/worker.{js,ts,mjs}',
        // OpenCode 2.x loads only a plugin module's default export.
        '**/.opencode/plugins/daystrom.js'
      ],
      rules: {
        'import-x/no-default-export': 'off'
      }
    },
    {
      name: '@polygonlabs/apps-team-lint/prettier',
      ...prettierConfig
    },
    ...globalsConfig
  ]);
}
