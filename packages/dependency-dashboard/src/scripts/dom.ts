// Shared DOM helpers for modules that build markup as strings and assign it to
// innerHTML. Model data (entity names, summaries, roles, anything an adapter
// copied from its source) and live user input (the table filter box) are not
// trusted HTML: a summary containing `&` or `<`, or a filter string with a `<script>` tag,
// would otherwise be parsed as markup. escapeHtml turns every leaf dynamic
// string into text-safe HTML so the only markup in an innerHTML assignment is
// the markup the module wrote itself.

const HTML_ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
};

// Escape the five HTML-significant characters. Apply to every interpolated
// value that is not structural markup the caller intentionally built. `&` is
// replaced first via the single regex pass so already-escaped output is not
// double-escaped.
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch] ?? ch);
}

// A CSS attribute-selector value, quoted: `[data-x=${cssAttrValue(key)}]`.
// Config and model keys are free text, and a quote or backslash in one would
// end the string early and change what the selector matches. CSS.escape would
// do, but it exists only in browsers, and this module is also loaded in Node
// (a site's build, the tests).
export function cssAttrValue(value: string): string {
  const escaped = value
    .replace(/[\\"]/g, (ch) => `\\${ch}`)
    .replace(/[\n\r\f]/g, (ch) => `\\${ch.charCodeAt(0).toString(16)} `);
  return `"${escaped}"`;
}
