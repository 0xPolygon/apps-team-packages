/**
 * Config-level test for the default-export exemption of one OpenCode plugin in
 * `recommended()`. OpenCode 2.x loads only a module's default export, so the
 * shared config must accept one at that path and nowhere near it.
 */

import { resolve } from 'node:path';

import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

import { recommended } from '../src/index.ts';

const code = "export default { id: 'daystrom' };\n";

async function ruleIdsFor(path: string) {
  const eslint = new ESLint({ overrideConfigFile: true, overrideConfig: recommended() });
  const results = await eslint.lintText(code, {
    filePath: resolve(import.meta.dirname, 'fixtures', path)
  });
  return results
    .flatMap((result) => result.messages)
    .map((message) => message.ruleId ?? message.message);
}

describe('OpenCode plugin default export', () => {
  for (const path of [
    '.opencode/plugins/daystrom.js',
    'nested/repo/.opencode/plugins/daystrom.js'
  ]) {
    it(`allows a default export in ${path}`, async () => {
      expect(await ruleIdsFor(path)).to.have.lengthOf(0);
    });
  }

  for (const path of ['.opencode/plugins/other.js', '.opencode/daystrom.js', 'daystrom.js']) {
    it(`flags a default export in ${path}`, async () => {
      expect(await ruleIdsFor(path)).to.include('import-x/no-default-export');
    });
  }
});
