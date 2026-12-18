// The plugin runs inside `@hey-api/openapi-ts`, whose symbol and planner
// internals changed between releases the peer range allows:
//
//   - 0.98.2 throws "Illegal mutation of stub symbol" on any node that holds a
//     reference to a symbol another plugin registers later;
//   - 0.99.0 renamed the `tool` symbol-meta key to `artifact`, so a lookup
//     filtered on `tool` never resolves ("Symbol finalName has not been
//     resolved yet").
//
// The suite's own codegen runs on the version in `devDependencies`, which
// predates both, so each release that broke generation is installed under an
// alias and driven through the same factory consumers use.

import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import * as host0981 from 'heyapi-host-0-98-1';
import * as host0982 from 'heyapi-host-0-98-2';
import * as host0990 from 'heyapi-host-0-99-0';
import { afterAll, describe, expect, it } from 'vitest';

import { defineRegistryClientConfig, registryPlugin } from '../src/index.ts';
import { OpenApiGeneratorV3, fixtureRegistry, generateFixtureSpec } from './fixtures/registry.ts';

// Each release ships its own DSL and codegen-core types, so no single static
// type describes them all.
const hosts: ReadonlyArray<{ version: string; host: any }> = [
  { version: '0.98.1', host: host0981 },
  { version: '0.98.2', host: host0982 },
  { version: '0.99.0', host: host0990 }
];

const outputDirs: string[] = [];

afterAll(() => {
  for (const dir of outputDirs) rmSync(dir, { recursive: true, force: true });
});

describe('generation under newer @hey-api/openapi-ts releases', () => {
  for (const { version, host } of hosts) {
    it(`emits SDK wrappers that import the host's SDK and Data symbols on ${version}`, async () => {
      const output = mkdtempSync(join(tmpdir(), 'zod-to-openapi-heyapi-'));
      outputDirs.push(output);

      const config = await defineRegistryClientConfig({
        registry: fixtureRegistry,
        schemasFrom: '#test-fixtures/schemas',
        // See test/setup.ts for why the parsed spec needs a cast.
        input: generateFixtureSpec() as any,
        output: { path: output, module: { extension: '.ts' } },
        tanstackReactQuery: true
      });
      // `defineRegistryClientConfig` builds the plugin from the `$` of the
      // hey-api the package resolves; the host under test needs its own.
      const [, ...hostPlugins] = config.plugins ?? [];
      const plugin = await registryPlugin({
        registry: fixtureRegistry,
        schemasFrom: '#test-fixtures/schemas',
        outputDir: output,
        generatorClass: OpenApiGeneratorV3,
        $: host.$,
        tanstackReactQuery: true
      });

      await host.createClient({
        ...config,
        plugins: [plugin, ...hostPlugins],
        logs: { level: 'silent' }
      });

      const wrappers = readFileSync(join(output, 'registry-validator.gen.ts'), 'utf8');
      expect(wrappers).to.include('GetScalarStringData');
      expect(wrappers).to.match(/getScalarString as getScalarString2/);
      expect(wrappers).to.match(/await getScalarString2\(/);
    });
  }
});
