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
 * comment API for rules, and parsed as ESLint parses them: the directive is
 * the first word of the comment, a line comment can only carry the `-line`
 * and `-next-line` forms, the reason is whatever follows the first ` -- ` (two
 * or more dashes with whitespace on both sides), and each rule name may be
 * quoted. `SourceCode#getDisableDirectives()` would do the parsing, but ESLint
 * documents it only for language implementers, not for rules, and does not
 * export its comment parser, so the parsing is mirrored here.
 */

import type { TSESTree } from '@typescript-eslint/utils';

import { AST_TOKEN_TYPES, ESLintUtils } from '@typescript-eslint/utils';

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

const directivePattern =
  /^\s*(eslint-disable-next-line|eslint-disable-line|eslint-disable|eslint)(?:\s|$)/u;

// Reported one column before the comment, as eslint-plugin-eslint-comments
// does: a bare `/* eslint-disable */` covers everything from its own start,
// so a report placed on the comment would be suppressed by the comment.
function beforeComment(comment: TSESTree.Comment): TSESTree.SourceLocation {
  return { start: { line: comment.loc.start.line, column: -1 }, end: comment.loc.end };
}

// The same minimum `typescript()` sets for a `@ts-expect-error` description,
// so the two escapes ask for the same: enough to name a constraint, which
// `-- x` or `-- .` does not.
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
  const match = directivePattern.exec(comment.value);
  const label = match?.[1];
  if (!isDirectiveKind(label)) return null;
  const isLineForm = label === 'eslint-disable-line' || label === 'eslint-disable-next-line';
  // ESLint ignores `// eslint-disable` and `// eslint rule: off`: only the
  // `-line` forms are directives in a line comment.
  if (comment.type === AST_TOKEN_TYPES.Line && !isLineForm) return null;

  const rest = comment.value.slice(comment.value.indexOf(label) + label.length);
  const [directivePart = '', ...reasonParts] = rest.split(/\s-{2,}\s/u);
  const reason = reasonParts.join(' ').trim();

  if (label === 'eslint') {
    // A configuration comment: `rule-id: severity` or `rule-id: [severity,
    // ...options]` pairs, keys optionally quoted. Every rule it names is
    // reported, whatever it sets: the configuration already runs these rules
    // at "error" with their options, so an inline severity or option can only
    // loosen them ("warn" does not fail lint, and options can allow what the
    // rule bans).
    const ruleIds = [...directivePart.matchAll(/["']?([^\s"',:[\]{}]+)["']?\s*:/gu)].flatMap(
      ([, ruleId]) => (ruleId !== undefined ? [ruleId] : [])
    );
    return { kind: label, ruleIds, reason };
  }

  // As ESLint reads the list (`ConfigCommentParser#parseListConfig` in
  // `@eslint/plugin-kit`): split on commas, trim, and strip one pair of
  // matching quotes, so `'rule'` and `"rule"` name the rule just as `rule`
  // does.
  const ruleIds = directivePart
    .split(',')
    .map((ruleId) =>
      ruleId.trim().replace(/^(?<quote>['"]?)(?<ruleId>.*)\k<quote>$/su, '$<ruleId>')
    )
    .filter((ruleId) => ruleId !== '');
  return { kind: label, ruleIds, reason };
}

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
        "'{{ruleId}}' may not be disabled, with or without a reason. For a TypeScript error the language cannot avoid, put `// @ts-expect-error -- <why>` on the line above it."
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
    const never = new Set(
      context.options.flatMap((option) => (typeof option === 'string' ? [] : option.never))
    );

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
          context.report({
            loc: beforeComment(comment),
            messageId: 'neverDisable',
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
