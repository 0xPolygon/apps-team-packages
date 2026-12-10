/**
 * RuleTester-based unit tests for `polygon/require-reasoned-disable`. Every
 * directive kind is tried with and without a reason, naming a guarded
 * type-safety rule and naming another rule, which must stay untouched.
 */

import { RuleTester } from '@typescript-eslint/rule-tester';
import { afterAll, describe, it } from 'vitest';

import { requireReasonedDisable } from '../src/rules/require-reasoned-disable.ts';

RuleTester.afterAll = afterAll;
RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.itOnly = it.only;

// The test code has nothing for the directives to suppress; whether a
// directive is used is ESLint's check, not this rule's.
const ruleTester = new RuleTester({ linterOptions: { reportUnusedDisableDirectives: 'off' } });

// Core rules, so RuleTester knows both names: `guarded` stands in for a
// type-safety rule (the rule guards whatever ids it is given), `other` for
// any rule it is not given.
const guarded = 'no-var';
const other = 'no-console';
const options = [guarded];
const code = (directive: string) => `${directive}\nconst a = 1;\n`;

ruleTester.run('require-reasoned-disable', requireReasonedDisable, {
  valid: [
    // Guarded rule: the one-line forms with a reason.
    { code: code(`// eslint-disable-next-line ${guarded} -- the reason`), options },
    { code: `const a = 1; // eslint-disable-line ${guarded} -- the reason\n`, options },
    { code: `const a = 1; /* eslint-disable-line ${guarded} -- the reason */\n`, options },
    // A reason of exactly ten characters, the minimum.
    { code: code(`// eslint-disable-next-line ${guarded} -- 0123456789`), options },
    { code: code(`// eslint-disable-next-line ${guarded} -- éééééééééé`), options },
    // A quoted rule name, as ESLint accepts it, with a reason.
    { code: code(`// eslint-disable-next-line '${guarded}' -- the reason`), options },
    { code: code(`// eslint-disable-next-line "${guarded}" -- the reason`), options },
    { code: `const a = 1; // eslint-disable-line '${guarded}' -- the reason\n`, options },
    { code: `const a = 1; // eslint-disable-line "${guarded}" -- the reason\n`, options },
    // Re-enabling is never an escape, with or without a reason.
    { code: code(`/* eslint-enable ${guarded} */`), options },
    { code: code(`/* eslint-enable ${guarded} -- the reason */`), options },
    // Another rule: every kind, with and without a reason, is left alone.
    { code: code(`// eslint-disable-next-line ${other}`), options },
    { code: code(`// eslint-disable-next-line ${other} -- the reason`), options },
    { code: `const a = 1; // eslint-disable-line ${other}\n`, options },
    { code: `const a = 1; // eslint-disable-line ${other} -- the reason\n`, options },
    { code: code(`/* eslint-disable ${other} */`), options },
    { code: code(`/* eslint-disable ${other} -- the reason */`), options },
    { code: code(`/* eslint-enable ${other} */`), options },
    { code: code(`/* eslint ${other}: "off" */`), options },
    { code: code(`/* eslint ${other}: 0 -- the reason */`), options },
    // Not directives: a line comment cannot carry the block forms, and the
    // directive must be the first word.
    { code: code(`// eslint-disable ${guarded}`), options },
    { code: code(`// see eslint-disable-next-line ${guarded}`), options }
  ],
  invalid: [
    // Guarded rule, one-line forms, no reason.
    {
      code: code(`// eslint-disable-next-line ${guarded}`),
      options,
      errors: [{ messageId: 'missingReason' }]
    },
    {
      code: `const a = 1; // eslint-disable-line ${guarded}\n`,
      options,
      errors: [{ messageId: 'missingReason' }]
    },
    // A reason shorter than ten characters.
    {
      code: code(`// eslint-disable-next-line ${guarded} -- 012345678`),
      options,
      errors: [{ messageId: 'shortReason' }]
    },
    {
      code: `const a = 1; // eslint-disable-line ${guarded} -- .\n`,
      options,
      errors: [{ messageId: 'shortReason' }]
    },
    {
      // Nine characters, each a letter and a combining accent: eighteen
      // UTF-16 code units, still nine characters as typescript-eslint counts.
      code: code(`// eslint-disable-next-line ${guarded} -- ${'e\u0301'.repeat(9)}`),
      options,
      errors: [{ messageId: 'shortReason' }]
    },
    // A reason of whitespace only is no reason.
    {
      code: code(`// eslint-disable-next-line ${guarded} --   `),
      options,
      errors: [{ messageId: 'missingReason' }]
    },
    {
      code: code(`/* eslint-disable-next-line ${guarded} --\t\t */`),
      options,
      errors: [{ messageId: 'missingReason' }]
    },
    {
      // A reason given for the comment covers every rule it names; one rule
      // named among others without a reason is still reported.
      code: code(`// eslint-disable-next-line ${other}, ${guarded}`),
      options,
      errors: [{ messageId: 'missingReason' }]
    },
    // A quoted rule name is the same rule to ESLint, so it is the same here:
    // one-line forms without a reason, block forms with or without one.
    ...["'", '"'].flatMap((q) => [
      {
        code: code(`// eslint-disable-next-line ${q}${guarded}${q}`),
        options,
        errors: [{ messageId: 'missingReason' }]
      },
      {
        code: `const a = 1; // eslint-disable-line ${q}${guarded}${q}\n`,
        options,
        errors: [{ messageId: 'missingReason' }]
      },
      {
        code: code(`/* eslint-disable ${q}${guarded}${q} */`),
        options,
        errors: [{ messageId: 'wideDisable' }]
      },
      {
        code: code(`/* eslint-disable ${other}, ${q}${guarded}${q} -- the reason */`),
        options,
        errors: [{ messageId: 'wideDisable' }]
      }
    ]),
    // Guarded rule, block or file-wide forms, with and without a reason.
    {
      code: code(`/* eslint-disable ${guarded} */`),
      options,
      errors: [{ messageId: 'wideDisable' }]
    },
    {
      code: code(`/* eslint-disable ${guarded} -- the reason */`),
      options,
      errors: [{ messageId: 'wideDisable' }]
    },
    // Configuration comments that name the guarded rule, whatever severity
    // or options they set: the configuration runs it at "error" already, so
    // any inline setting can only loosen it.
    {
      code: code(`/* eslint ${guarded}: "error" */`),
      options,
      errors: [{ messageId: 'wideDisable' }]
    },
    {
      code: code(`/* eslint ${guarded}: ["error"] */`),
      options,
      errors: [{ messageId: 'wideDisable' }]
    },
    {
      code: code(`/* eslint ${guarded}: "warn" */`),
      options,
      errors: [{ messageId: 'wideDisable' }]
    },
    {
      code: code(`/* eslint ${guarded}: 1 */`),
      options,
      errors: [{ messageId: 'wideDisable' }]
    },
    {
      // An options-only change keeps "error" and still loosens the rule.
      // `no-var` takes no options, so `no-console` is the guarded rule here.
      code: code(`/* eslint ${other}: ["error", { "allow": ["log"] }] */`),
      options: [other],
      errors: [{ messageId: 'wideDisable' }]
    },
    {
      code: code(`/* eslint ${guarded}: "off" */`),
      options,
      errors: [{ messageId: 'wideDisable' }]
    },
    {
      code: code(`/* eslint "${guarded}": 0 -- the reason */`),
      options,
      errors: [{ messageId: 'wideDisable' }]
    },
    {
      code: code(`/* eslint ${other}: "error", ${guarded}: ["off"] */`),
      options,
      errors: [{ messageId: 'wideDisable' }]
    },
    // A rule listed under `never` is reported in every form, with or without
    // a reason, and even when it is also listed as one that may be disabled.
    ...[
      `// eslint-disable-next-line ${other}`,
      `// eslint-disable-next-line ${other} -- the reason`,
      `/* eslint-disable-next-line ${other} -- the reason */`,
      `/* eslint-disable ${other} -- the reason */`,
      `/* eslint ${other}: "off" */`
    ].map((directive) => ({
      code: code(directive),
      options: [guarded, { never: [other] }],
      errors: [{ messageId: 'neverDisable' }]
    })),
    {
      code: `const a = 1; // eslint-disable-line '${other}' -- the reason\n`,
      options: [other, { never: [other] }],
      errors: [{ messageId: 'neverDisable' }]
    },
    // A quoted key in a configuration comment is decoded as ESLint decodes
    // it: `\uXXXX` becomes its character and a backslash before any other
    // character is dropped, so each of these names the rule.
    ...[`"no\\-var"`, `"no-v\\u0061r"`].map((key) => ({
      code: code(`/* eslint ${key}: "off" */`),
      options,
      errors: [{ messageId: 'wideDisable' }]
    })),
    ...[`"no\\-console"`, `"no-c\\u006fnsole"`].map((key) => ({
      code: code(`/* eslint ${key}: "off" */`),
      options: [guarded, { never: [other] }],
      errors: [{ messageId: 'neverDisable' }]
    })),
    // The rule may never be disabled itself, whatever its options say.
    // RuleTester registers the rule under test as `@rule-tester/<name>`.
    {
      code: code('/* eslint-disable @rule-tester/require-reasoned-disable */'),
      options: [other],
      errors: [{ messageId: 'neverDisable' }]
    },
    {
      code: code(`/* eslint @rule-tester/require-reasoned-disable: ["error", "${other}"] */`),
      options,
      errors: [{ messageId: 'neverDisable' }]
    },
    {
      code: code(
        '// eslint-disable-next-line @rule-tester/require-reasoned-disable -- a reason given'
      ),
      options,
      errors: [{ messageId: 'neverDisable' }]
    },
    // Bare disables, every kind, with and without a reason.
    { code: code('/* eslint-disable */'), options, errors: [{ messageId: 'bareDisable' }] },
    {
      code: code('/* eslint-disable -- the reason */'),
      options,
      errors: [{ messageId: 'bareDisable' }]
    },
    {
      code: code('// eslint-disable-next-line'),
      options,
      errors: [{ messageId: 'bareDisable' }]
    },
    {
      code: code('// eslint-disable-next-line -- the reason'),
      options,
      errors: [{ messageId: 'bareDisable' }]
    },
    {
      code: 'const a = 1; // eslint-disable-line\n',
      options,
      errors: [{ messageId: 'bareDisable' }]
    }
  ]
});
