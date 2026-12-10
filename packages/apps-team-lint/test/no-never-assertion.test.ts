/**
 * RuleTester-based unit tests for `polygon/no-never-assertion`. The rule is
 * syntactic (no type information), so the tester's default typescript-eslint
 * parser is enough.
 */

import { RuleTester } from '@typescript-eslint/rule-tester';
import { afterAll, describe, it } from 'vitest';

import { noNeverAssertion } from '../src/rules/no-never-assertion.ts';

RuleTester.afterAll = afterAll;
RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

const ruleTester = new RuleTester();

ruleTester.run('no-never-assertion', noNeverAssertion, {
  valid: [
    // `never` as a type, not as the target of an assertion.
    { code: 'function fail(): never { throw new Error("x"); }' },
    { code: 'declare const p: Promise<never>; const y = p;' },
    // An assertion to any other type.
    { code: 'declare const x: string | number; const y = x as string;' },
    // Inside a pair, `no-double-type-assertion` reports the pair.
    { code: 'declare const s: string; const y = s as never as { id: number };' },
    { code: 'declare const s: string; const y = (s as never)! as { id: number };' },
    { code: 'declare const s: string; const y = <{ id: number }>(s as never);' },
    // An alias of `never` is not matched: the rule is syntactic.
    { code: 'type N = never; declare const s: string; const y: number = s as N;' }
  ],
  invalid: [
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
    }
  ]
});
