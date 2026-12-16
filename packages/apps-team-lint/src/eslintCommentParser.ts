import type { ConfigCommentParser } from '@eslint/plugin-kit';

import { createRequire } from 'node:module';

/**
 * Loads `ConfigCommentParser` from ESLint's own dependencies, not from this
 * package's, so `require-reasoned-disable` reads a disable comment with the
 * very code the running ESLint reads it with.
 *
 * A copy of the parser installed for this package can be a different version
 * from ESLint's, and two versions can read one comment differently:
 * `@eslint/plugin-kit` before 0.7.3 reads `/* eslint-disable __proto__ *\/` as
 * a disable naming no rule, which turns every rule off, and 0.7.3 reads it as
 * a rule called `__proto__`. With ESLint on the older copy and the rule on the
 * newer one, that comment switched every rule off and the rule saw nothing to
 * report.
 *
 * ESLint is found from this package's own location, which is where the
 * package manager puts the consumer's peer ESLint. The result is checked and
 * the load fails loudly: falling back to another copy would bring the
 * difference back without a word.
 */
export function loadConfigCommentParser(
  requireFromEslint: (id: string) => unknown
): ConfigCommentParser {
  let pluginKit: unknown;
  try {
    pluginKit = requireFromEslint('@eslint/plugin-kit');
  } catch (err) {
    throw new Error(
      `${errorPrefix} could not load @eslint/plugin-kit from ESLint's own dependencies.`,
      { cause: err }
    );
  }
  if (!hasConfigCommentParser(pluginKit)) {
    throw new Error(
      `${errorPrefix} the @eslint/plugin-kit that ESLint depends on has no ConfigCommentParser with ${requiredMethods.join(', ')}.`
    );
  }
  return new pluginKit.ConfigCommentParser();
}

// Requires a module as ESLint itself would, from ESLint's own directory.
function requireFromInstalledEslint(id: string): unknown {
  const fromThisPackage = createRequire(import.meta.url);
  return createRequire(fromThisPackage.resolve('eslint/package.json'))(id);
}

const errorPrefix =
  '@polygonlabs/apps-team-lint: require-reasoned-disable reads disable comments with the parser ESLint itself uses, and';

const requiredMethods = ['parseDirective', 'parseListConfig', 'parseJSONLikeConfig'] as const;

function hasConfigCommentParser(
  pluginKit: unknown
): pluginKit is { ConfigCommentParser: new () => ConfigCommentParser } {
  if (typeof pluginKit !== 'object' || pluginKit === null) return false;
  if (!('ConfigCommentParser' in pluginKit)) return false;
  const parserClass = pluginKit.ConfigCommentParser;
  if (typeof parserClass !== 'function') return false;
  const prototype: unknown = parserClass.prototype;
  if (typeof prototype !== 'object' || prototype === null) return false;
  return requiredMethods.every(
    (method) => method in prototype && typeof Reflect.get(prototype, method) === 'function'
  );
}

/** The parser `require-reasoned-disable` reads comments with: ESLint's own. */
export const eslintCommentParser = loadConfigCommentParser(requireFromInstalledEslint);
