/**
 * Rule: `require-reasoned-disable`.
 *
 * Lets a type-safety rule be turned off for one line, and only with a written
 * reason. Given the rule ids it guards as options, it reports:
 *
 * - an `eslint-disable-next-line` or `eslint-disable-line` comment naming one
 *   of them with no `-- reason`, or a reason shorter than ten characters;
 * - an `/* eslint-disable *\/` block comment naming one of them, with or
 *   without a reason: it turns the rule off for the rest of the file or up to
 *   an `eslint-enable`, which is more than one line;
 * - an `/* eslint <rule>: ... *\/` configuration comment that names one of
 *   them, whatever severity or options it sets: it reconfigures the rule for
 *   the whole file;
 * - a bare disable that names no rule, in any form, because it turns these
 *   rules off along with every other.
 *
 * A rule listed under `{ never: [...] }` in the options may not be disabled in
 * any form, with or without a reason. `@typescript-eslint/ban-ts-comment` is
 * one: a reasoned disable of it would admit `@ts-ignore`, and `@ts-nocheck`,
 * which switches the type checker off for the whole file. The escape for a
 * TypeScript error is a described `@ts-expect-error`, which that rule allows.
 *
 * Disables of any other rule are not looked at. That is why this is a rule of
 * its own rather than a combination of `eslint-plugin-eslint-comments` rules:
 * those either report a disable of a rule whatever its form
 * (`no-restricted-disable`) or report a comment form, or a missing
 * description, for every rule at once (`no-use`, `require-description`).
 *
 * An unused disable is not this rule's concern: `recommended()` sets ESLint's
 * own `linterOptions.reportUnusedDisableDirectives` to `'error'`. ESLint works
 * out which directives are unused only after every rule has run, and a rule
 * cannot see other rules' reports or settings, so this rule cannot tell an
 * unreasoned disable that suppresses nothing from one that is needed. Its
 * missing-reason message therefore offers deletion too: for a disable that
 * suppresses nothing, deleting it clears both reports, and a reason would
 * clear neither.
 *
 * The comments are read with `sourceCode.getAllComments()`, the documented
 * comment API for rules, and parsed with `ConfigCommentParser` from
 * `@eslint/plugin-kit`, the parser ESLint itself uses for directives, loaded
 * from ESLint's own dependencies (see `eslintCommentParser.ts`), so the rule
 * reads every rule name with the same code as the ESLint that runs it: quoted
 * names, and escapes inside a quoted key of a configuration comment, included.
 * Two earlier
 * hand-written copies of that grammar each differed from ESLint's in a way
 * that let a disable through. `SourceCode#getDisableDirectives()` and
 * `applyInlineConfig()` return ESLint's parsed results, but ESLint documents
 * them for language implementers, not for rules. As ESLint does, a line
 * comment can only carry the `-line` and `-next-line` forms.
 */

import type { TSESTree } from '@typescript-eslint/utils';

import { AST_TOKEN_TYPES, ESLintUtils } from '@typescript-eslint/utils';

import { eslintCommentParser as commentParser } from '../eslintCommentParser.ts';

const createRule = ESLintUtils.RuleCreator(
  (name) => `https://www.npmjs.com/package/@polygonlabs/apps-team-lint#${name}`
);

const directiveKinds = [
  'eslint-disable-next-line',
  'eslint-disable-line',
  'eslint-disable',
  'eslint'
] as const;
type DirectiveKind = (typeof directiveKinds)[number];

function isDirectiveKind(label: string | undefined): label is DirectiveKind {
  return directiveKinds.some((kind) => kind === label);
}

interface Directive {
  kind: DirectiveKind;
  ruleIds: string[];
  reason: string;
}

// Reported one column before the comment, as eslint-plugin-eslint-comments
// does: a bare `/* eslint-disable */` covers everything from its own start,
// so a report placed on the comment would be suppressed by the comment.
function beforeComment(comment: TSESTree.Comment): TSESTree.SourceLocation {
  return { start: { line: comment.loc.start.line, column: -1 }, end: comment.loc.end };
}

// Enough to name a constraint, which `-- x` or `-- .` does not. `typescript()`
// sets the same number for a `@ts-expect-error` description, but
// typescript-eslint counts that description from just after the directive,
// the ` -- ` included, so seven characters of reason pass there; here the
// ten are counted after the `--`.
const minimumReasonLength = 10;

// Measured as typescript-eslint's `ban-ts-comment` measures a description:
// in user-perceived characters, so a reason in any script counts the same.
const segmenter = new Intl.Segmenter();
function reasonLength(reason: string): number {
  return [...segmenter.segment(reason)].length;
}

// What ESLint reads as part of a rule name when the separator before a
// reason is malformed: a trailing `--` with nothing after it, a single `-`,
// an en or em dash, or dashes with no space around them. ESLint then looks for
// a rule named, say, `no-explicit-any --` and reports only that it does not
// exist; this rule reads such a name as the rule it starts with, given no
// reason. A plain hyphen directly after the name is not matched, since
// `rule-x` may be another rule.
const malformedSeparator = /^(?:\s+[-\u2013\u2014]|-{2,}|[\u2013\u2014])/u;

