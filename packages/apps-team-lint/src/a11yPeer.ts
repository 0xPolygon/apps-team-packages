import type { Linter } from 'eslint';

/**
 * Fails with the fix when `eslint-plugin-jsx-a11y` is not installed.
 *
 * It is an optional peer dependency, and `eslint-plugin-astro` registers the
 * plugin as `null` when it cannot load it. ESLint then rejects the whole
 * config with `Key "plugins": Key "jsx-a11y": Expected an object`, which names
 * neither the missing package nor the way out.
 */
export function assertA11yPluginInstalled(configs: readonly Linter.Config[]): void {
  for (const config of configs) {
    if (config.plugins === undefined || !('jsx-a11y' in config.plugins)) continue;
    const plugin: unknown = config.plugins['jsx-a11y'];
    if (plugin === null || plugin === undefined) {
      throw new Error(
        '@polygonlabs/apps-team-lint: astro() needs eslint-plugin-jsx-a11y for its accessibility rules, and it is not installed. It is an optional peer dependency: run `pnpm add -D eslint-plugin-jsx-a11y`, or pass `astro({ a11y: false })` to turn the accessibility rules off.'
      );
    }
  }
}
