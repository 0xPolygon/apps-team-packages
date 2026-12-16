/**
 * `eslint-plugin-jsx-a11y` is an optional peer dependency. When it is absent,
 * `eslint-plugin-astro` registers the plugin as `null`; these tests pin that
 * `astro()` turns that into an error naming the package and the two ways out,
 * and that it does not fire when the plugin is present or was never asked for.
 */

import type { ESLint, Linter } from 'eslint';

import eslintPluginAstro from 'eslint-plugin-astro';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { assertA11yPluginInstalled } from '../src/a11yPeer.ts';

const namedError = /eslint-plugin-jsx-a11y.*pnpm add -D eslint-plugin-jsx-a11y.*a11y: false/;

// The shape eslint-plugin-astro produces without the peer: the key is there,
// the plugin is not. `null` is outside the declared plugin type, which is the
// point of the test.
function missingPluginConfig(): Linter.Config {
  const plugins: Record<string, ESLint.Plugin> = {};
  Reflect.set(plugins, 'jsx-a11y', null);
  return { plugins };
}

describe('assertA11yPluginInstalled', () => {
  it('names the package and both ways out when the plugin was registered as null', () => {
    expect(() => {
      assertA11yPluginInstalled([{ rules: {} }, missingPluginConfig()]);
    }).to.throw(namedError);
  });

  it('passes when the plugin is registered', () => {
    expect(() => {
      assertA11yPluginInstalled([{ plugins: { 'jsx-a11y': { rules: {} } } }]);
    }).to.not.throw();
  });

  it('passes when no config registers the plugin', () => {
    expect(() => {
      assertA11yPluginInstalled([{ rules: {} }, { plugins: {} }]);
    }).to.not.throw();
  });
});

// This repository installs the peer as a devDependency, so the missing-peer
// shape is produced by replacing eslint-plugin-astro's a11y config with the one
// it builds when the peer cannot be loaded. That pins the call in `astro()`
// itself, not only the helper.
describe('astro() without eslint-plugin-jsx-a11y', () => {
  afterEach(() => {
    vi.doUnmock('eslint-plugin-astro');
    vi.resetModules();
  });

  it('throws the named error, and builds its config when a11y is off', async () => {
    vi.resetModules();
    vi.doMock('eslint-plugin-astro', () => ({
      default: {
        ...eslintPluginAstro,
        configs: {
          ...eslintPluginAstro.configs,
          'jsx-a11y-recommended': [missingPluginConfig()]
        }
      }
    }));
    const { astro } = await import('../src/astro.ts');

    expect(() => astro()).to.throw(namedError);
    expect(() => astro({ a11y: false })).to.not.throw();
  });
});
