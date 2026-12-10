/**
 * Rule: `no-double-type-assertion`.
 *
 * Flags a type assertion whose operand is itself an assertion to `unknown`
 * or `any` — `x as unknown as T`, `<T>(<unknown>x)`, `x as any as T`. The
 * inner hop erases the source type so the outer assertion can claim any
 * shape at all; TypeScript no longer checks that the two types even overlap.
 * A single `x as T` is still compared against `x`'s type, so it is left to
 * review rather than banned.
 *
 * `no-restricted-syntax` could express the same selector, but ESLint
 * replaces (never merges) a rule's options across config objects, and
 * `recommended()` already uses `no-restricted-syntax` for the `export *`
 * ban. A dedicated rule keeps the two independent, so a consumer config
 * that sets either one cannot silently drop the other.
 */

import type { TSESTree } from '@typescript-eslint/utils';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';

// Same documentation target as the other `polygon/*` rule: the public npm
// page, whose README carries a section per rule.
const createRule = ESLintUtils.RuleCreator(
  (name) => `https://www.npmjs.com/package/@polygonlabs/apps-team-lint#${name}`
);

type Assertion = TSESTree.TSAsExpression | TSESTree.TSTypeAssertion;

function isAssertion(node: TSESTree.Node): node is Assertion {
  return (
    node.type === AST_NODE_TYPES.TSAsExpression || node.type === AST_NODE_TYPES.TSTypeAssertion
  );
}

function erasedKeyword(node: Assertion): 'unknown' | 'any' | undefined {
  switch (node.typeAnnotation.type) {
    case AST_NODE_TYPES.TSUnknownKeyword:
      return 'unknown';
    case AST_NODE_TYPES.TSAnyKeyword:
      return 'any';
    default:
      return undefined;
  }
}

export const noDoubleTypeAssertion = createRule({
  name: 'no-double-type-assertion',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow asserting through `unknown` or `any` (`x as unknown as T`), which removes every check on the assertion.'
    },
    messages: {
      doubleAssertion:
        'Asserting through `{{keyword}}` removes every type check on this assertion. Narrow the value instead: validate it (e.g. a Zod schema), guard it (`instanceof`, a type predicate), or fix the upstream type. If a third-party type forces it, isolate one single assertion in a typed helper at the boundary.'
    },
    schema: []
  },
  defaultOptions: [],
  create(context) {
    function check(node: Assertion) {
      const inner = node.expression;
      if (!isAssertion(inner)) return;
      const keyword = erasedKeyword(inner);
      if (keyword === undefined) return;
      context.report({ node, messageId: 'doubleAssertion', data: { keyword } });
    }

    return {
      TSAsExpression: check,
      TSTypeAssertion: check
    };
  }
});
