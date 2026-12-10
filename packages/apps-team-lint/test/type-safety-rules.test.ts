/**
 * Config-level tests for the type-safety rules `typescript()` enables, and
 * for the test-file allowance it carries. Lints through the real `ESLint`
 * class so the composed config is what is exercised.
 *
 * `cwd` is the fixtures directory, as a consumer's package root would be:
 * flat-config globs match paths relative to it, so `placeholder.ts` is
 * production code and `placeholder.spec.ts` is a test file. (From the
 * package root every fixture would sit under `test/` and match the
 * allowance.)
 */

import type { Linter } from 'eslint';

import { resolve } from 'node:path';

import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';

import { astro } from '../src/astro.ts';
import { recommended, typescript } from '../src/index.ts';

const fixtures = resolve(import.meta.dirname, 'fixtures');
const productionFile = resolve(fixtures, 'placeholder.ts');
const testFile = resolve(fixtures, 'placeholder.spec.ts');
const productionMtsFile = resolve(fixtures, 'placeholder.mts');
const testMtsFile = resolve(fixtures, 'placeholder.spec.mts');
const restrictedDisable = '@eslint-community/eslint-comments/no-restricted-disable';

async function ruleIdsFor(code: string, filePath: string) {
  const overrideConfig = [
    ...recommended(),
    ...typescript({ tsconfigRootDir: fixtures })
  ] as Linter.Config[];
  const eslint = new ESLint({ cwd: fixtures, overrideConfigFile: true, overrideConfig });
  const results = await eslint.lintText(code, { filePath });
  const messages = results.flatMap((result) => result.messages);
  // A parse or config failure must not pass as "rule not reported".
  const fatal = messages.filter((message) => message.fatal === true);
  if (fatal.length > 0) throw new Error(`fatal lint message: ${fatal[0]?.message ?? ''}`);
  // Errors only: a warning neither fails CI nor lands in a suppressions
  // baseline, so it would not enforce anything.
  return messages
    .filter((message) => message.severity === 2)
    .map((message) => message.ruleId ?? message.message);
}

const snippets = {
  explicitAny: 'export const a: any = 1;\n',
  nonNull: 'declare const m: Map<string, number>;\nexport const v = m.get("k")!;\n',
  doubleUnknown: 'declare const s: string;\nexport const n = s as unknown as number;\n',
  doubleAny: 'declare const s: string;\nexport const n = s as any as number;\n',
  unsafeArgument:
    'declare const v: any;\ndeclare function f(n: number): void;\nf(v);\nexport {};\n',
  unsafeAssignment: 'declare const v: any;\nexport const n: number = v;\n',
  unsafeCall: 'declare const v: any;\nv();\nexport {};\n',
  unsafeMemberAccess: 'declare const v: any;\nexport const n = v.x;\n',
  unsafeReturn: 'declare const v: any;\nexport function f(): number {\n  return v;\n}\n',
  tsExpectError:
    'declare function f(n: number): void;\n// @ts-expect-error -- pins that a string is refused\nf("x");\nexport {};\n'
};

describe('type-safety rules in production code', () => {
  const cases: [keyof typeof snippets, string][] = [
    ['explicitAny', '@typescript-eslint/no-explicit-any'],
    ['nonNull', '@typescript-eslint/no-non-null-assertion'],
    ['doubleUnknown', 'polygon/no-double-type-assertion'],
    ['doubleAny', 'polygon/no-double-type-assertion'],
    ['unsafeArgument', '@typescript-eslint/no-unsafe-argument'],
    ['unsafeAssignment', '@typescript-eslint/no-unsafe-assignment'],
    ['unsafeCall', '@typescript-eslint/no-unsafe-call'],
    ['unsafeMemberAccess', '@typescript-eslint/no-unsafe-member-access'],
    ['unsafeReturn', '@typescript-eslint/no-unsafe-return'],
    ['tsExpectError', '@typescript-eslint/ban-ts-comment']
  ];

  for (const [snippet, ruleId] of cases) {
    it(`reports ${ruleId} for ${snippet}`, async () => {
      expect(await ruleIdsFor(snippets[snippet], productionFile)).to.include(ruleId);
    });
  }

  it('still reports `export *` with the type-safety rules on', async () => {
    expect(await ruleIdsFor("export * from './x.ts';\n", productionFile)).to.include(
      'no-restricted-syntax'
    );
  });
});