function parseDirective(comment: TSESTree.Comment): Directive | null {
  const parsed = commentParser.parseDirective(comment.value);
  if (parsed === undefined) return null;
  const { label, value, justification: reason } = parsed;
  if (!isDirectiveKind(label)) return null;
  const isLineForm = label === 'eslint-disable-line' || label === 'eslint-disable-next-line';
  // ESLint ignores `// eslint-disable` and `// eslint rule: off`: only the
  // `-line` forms are directives in a line comment.
  if (comment.type === AST_TOKEN_TYPES.Line && !isLineForm) return null;

  if (label === 'eslint') {
    // A configuration comment. Every rule it names is reported, whatever it
    // sets: the configuration already runs these rules at "error" with their
    // options, so an inline severity or option can only loosen them ("warn"
    // does not fail lint, and options can allow what the rule bans). A
    // comment ESLint cannot parse configures nothing, and ESLint reports it.
    const result = commentParser.parseJSONLikeConfig(value);
    return { kind: label, ruleIds: result.ok ? Object.keys(result.config) : [], reason };
  }

  return { kind: label, ruleIds: Object.keys(commentParser.parseListConfig(value)), reason };
}

const banTsComment = '@typescript-eslint/ban-ts-comment';

// Rule ids that may be disabled on one line with a reason, and objects
// listing rule ids that may not be disabled at all.
type Option = string | { never: string[] };

export const requireReasonedDisable = createRule<Option[], string>({
  name: 'require-reasoned-disable',
  meta: {
    type: 'problem',
    docs: {
      description:
        'Allow a disable of the listed rules only on one line and only with a written reason, and disallow bare disables.'
    },
    messages: {
      missingReason:
        "Disabling '{{ruleId}}' needs a reason, or delete the directive if nothing on that line needs it. Narrow or validate first; if the language cannot express the type, add ` -- <why>` after the rule name, naming the constraint that forces it.",
      wideDisable:
        "'{{ruleId}}' may only be disabled for one line: use `// eslint-disable-next-line {{ruleId}} -- <why>` on the line that needs it. For a whole file, turn the rule off for that file in your ESLint config, with a comment saying why.",
      bareDisable:
        'A disable must name the rules it turns off: a bare disable also turns off the type-safety rules.',
      shortReason:
        "The reason for disabling '{{ruleId}}' is too short: write at least {{minimumReasonLength}} characters after ` -- `, naming the constraint that forces it.",
      neverDisable:
        "'{{ruleId}}' may not be disabled, with or without a reason. Change the code it reports instead; its own message says what it allows.",
      neverDisableTsComment:
        "'@typescript-eslint/ban-ts-comment' may not be disabled, with or without a reason: a disable of it would admit `@ts-ignore` and `@ts-nocheck`. For a TypeScript error the code cannot avoid, write `// @ts-expect-error -- <why>` above the line, naming the constraint that forces it."
    },
    schema: {
      type: 'array',
      items: {
        anyOf: [
          { type: 'string' },
          {
            type: 'object',
            properties: {
              never: { type: 'array', items: { type: 'string' }, uniqueItems: true }
            },
            required: ['never'],
            additionalProperties: false
          }
        ]
      },
      uniqueItems: true
    }
  },
  defaultOptions: [],
  create(context) {
    const guarded = new Set(
      context.options.flatMap((option) => (typeof option === 'string' ? [option] : []))
    );
    // The rule may never be disabled itself, whatever its options say: a
    // line disable of it cannot take effect (its reports sit before the
    // comment), a block disable would open the way for a block disable of the
    // others, and a configuration comment that replaces its options
    // (`/* eslint polygon/require-reasoned-disable: ["error", "no-console"] */`)
    // would run it guarding nothing of ours.
    const never = new Set([
      context.id,
      ...context.options.flatMap((option) => (typeof option === 'string' ? [] : option.never))
    ]);

    for (const comment of context.sourceCode.getAllComments()) {
      const directive = parseDirective(comment);
      if (directive === null) continue;

      if (directive.kind !== 'eslint' && directive.ruleIds.length === 0) {
        context.report({ loc: beforeComment(comment), messageId: 'bareDisable' });
        continue;
      }

      for (const name of directive.ruleIds) {
        const listed = [...guarded, ...never].find(
          (id) => name.startsWith(id) && malformedSeparator.test(name.slice(id.length))
        );
        const ruleId = listed ?? name;
        const reason = listed === undefined ? directive.reason : '';
        if (never.has(ruleId)) {
          // ban-ts-comment's own messages name what it refuses, not the
          // escape it allows, so its message here names that escape.
          context.report({
            loc: beforeComment(comment),
            messageId: ruleId === banTsComment ? 'neverDisableTsComment' : 'neverDisable',
            data: { ruleId }
          });
          continue;
        }
        if (!guarded.has(ruleId)) continue;
        if (directive.kind === 'eslint' || directive.kind === 'eslint-disable') {
          context.report({
            loc: beforeComment(comment),
            messageId: 'wideDisable',
            data: { ruleId }
          });
        } else if (reason === '') {
          context.report({
            loc: beforeComment(comment),
            messageId: 'missingReason',
            data: { ruleId }
          });
        } else if (reasonLength(reason) < minimumReasonLength) {
          context.report({
            loc: beforeComment(comment),
            messageId: 'shortReason',
            data: { ruleId, minimumReasonLength }
          });
        }
      }
    }

    return {};
  }
});
