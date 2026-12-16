/**
 * Rule: `no-never-assertion`.
 *
 * Flags a single type assertion to `never`: `x as never`, `<never>x`.
 * `never` is assignable to every type, so the result fits wherever it is
 * used: one assertion with the same reach as `x as unknown as T`. It has
 * honest uses, where the language cannot express a type TypeScript should
 * resolve (a value passed into a slot typed as a closed union it cannot
 * widen, a generic it cannot narrow), so it is a rule of its own, apart from
 * `no-double-type-assertion`: a consumer can disable this one on a line, with
 * the reason, without touching the other.
 *
 * Only the `never` keyword is matched; an alias of it (`type N = never`) is
 * not, since the rule is syntactic. When the `as never` is itself the operand
 * of another assertion (through `satisfies` or `!`), `no-double-type-assertion`
 * reports the pair and this rule does not report it again. Using `never` as a
 * type (`(): never`, `Promise<never>`) is not an assertion and is untouched.
 */

import type { TSESTree } from '@typescript-eslint/utils';

import { AST_NODE_TYPES, ESLintUtils } from '@typescript-eslint/utils';

const createRule = ESLintUtils.RuleCreator(
  (name) => `https://www.npmjs.com/package/@polygonlabs/apps-team-lint#${name}`
);

type Assertion = TSESTree.TSAsExpression | TSESTree.TSTypeAssertion;

function isAssertion(node: TSESTree.Node): node is Assertion {
  return (
    node.type === AST_NODE_TYPES.TSAsExpression || node.type === AST_NODE_TYPES.TSTypeAssertion
  );
}

// True when `node`, looking out through `satisfies` and `!`, is the operand of
// another assertion, which `no-double-type-assertion` reports as the pair.
function isOperandOfAssertion(node: Assertion): boolean {
  let parent = node.parent;
  while (
    parent.type === AST_NODE_TYPES.TSSatisfiesExpression ||
    parent.type === AST_NODE_TYPES.TSNonNullExpression
  ) {
    parent = parent.parent;
  }
  return isAssertion(parent);
}

export const noNeverAssertion = createRule({
  name: 'no-never-assertion',
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow a type assertion to `never`, whose result is assignable to every type.'
    },
    messages: {
      neverAssertion:
        'This asserts a value to `never`, which is assignable to every type, so it escapes type checking as fully as `as unknown as T`. First narrow or validate the value: a Zod schema, an `instanceof` guard or a type predicate that checks the value, or a fix to the upstream type. Where the language cannot express the type, prefer a single assertion to the precise type; if only `as never` works, keep this line with `// eslint-disable-next-line polygon/no-never-assertion -- <the constraint>`, naming what TypeScript cannot express.'
    },
    schema: []
  },
  defaultOptions: [],
  create(context) {
    function check(node: Assertion) {
      if (node.typeAnnotation.type !== AST_NODE_TYPES.TSNeverKeyword) return;
      if (isOperandOfAssertion(node)) return;
      context.report({ node, messageId: 'neverAssertion' });
    }

    return {
      TSAsExpression: check,
      TSTypeAssertion: check
    };
  }
});
