import { defineConfig } from 'eslint/config';

import { recommended, typescript } from '@polygonlabs/apps-team-lint';

export default defineConfig([
  ...recommended({ globals: 'node' }),
  ...typescript({ tsconfigRootDir: import.meta.dirname }),
  {
    // The plugin builds its output through @hey-api/openapi-ts's DSL, whose
    // plugin interface is untyped (`any` throughout), so every call into it
    // trips these rules. Turned off for this one file until a typed wrapper
    // over that interface removes the need:
    // https://github.com/0xPolygon/apps-team-packages/issues/106
    files: ['src/index.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-call': 'off',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-return': 'off',
      'polygon/no-double-type-assertion': 'off'
    }
  },
  { ignores: ['dist/**', 'test/__generated__/**'] },
  { ignores: ['out-tsc/**'] }
]);
