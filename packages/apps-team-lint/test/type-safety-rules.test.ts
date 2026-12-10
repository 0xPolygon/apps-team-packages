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
const productionCtsFile = resolve(fixtures, 'placeholder.cts');
const productionTsxFile = resolve(fixtures, 'component.tsx');
const testDirectoryFile = resolve(fixtures, 'test', 'placeholder.ts');
const reasonedDisable = 'polygon/require-reasoned-disable';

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
  neverAssertion: 'declare const s: string;\nexport const n: number = s as never;\n',
  unsafeArgument:
    'declare const v: any;\ndeclare function f(n: number): void;\nf(v);\nexport {};\n',
  unsafeAssignment: 'declare const v: any;\nexport const n: number = v;\n',
  unsafeCall: 'declare const v: any;\nv();\nexport {};\n',
  unsafeMemberAccess: 'declare const v: any;\nexport const n = v.x;\n',
  unsafeReturn: 'declare const v: any;\nexport function f(): number {\n  return v;\n}\n',
  tsExpectError:
    'declare function f(n: number): void;\n// @ts-expect-error -- pins that a string is refused\nf("x");\nexport {};\n',
  tsExpectErrorUndescribed:
    'declare function f(n: number): void;\n// @ts-expect-error\nf("x");\nexport {};\n',
  tsIgnore:
    'declare function f(n: number): void;\n// @ts-ignore -- a reason does not make it allowed\nf("x");\nexport {};\n',
  tsNoCheck: "// @ts-nocheck -- a reason does not make it allowed\nexport const n: number = 'x';\n"
};

describe('type-safety rules in production code', () => {
  const cases: [keyof typeof snippets, string][] = [
    ['explicitAny', '@typescript-eslint/no-explicit-any'],
    ['nonNull', '@typescript-eslint/no-non-null-assertion'],
    ['doubleUnknown', 'polygon/no-double-type-assertion'],
    ['doubleAny', 'polygon/no-double-type-assertion'],
    ['neverAssertion', 'polygon/no-never-assertion'],
    ['unsafeArgument', '@typescript-eslint/no-unsafe-argument'],
    ['unsafeAssignment', '@typescript-eslint/no-unsafe-assignment'],
    ['unsafeCall', '@typescript-eslint/no-unsafe-call'],
    ['unsafeMemberAccess', '@typescript-eslint/no-unsafe-member-access'],
    ['unsafeReturn', '@typescript-eslint/no-unsafe-return'],
    ['tsExpectErrorUndescribed', '@typescript-eslint/ban-ts-comment'],
    ['tsIgnore', '@typescript-eslint/ban-ts-comment'],
    ['tsNoCheck', '@typescript-eslint/ban-ts-comment']
  ];

  for (const [snippet, ruleId] of cases) {
    it(`reports ${ruleId} for ${snippet}`, async () => {
      expect(await ruleIdsFor(snippets[snippet], productionFile)).to.include(ruleId);
    });
  }

  it('allows a described @ts-expect-error', async () => {
    expect(await ruleIdsFor(snippets.tsExpectError, productionFile)).to.not.include(
      '@typescript-eslint/ban-ts-comment'
    );
  });

  it('reports a @ts-expect-error whose description is shorter than ten characters', async () => {
    const code =
      'declare function f(n: number): void;\n// @ts-expect-error -- why\nf("x");\nexport {};\n';
    expect(await ruleIdsFor(code, productionFile)).to.include('@typescript-eslint/ban-ts-comment');
  });

  it('still reports `export *` with the type-safety rules on', async () => {
    expect(await ruleIdsFor("export * from './x.ts';\n", productionFile)).to.include(
      'no-restricted-syntax'
    );
  });
});

