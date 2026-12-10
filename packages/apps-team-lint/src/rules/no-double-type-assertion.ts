/**
 * Rule: `no-double-type-assertion`.
 *
 * Flags a type assertion whose operand is itself a type assertion:
 * `x as unknown as T`, `<T><unknown>x`, `x as never as T`, `x as U as T` with
 * `type U = unknown`. The inner hop changes the type the outer assertion is
 * checked against, so a pair of assertions can reach a type a single `x as T`
 * would be refused. Matching every inner assertion, not only one to the
 * `unknown` or `any` keyword, is what closes the hops through an alias, through
 * `never` and through `{}`; the rule is syntactic, so it cannot tell which
 * inner types erase and which do not. A single `x as T` is still compared
 * against `x`'s type, so it is left to review rather than banned.
 *
 * Parentheses, `satisfies` and a non-null `!` between the two assertions do
 * not hide the pair: none of them changes the type the outer assertion sees
 * in a way that restores the check. An inner `as const` is exempt: it only
 * narrows a literal to its readonly literal type, and asserting that type to
 * a wider one is an ordinary single assertion.
 *
 * A single assertion to `never` (`x as never`) is reported by its own rule,
 * `no-never-assertion`; a pair with `never` inside (`x as never as T`) is
 * reported here.
 *
 * Two assertions that are not directly stacked (split across statements, or
 * with a comma, conditional, logical or assignment expression, a call or an
 * `await` between them) are not matched: that is a known limit of a
 * syntactic rule, documented in the README.
 *
 * `no-restricted-syntax` could express a selector for this, but ESLint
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

// Parentheses leave no node in the tree; `satisfies` and `!` do, and neither
// restores the check the inner assertion removed.
function unwrap(node: TSESTree.Expression): TSESTree.Expression {
  let current = node;
  while (
    current.type === AST_NODE_TYPES.TSSatisfiesExpression ||
    current.type === AST_NODE_TYPES.TSNonNullExpression
  ) {
    current = current.expression;
  }
  return current;
}

function isConstAssertion(node: Assertion): boolean {
  const target = node.typeAnnotation;
  return (
    target.type === AST_NODE_TYPES.TSTypeReference &&
    target.typeName.type === AST_NODE_TYPES.Identifier &&
    target.typeName.name === 'const'
  );
}

export const noDoubleTypeAssertion = createRule({
  name: 'no-double-type-assertion',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow a type assertion whose operand is itself a type assertion (`x as unknown as T`), which escapes the check a single assertion gets.'
    },
    messages: {
      doubleAssertion:
        'This type assertion asserts the result of another type assertion, which escapes the check a single assertion gets. First narrow or validate the value: a Zod schema, an `instanceof` guard or a type predicate that checks the value, or a fix to the upstream type. Where the language cannot express the type, use one single assertion to the precise type, or `as never` where nothing else fits; if that is reported too, keep this line with `// eslint-disable-next-line polygon/no-double-type-assertion -- <the constraint>`, naming what TypeScript cannot express.'
    },
    schema: []
  },
  defaultOptions: [],
  create(context) {
    function check(node: Assertion) {
      const inner = unwrap(node.expression);
      if (isAssertion(inner) && !isConstAssertion(inner)) {
        context.report({ node, messageId: 'doubleAssertion' });
      }
    }

    return {
      TSAsExpression: check,
      TSTypeAssertion: check
    };
  }
});
