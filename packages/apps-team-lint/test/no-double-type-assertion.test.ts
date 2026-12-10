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
    // An inner `as const` only narrows a literal; widening that is one assertion.
    { code: "const y = (['a', 'b'] as const) as readonly string[];" },
    { code: "const y = <readonly string[]>(<const>['a', 'b']);" },
    // `satisfies` alone, and `!` on a single assertion.
    { code: 'declare const x: string | undefined; const y = x! satisfies string;' },
    { code: 'declare const x: string | undefined; const y = (x as string)!;' },
    // `never` as a type, not as the target of an assertion.
    { code: 'function fail(): never { throw new Error("x"); }' },
    { code: 'declare const p: Promise<never>; const y = p;' }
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
      // A chain reports at every assertion whose operand is an assertion.
      code: 'declare const x: string; const y = x as unknown as number as unknown as boolean;',
      errors: [
        { messageId: 'doubleAssertion' },
        { messageId: 'doubleAssertion' },
        { messageId: 'doubleAssertion' }
      ]
    },
    {
      // The inner assertion keeps a real type: still a pair.
      code: 'declare const x: "a"; const y = (x as string) as "a" | "b";',
      errors: [{ messageId: 'doubleAssertion' }]
    },
    {
      // Through an alias of `unknown`.
      code: 'type U = unknown; declare const s: string; const y = s as U as { id: number };',
      errors: [{ messageId: 'doubleAssertion' }]
    },
    {
      code: 'declare const s: string; const y = s as never as { id: number };',
      errors: [{ messageId: 'doubleAssertion' }]
    },
    {
      code: 'declare const s: string; const y = s as {} as { id: number };',
      errors: [{ messageId: 'doubleAssertion' }]
    },
    {
      code: 'declare const s: string; const y = (s as Object) as { id: number };',
      errors: [{ messageId: 'doubleAssertion' }]
    },
    {
      // `satisfies` between the two assertions.
      code: 'declare const s: string; const y = (s as unknown satisfies unknown) as { id: number };',
      errors: [{ messageId: 'doubleAssertion' }]
    },
    {
      // A non-null `!` between the two assertions.
      code: 'declare const s: string; const y = (s as unknown)! as { id: number };',
      errors: [{ messageId: 'doubleAssertion' }]
    },
    {
      // Both wrappers, nested.
      code: 'declare const s: string; const y = ((s as unknown)! satisfies unknown) as { id: number };',
      errors: [{ messageId: 'doubleAssertion' }]
    },
    {
      // Angle-bracket form without parentheses.
      code: 'declare const s: string; const y = <{ id: number }><unknown>s;',
      errors: [{ messageId: 'doubleAssertion' }]
    },
    {
      code: 'declare const s: string; const y = <{ id: number }>(s as never);',
      errors: [{ messageId: 'doubleAssertion' }]
    },
    {
      code: 'declare const s: string; const y = s as any as unknown as { id: number };',
      errors: [{ messageId: 'doubleAssertion' }, { messageId: 'doubleAssertion' }]
    },
    {
      // A `!` outside the pair does not hide it.
      code: 'declare const s: string; const y = (s as unknown as { id: number })!;',
      errors: [{ messageId: 'doubleAssertion' }]
    },
    // A single assertion to `never` fits every type, so it is reported alone.
    {
      code: 'interface User { id: string } declare const s: string; const u: User = s as never;',
      errors: [{ messageId: 'neverAssertion' }]
    },
    {
      code: 'interface User { id: string } declare const s: string; const u: User = <never>s;',
      errors: [{ messageId: 'neverAssertion' }]
    },
    {
      code: 'interface User { id: string } declare const s: string; function f(): User { return s as never; }',
      errors: [{ messageId: 'neverAssertion' }]
    },
    {
      code: 'declare function take(n: number): void; declare const s: string; take(s as never);',
      errors: [{ messageId: 'neverAssertion' }]
    },
    {
      // `!` and `satisfies` around it do not hide it.
      code: 'declare const s: string; const y: number = (s as never)!;',
      errors: [{ messageId: 'neverAssertion' }]
    },
    {
      code: 'declare const s: string; const y: number = (s as never) satisfies never;',
      errors: [{ messageId: 'neverAssertion' }]
    },
    {
      // Inside a pair, only the pair is reported.
      code: 'declare const s: string; const y = (s as never)! as { id: number };',
      errors: [{ messageId: 'doubleAssertion' }]
    }
  ]
});
