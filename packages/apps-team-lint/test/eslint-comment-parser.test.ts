/**
 * `require-reasoned-disable` must read a comment with the same parser code as
 * the ESLint that runs it: a second copy of `@eslint/plugin-kit` at another
 * version can read one comment differently, and a difference there is a way
 * past the rule. These tests pin that the parser is ESLint's own, and that a
 * parser which cannot be loaded, or is not the one expected, stops the load
 * with a message instead of falling back to another copy.
 */

import { createRequire } from 'node:module';

import { describe, expect, it } from 'vitest';

import { eslintCommentParser, loadConfigCommentParser } from '../src/eslintCommentParser.ts';

describe('the comment parser', () => {
  it('is an instance of the ConfigCommentParser that ESLint itself loads', () => {
    // Resolved from ESLint's own entry point, as ESLint's linter resolves it.
    const eslintEntry = createRequire(import.meta.url).resolve('eslint');
    const eslintsPluginKit: unknown = createRequire(eslintEntry)('@eslint/plugin-kit');
    if (
      typeof eslintsPluginKit !== 'object' ||
      eslintsPluginKit === null ||
      !('ConfigCommentParser' in eslintsPluginKit) ||
      typeof eslintsPluginKit.ConfigCommentParser !== 'function'
    ) {
      throw new Error("ESLint's @eslint/plugin-kit has no ConfigCommentParser");
    }
    expect(eslintCommentParser).instanceOf(eslintsPluginKit.ConfigCommentParser);
  });
});

describe('loadConfigCommentParser', () => {
  const prefix = /^@polygonlabs\/apps-team-lint: require-reasoned-disable reads disable comments/;

  it("throws, naming the cause, when ESLint's dependencies do not provide the parser", () => {
    const missing = new Error("Cannot find module '@eslint/plugin-kit'");
    let thrown: unknown;
    try {
      loadConfigCommentParser(() => {
        throw missing;
      });
    } catch (err) {
      thrown = err;
    }
    expect(thrown).instanceOf(Error);
    expect(thrown).property('message').match(prefix);
    expect(thrown)
      .property('message')
      .match(/could not load @eslint\/plugin-kit/);
    expect(thrown).property('cause', missing);
  });

  for (const [label, pluginKit] of [
    ['has no ConfigCommentParser', {}],
    ['is not an object', undefined],
    ['has a ConfigCommentParser that is not a class', { ConfigCommentParser: {} }],
    [
      'has a ConfigCommentParser without parseJSONLikeConfig',
      {
        ConfigCommentParser: class {
          parseDirective() {}
          parseListConfig() {}
        }
      }
    ]
  ] as const) {
    it(`throws when the @eslint/plugin-kit ESLint depends on ${label}`, () => {
      expect(() => loadConfigCommentParser(() => pluginKit)).to.throw(
        /require-reasoned-disable reads disable comments.*no ConfigCommentParser with parseDirective, parseListConfig, parseJSONLikeConfig/
      );
    });
  }
});
