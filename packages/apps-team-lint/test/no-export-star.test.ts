/**
 * Config-level test for the `export *` ban in `recommended()`. Lints through
 * the real `ESLint` class so the composed config is what is exercised.
 */

import type { Linter } from 'eslint';

import { resolve } from 'node:path';

import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

import { recommended, typescript } from '../src/index.ts';

const filePath = resolve(import.meta.dirname, 'fixtures/placeholder.ts');

async function ruleIdsFor(code: string) {
  const overrideConfig = [
    ...recommended(),
    ...typescript({ tsconfigRootDir: resolve(import.meta.dirname, 'fixtures') })
  ] as Linter.Config[];
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig });
  const results = await eslint.lintText(code, { filePath });
  return results
    .flatMap((result) => result.messages)
    .map((message) => message.ruleId ?? message.message);
}

describe('export-star ban', () => {
  it('flags `export * from`', async () => {
    expect(await ruleIdsFor("export * from './x.ts';\n")).to.include('no-restricted-syntax');
  });

  it('flags `export * as ns from`', async () => {
    expect(await ruleIdsFor("export * as ns from './x.ts';\n")).to.include('no-restricted-syntax');
  });

  // The boundary: a path segment named exactly `generated` or
  // `__generated__`, or a module named `*.gen` (optionally with a JS/TS
  // extension). A name that only contains "generated" is not generated code.
  for (const specifier of [
    './generated/index',
    './generated',
    './__generated__/types',
    './client.gen',
    './sdk.gen.ts',
    './sdk.gen.mts'
  ]) {
    it(`allows \`export *\` from a generated module: ${specifier}`, async () => {
      expect(await ruleIdsFor(`export * from '${specifier}';\n`)).to.not.include(
        'no-restricted-syntax'
      );
    });
  }

  for (const specifier of [
    './util',
    '../generated-utils',
    './generated.ts',
    './regenerated/index',
    './client.gene',
    './client.gen.json',
    './oxygen'
  ]) {
    it(`flags \`export *\` from a module that is not generated: ${specifier}`, async () => {
      expect(await ruleIdsFor(`export * from '${specifier}';\n`)).to.include(
        'no-restricted-syntax'
      );
    });
  }

  it('allows explicit re-exports', async () => {
    const ids = await ruleIdsFor("export { a } from './x.ts';\nexport type { B } from './x.ts';\n");
    expect(ids).to.not.include('no-restricted-syntax');
  });
});