describe('test-file allowance', () => {
  const relaxed: [keyof typeof snippets, string][] = [
    ['explicitAny', '@typescript-eslint/no-explicit-any'],
    ['doubleUnknown', 'polygon/no-double-type-assertion'],
    ['doubleAny', 'polygon/no-double-type-assertion'],
    ['unsafeArgument', '@typescript-eslint/no-unsafe-argument'],
    ['unsafeAssignment', '@typescript-eslint/no-unsafe-assignment'],
    ['unsafeCall', '@typescript-eslint/no-unsafe-call'],
    ['unsafeMemberAccess', '@typescript-eslint/no-unsafe-member-access'],
    ['unsafeReturn', '@typescript-eslint/no-unsafe-return'],
    ['tsExpectError', '@typescript-eslint/ban-ts-comment']
  ];

  for (const [snippet, ruleId] of relaxed) {
    it(`does not report ${ruleId} for ${snippet}`, async () => {
      expect(await ruleIdsFor(snippets[snippet], testFile)).to.not.include(ruleId);
    });
  }

  it('still reports a non-null assertion', async () => {
    expect(await ruleIdsFor(snippets.nonNull, testFile)).to.include(
      '@typescript-eslint/no-non-null-assertion'
    );
  });

  it('still reports an undescribed @ts-expect-error', async () => {
    const code = 'declare function f(n: number): void;\n// @ts-expect-error\nf("x");\nexport {};\n';
    expect(await ruleIdsFor(code, testFile)).to.include('@typescript-eslint/ban-ts-comment');
  });
});

describe('.mts files', () => {
  it('reports the type-safety rules in production code', async () => {
    expect(await ruleIdsFor(snippets.doubleUnknown, productionMtsFile)).to.include(
      'polygon/no-double-type-assertion'
    );
  });

  it('applies the test-file allowance to a *.spec.mts file', async () => {
    expect(await ruleIdsFor(snippets.doubleUnknown, testMtsFile)).to.not.include(
      'polygon/no-double-type-assertion'
    );
  });
});

describe('inline disables of the type-safety rules', () => {
  const disabled = [
    '@typescript-eslint/no-explicit-any',
    '@typescript-eslint/no-non-null-assertion',
    '@typescript-eslint/no-unsafe-argument',
    '@typescript-eslint/no-unsafe-assignment',
    '@typescript-eslint/no-unsafe-call',
    '@typescript-eslint/no-unsafe-member-access',
    '@typescript-eslint/no-unsafe-return',
    '@typescript-eslint/ban-ts-comment',
    'polygon/no-double-type-assertion'
  ];
  const plant = (ruleId: string) => `// eslint-disable-next-line ${ruleId}\nexport const a = 1;\n`;
  // The rules a test file may not disable either: the standard applies the
  // non-null ban to tests, and a disable of ban-ts-comment would let
  // `@ts-ignore` through.
  const stillRestrictedInTests = [
    '@typescript-eslint/no-non-null-assertion',
    '@typescript-eslint/ban-ts-comment'
  ];

  for (const ruleId of disabled) {
    it(`reports a disable of ${ruleId} in production code`, async () => {
      expect(await ruleIdsFor(plant(ruleId), productionFile)).to.include(restrictedDisable);
    });

    if (stillRestrictedInTests.includes(ruleId)) {
      it(`reports a disable of ${ruleId} in a test file`, async () => {
        expect(await ruleIdsFor(plant(ruleId), testFile)).to.include(restrictedDisable);
      });
    } else {
      it(`does not report a disable of ${ruleId} in a test file`, async () => {
        expect(await ruleIdsFor(plant(ruleId), testFile)).to.not.include(restrictedDisable);
      });
    }
  }

  it('reports a bare eslint-disable in production code', async () => {
    expect(
      await ruleIdsFor('/* eslint-disable */\nexport const a = 1;\n', productionFile)
    ).to.include(restrictedDisable);
  });

  it('does not report a disable of a rule outside the list', async () => {
    expect(await ruleIdsFor(plant('no-console'), productionFile)).to.not.include(restrictedDisable);
  });

  it('reports a disable of the ban itself in production code', async () => {
    expect(await ruleIdsFor(plant(restrictedDisable), productionFile)).to.include(
      restrictedDisable
    );
  });

  it('reports a disable of the ban placed above a disable of a type-safety rule', async () => {
    const code =
      `// eslint-disable-next-line ${restrictedDisable}\n` +
      '// eslint-disable-next-line @typescript-eslint/no-explicit-any\n' +
      'export const a: any = 1;\n';
    expect(await ruleIdsFor(code, productionFile)).to.include(restrictedDisable);
  });
});

describe('astro() with the type-safety rules', () => {
  it('lints a client <script> outside a test directory without requiring type information', async () => {
    // The type-aware no-unsafe-* rules would throw on the processor's virtual
    // `*.astro/*.ts` files, which belong to no tsconfig project. A path
    // outside any test directory keeps the test-file allowance from hiding
    // that.
    const overrideConfig = [
      ...recommended({ globals: 'browser' }),
      ...typescript(),
      ...astro()
    ] as Linter.Config[];
    const eslint = new ESLint({ cwd: fixtures, overrideConfigFile: true, overrideConfig });
    const results = await eslint.lintText(
      '---\nconst x = 1;\n---\n<p>{x}</p>\n<script>\nconst v: unknown = JSON.parse("1");\nconsole.log(v);\n</script>\n',
      { filePath: resolve(fixtures, 'component.astro') }
    );
    expect(results.flatMap((result) => result.messages)).to.have.lengthOf(0);
  });
});
