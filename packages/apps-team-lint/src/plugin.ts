/**
 * `@polygonlabs/apps-team-lint`'s ESLint plugin object — the value ESLint's
 * flat config registers under the `polygon` namespace. Rules are referenced
 * downstream as `polygon/<rule-name>`.
 *
 * Houses four rules:
 * - `no-discarded-typed-registry-chain`, which catches the partial-discard
 *   case of the @polygonlabs/openapi-registry chainable API that the
 *   type-level `OperationsOf` brand cannot detect;
 * - `no-double-type-assertion`, which flags a type assertion whose operand is
 *   itself a type assertion (`x as unknown as T`) in production code;
 * - `no-never-assertion`, which flags a single assertion to `never`;
 * - `require-reasoned-disable`, which lets the type-safety rules be disabled
 *   only for one line and only with a written reason.
 */

import { noDiscardedChain } from './rules/no-discarded-typed-registry-chain.ts';
import { noDoubleTypeAssertion } from './rules/no-double-type-assertion.ts';
import { noNeverAssertion } from './rules/no-never-assertion.ts';
import { requireReasonedDisable } from './rules/require-reasoned-disable.ts';

export const polygonPlugin = {
  meta: {
    name: '@polygonlabs/apps-team-lint',
    // Kept by hand, in step with package.json: nothing in the release
    // tooling rewrites it.
    version: '3.0.0'
  },
  rules: {
    'no-discarded-typed-registry-chain': noDiscardedChain,
    'no-double-type-assertion': noDoubleTypeAssertion,
    'no-never-assertion': noNeverAssertion,
    'require-reasoned-disable': requireReasonedDisable
  }
};
