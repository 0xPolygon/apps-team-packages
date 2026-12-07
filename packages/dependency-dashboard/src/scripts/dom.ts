// Shared DOM helpers for modules that build markup as strings and assign it to
// innerHTML. Registry data (entity names, summaries, env-var names, role prose,
// etc.) and live user input (the table filter box) are not trusted HTML: a
// summary containing `&` or `<`, or a filter string with a `<script>` tag,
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