describe('test-file allowance', () => {
  const relaxed: [keyof typeof snippets, string][] = [
    ['explicitAny', '@typescript-eslint/no-explicit-any'],
    ['nonNull', '@typescript-eslint/no-non-null-assertion'],
    ['doubleUnknown', 'polygon/no-double-type-assertion'],
    ['doubleAny', 'polygon/no-double-type-assertion'],
    ['neverAssertion', 'polygon/no-never-assertion'],
    ['unsafeArgument', '@typescript-eslint/no-unsafe-argument'],
    ['unsafeAssignment', '@typescript-eslint/no-unsafe-assignment'],
    ['unsafeCall', '@typescript-eslint/no-unsafe-call'],
    ['unsafeMemberAccess', '@typescript-eslint/no-unsafe-member-access'],
    ['unsafeReturn', '@typescript-eslint/no-unsafe-return']
  ];

  for (const [snippet, ruleId] of relaxed) {
    it(`does not report ${ruleId} for ${snippet}`, async () => {
      expect(await ruleIdsFor(snippets[snippet], testFile)).to.not.include(ruleId);
    });
  }

  it('still reports an undescribed @ts-expect-error', async () => {
    expect(await ruleIdsFor(snippets.tsExpectErrorUndescribed, testFile)).to.include(
      '@typescript-eslint/ban-ts-comment'
    );
  });

  it('still reports @ts-ignore', async () => {
    expect(await ruleIdsFor(snippets.tsIgnore, testFile)).to.include(
      '@typescript-eslint/ban-ts-comment'
    );
  });

  it('still reports @ts-nocheck', async () => {
    expect(await ruleIdsFor(snippets.tsNoCheck, testFile)).to.include(
      '@typescript-eslint/ban-ts-comment'
    );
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

describe('.cts and .tsx files', () => {
  it('reports the type-safety rules in a .cts file', async () => {
    expect(await ruleIdsFor(snippets.explicitAny, productionCtsFile)).to.include(
      '@typescript-eslint/no-explicit-any'
    );
  });

  it('reports the type-safety rules in a .tsx file', async () => {
    expect(await ruleIdsFor(snippets.explicitAny, productionTsxFile)).to.include(
      '@typescript-eslint/no-explicit-any'
    );
  });
});

describe('test directories', () => {
  it('applies the test-file allowance to any file under a test/ directory', async () => {
    expect(await ruleIdsFor(snippets.doubleUnknown, testDirectoryFile)).to.not.include(
      'polygon/no-double-type-assertion'
    );
  });

  for (const path of [
    'e2e/placeholder.ts',
    '__fixtures__/placeholder.ts',
    '__mocks__/placeholder.ts',
    'vitest.setup.ts',
    'vitest-setup.ts',
    'vitest.browser.setup.ts',
    'vitest.globalSetup.ts'
  ]) {
    it(`applies the test-file allowance to ${path}`, async () => {
      expect(await ruleIdsFor(snippets.doubleUnknown, resolve(fixtures, path))).to.not.include(
        'polygon/no-double-type-assertion'
      );
    });
  }

  it('does not apply the test-file allowance to vitest.config.ts', async () => {
    expect(
      await ruleIdsFor(snippets.doubleUnknown, resolve(fixtures, 'vitest.config.ts'))
    ).to.include('polygon/no-double-type-assertion');
  });
});

describe('inline disables of the type-safety rules', () => {
  const guarded = [
    '@typescript-eslint/no-explicit-any',
    '@typescript-eslint/no-non-null-assertion',
    '@typescript-eslint/no-unsafe-argument',
    '@typescript-eslint/no-unsafe-assignment',
    '@typescript-eslint/no-unsafe-call',
    '@typescript-eslint/no-unsafe-member-access',
    '@typescript-eslint/no-unsafe-return',
    'polygon/no-double-type-assertion',
    'polygon/no-never-assertion'
  ];
  const plant = (directive: string) => `${directive}\nexport const a = 1;\n`;

  for (const ruleId of guarded) {
    for (const [label, filePath] of [
      ['production code', productionFile],
      ['a test file', testFile]
    ] as const) {
      it(`reports an unreasoned next-line disable of ${ruleId} in ${label}`, async () => {
        expect(
          await ruleIdsFor(plant(`// eslint-disable-next-line ${ruleId}`), filePath)
        ).to.include(reasonedDisable);
      });

      it(`does not report a reasoned next-line disable of ${ruleId} in ${label}`, async () => {
        expect(
          await ruleIdsFor(
            plant(`// eslint-disable-next-line ${ruleId} -- the reason it is needed`),
            filePath
          )
        ).to.not.include(reasonedDisable);
      });

      it(`reports a block disable of ${ruleId} in ${label}, even with a reason`, async () => {
        expect(
          await ruleIdsFor(plant(`/* eslint-disable ${ruleId} -- the reason */`), filePath)
        ).to.include(reasonedDisable);
      });
    }
  }

  it('reports an unreasoned same-line disable', async () => {
    expect(
      await ruleIdsFor(
        'export const a: any = 1; // eslint-disable-line @typescript-eslint/no-explicit-any\n',
        productionFile
      )
    ).to.include(reasonedDisable);
  });

  it('allows a reasoned disable that suppresses a real report', async () => {
    const code =
      '// eslint-disable-next-line @typescript-eslint/no-explicit-any -- the reason it is needed\n' +
      'export const a: any = 1;\n';
    expect(await ruleIdsFor(code, productionFile)).to.have.lengthOf(0);
  });

  it('reports a configuration comment that turns a type-safety rule off', async () => {
    expect(
      await ruleIdsFor(
        plant('/* eslint "@typescript-eslint/no-explicit-any": "off" */'),
        productionFile
      )
    ).to.include(reasonedDisable);
  });

  describe('a configuration comment is read as ESLint reads it, escapes included', () => {
    // ESLint decodes a quoted key before looking the rule up, so each of
    // these turns the rule off for the file.
    for (const key of [
      '"@typescript-eslint\\/no-explicit-any"',
      '"@typescript-eslint/no-explicit-\\u0061ny"',
      '"@typescript-eslint/no\\-explicit-any"',
      '"@typescript-eslint\\/ban-ts-comment"',
      '"@typescript-eslint/ban-ts-c\\u006fmment"',
      '"@typescript-eslint/ban\\-ts-comment"'
    ]) {
      it(`reports \`/* eslint ${key}: "off" */\``, async () => {
        expect(await ruleIdsFor(plant(`/* eslint ${key}: "off" */`), productionFile)).to.include(
          reasonedDisable
        );
      });
    }
  });

  describe('a disable naming __proto__ is never silent', () => {
    // `@eslint/plugin-kit` before 0.7.3 reads `__proto__` in a disable list
    // as no rule at all, so ESLint turns every rule off; 0.7.3 reads it as an
    // unknown rule. Whichever parser ESLint has, the file must not lint clean:
    // either the rule reports the bare disable, or the `any` stays reported.
    for (const directive of [
      '/* eslint-disable __proto__ */',
      '// eslint-disable-next-line __proto__',
      '// eslint-disable-next-line "__proto__"'
    ]) {
      it(`reports \`${directive}\` above an any`, async () => {
        const ruleIds = await ruleIdsFor(`${directive}\n${snippets.explicitAny}`, productionFile);
        expect(
          ruleIds.some(
            (id) => id === reasonedDisable || id === '@typescript-eslint/no-explicit-any'
          )
        ).to.equal(true);
      });
    }
  });

  describe('ban-ts-comment may not be disabled in any form', () => {
    const banTsComment = '@typescript-eslint/ban-ts-comment';

    for (const [label, filePath] of [
      ['production code', productionFile],
      ['a test file', testFile]
    ] as const) {
      for (const directive of [
        `// eslint-disable-next-line ${banTsComment}`,
        `// eslint-disable-next-line ${banTsComment} -- the reason it is needed`,
        `/* eslint-disable ${banTsComment} -- the reason */`
      ]) {
        it(`reports \`${directive}\` in ${label}`, async () => {
          expect(await ruleIdsFor(plant(directive), filePath)).to.include(reasonedDisable);
        });
      }
    }

    it('points a disable of it at a described @ts-expect-error', async () => {
      // ban-ts-comment's own messages say what it refuses, not what it
      // allows, so this message has to name the escape.
      const overrideConfig = [
        ...recommended(),
        ...typescript({ tsconfigRootDir: fixtures })
      ] as Linter.Config[];
      const eslint = new ESLint({ cwd: fixtures, overrideConfigFile: true, overrideConfig });
      const [result] = await eslint.lintText(
        `// eslint-disable-next-line ${banTsComment} -- the reason it is needed\n// @ts-nocheck\nexport const n: number = 'x';\n`,
        { filePath: productionFile }
      );
      const report = (result?.messages ?? []).find((message) => message.ruleId === reasonedDisable);
      expect(report).property('message').contains('`// @ts-expect-error -- <why>`');
    });

    it('reports it with a malformed separator after the name', async () => {
      // ESLint reads `ban-ts-comment --` as an unknown rule; the rule still
      // reads it as ban-ts-comment, which may not be disabled.
      expect(
        await ruleIdsFor(plant(`// eslint-disable-next-line ${banTsComment} --`), productionFile)
      ).to.include(reasonedDisable);
    });

    it('reports a reasoned disable above @ts-ignore', async () => {
      const code =
        'declare function f(n: number): void;\n' +
        `// eslint-disable-next-line ${banTsComment} -- legacy call, typed later\n` +
        '// @ts-ignore\n' +
        'f("x");\nexport {};\n';
      expect(await ruleIdsFor(code, productionFile)).to.include(reasonedDisable);
    });

    it('reports a reasoned disable above @ts-nocheck', async () => {
      const code =
        `// eslint-disable-next-line ${banTsComment} -- legacy file, typed later\n` +
        '// @ts-nocheck\n' +
        "export const n: number = 'not a number';\n";
      expect(await ruleIdsFor(code, productionFile)).to.include(reasonedDisable);
    });
  });

  it('reports a block disable of require-reasoned-disable itself', async () => {
    const code =
      `/* eslint-disable ${reasonedDisable} */\n` +
      '/* eslint-disable @typescript-eslint/no-explicit-any */\n' +
      'export const a: any = 1;\n';
    expect(await ruleIdsFor(code, productionFile)).to.include(reasonedDisable);
  });

  it('reports a configuration comment that replaces its own options', async () => {
    const code =
      `/* eslint ${reasonedDisable}: ["error", "no-console"] */\n` +
      '/* eslint-disable @typescript-eslint/no-explicit-any */\n' +
      'export const a: any = 1;\n';
    expect(await ruleIdsFor(code, productionFile)).to.include(reasonedDisable);
  });

  it('reports a bare eslint-disable in production code and in a test file', async () => {
    for (const filePath of [productionFile, testFile]) {
      expect(await ruleIdsFor(plant('/* eslint-disable */'), filePath)).to.include(reasonedDisable);
      expect(await ruleIdsFor(plant('// eslint-disable-next-line'), filePath)).to.include(
        reasonedDisable
      );
      expect(
        await ruleIdsFor('export const a: any = 1; // eslint-disable-line\n', filePath)
      ).to.include(reasonedDisable);
    }
  });

  it('does not look at disables of other rules, whatever their form', async () => {
    for (const directive of [
      '// eslint-disable-next-line no-console',
      '/* eslint-disable no-console */',
      '/* eslint no-console: "off" */'
    ]) {
      expect(await ruleIdsFor(plant(directive), productionFile)).to.not.include(reasonedDisable);
    }
  });

  it('reads a reason only after `--` with whitespace on both sides, as ESLint does', async () => {
    // To ESLint `no-console--legacy` is one (unknown) rule name, not a rule
    // and a reason, so the type-safety rule named first has no reason.
    expect(
      await ruleIdsFor(
        plant('// eslint-disable-next-line @typescript-eslint/no-explicit-any, no-console--legacy'),
        productionFile
      )
    ).to.include(reasonedDisable);
  });

  describe('a malformed separator before the reason is no reason', () => {
    // ESLint reads each of these as a rule named, say, `...no-explicit-any --`,
    // so the `any` stays reported along with "rule not found"; the rule
    // reports the disable as one with no reason.
    for (const suffix of [
      ' --',
      ' -- ',
      ' - legacy() ships no types',
      ' \u2014 legacy() ships no types',
      '\u2013legacy() ships no types',
      '--legacy() ships no types'
    ]) {
      it(`reports \`${JSON.stringify(suffix)}\` after the rule name`, async () => {
        expect(
          await ruleIdsFor(
            plant(`// eslint-disable-next-line @typescript-eslint/no-explicit-any${suffix}`),
            productionFile
          )
        ).to.include(reasonedDisable);
      });
    }

    it('does not read a plain hyphen after the name as a separator', async () => {
      expect(
        await ruleIdsFor(
          plant('// eslint-disable-next-line @typescript-eslint/no-explicit-any-like'),
          productionFile
        )
      ).to.not.include(reasonedDisable);
    });
  });

  it('reports a disable directive that suppresses nothing as an error in .js and .mjs files', async () => {
    for (const file of ['placeholder.js', 'placeholder.mjs']) {
      const messages = await ruleIdsFor(
        plant('// eslint-disable-next-line no-console -- nothing is logged here'),
        resolve(fixtures, file)
      );
      expect(
        messages.some((message) => message.startsWith('Unused eslint-disable directive'))
      ).to.equal(true);
    }
  });

  it('tells the author to delete an unreasoned disable that suppresses nothing', async () => {
    // In a test file the allowance turns no-explicit-any off, so the disable
    // can suppress nothing and ESLint reports it as unused. The rule runs
    // before ESLint works out which directives are unused, so it still asks
    // for a reason; its message must offer deletion, the fix that clears both.
    const overrideConfig = [
      ...recommended(),
      ...typescript({ tsconfigRootDir: fixtures })
    ] as Linter.Config[];
    const eslint = new ESLint({ cwd: fixtures, overrideConfigFile: true, overrideConfig });
    const [result] = await eslint.lintText(
      '// eslint-disable-next-line @typescript-eslint/no-explicit-any\nexport const a: any = 1;\n',
      { filePath: testFile }
    );
    const errors = (result?.messages ?? []).filter((message) => message.severity === 2);
    expect(
      errors.some((message) => message.message.startsWith('Unused eslint-disable directive'))
    ).to.equal(true);
    const missingReason = errors.find((message) => message.ruleId === reasonedDisable);
    expect(missingReason)
      .to.have.property('message')
      .that.contains('or delete the directive if nothing on that line needs it');
  });

  it('tells a disable of the rule itself to change the code instead', async () => {
    const overrideConfig = [
      ...recommended(),
      ...typescript({ tsconfigRootDir: fixtures })
    ] as Linter.Config[];
    const eslint = new ESLint({ cwd: fixtures, overrideConfigFile: true, overrideConfig });
    const [result] = await eslint.lintText(plant(`/* eslint-disable ${reasonedDisable} */`), {
      filePath: productionFile
    });
    const report = (result?.messages ?? []).find((message) => message.ruleId === reasonedDisable);
    expect(report).property(
      'message',
      `'${reasonedDisable}' may not be disabled, with or without a reason. Change the code it reports instead; its own message says what it allows.`
    );
  });

  it('reports a disable directive that suppresses nothing as an error', async () => {
    const messages = await ruleIdsFor(
      plant('// eslint-disable-next-line no-console -- nothing is logged here'),
      productionFile
    );
    expect(
      messages.some((message) => message.startsWith('Unused eslint-disable directive'))
    ).to.equal(true);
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
