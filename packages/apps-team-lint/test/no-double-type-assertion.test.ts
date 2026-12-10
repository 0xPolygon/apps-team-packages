/**
 * RuleTester-based unit tests for `polygon/no-double-type-assertion`. The
 * rule is syntactic (no type information), so the tester's default
 * typescript-eslint parser is enough.
 */

import { RuleTester } from '@typescript-eslint/rule-tester';
import { afterAll, describe, it } from 'vitest';

import { noDoubleTypeAssertion } from '../src/rules/no-double-type-assertion.ts';

RuleTester.afterAll = afterAll;
RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const ruleTester = new RuleTester();

ruleTester.run('no-double-type-assertion', noDoubleTypeAssertion, {
  valid: [
    // A single assertion is still checked against the source type.
    { code: 'declare const x: string | number; const y = x as string;' },
    { code: 'declare const x: string | number; const y = <string>x;' },
    // Asserting to `unknown` alone widens; nothing is claimed.
    { code: 'declare const x: string; const y = x as unknown;' },
    // `satisfies` is not an assertion.
    { code: 'const y = { a: 1 } satisfies { a: number };' },
    { code: 'declare const x: unknown; const y = (x satisfies unknown) as string;' },
    // `as const` on its own.
    { code: "const y = ['a', 'b'] as const;" },
    // Two assertions where the inner one keeps a real type.
    { code: 'declare const x: "a"; const y = (x as string) as "a" | "b";' }
  ],
  invalid: [
    {
      code: 'declare const x: string; const y = x as unknown as number;',
      errors: [{ messageId: 'doubleAssertion', data: { keyword: 'unknown' } }]
    },
    {
      code: 'declare const x: string; const y = (x as unknown) as number;',
      errors: [{ messageId: 'doubleAssertion', data: { keyword: 'unknown' } }]
    },
    {
      code: 'declare const x: string; const y = <number>(<unknown>x);',
      errors: [{ messageId: 'doubleAssertion', data: { keyword: 'unknown' } }]
    },
    {
      code: 'declare const x: string; const y = <number>(x as unknown);',
      errors: [{ messageId: 'doubleAssertion', data: { keyword: 'unknown' } }]
    },
    {
      code: 'declare const x: string; const y = x as any as number;',
      errors: [{ messageId: 'doubleAssertion', data: { keyword: 'any' } }]
    },
    {
      code: 'declare const x: string; const y = <number>(<any>x);',
      errors: [{ messageId: 'doubleAssertion', data: { keyword: 'any' } }]
    },
    {
      code: 'declare const x: string; const y = x as any as any;',
      errors: [{ messageId: 'doubleAssertion', data: { keyword: 'any' } }]
    },
    {
      // A chain reports once, at the assertion that follows the erasing hop.
      code: 'declare const x: string; const y = x as unknown as number as unknown as boolean;',
      errors: [
        { messageId: 'doubleAssertion', data: { keyword: 'unknown' } },
        { messageId: 'doubleAssertion', data: { keyword: 'unknown' } }
      ]
    }
  ]
});
