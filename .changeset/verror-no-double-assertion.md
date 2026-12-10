---
'@polygonlabs/verror': patch
---

`VError#toString()` uses the prototype's `name` as its last fallback only when that name is a string

When an error has no own `name` and its constructor has no `name`, `toString()` falls back to the `name` on the constructor's prototype. It now uses that value only when it is a string, and otherwise prints no name (just the message). Some unusual constructor or prototype shapes used to print a non-string value there, or throw. Errors built the usual way, as `VError` or a subclass of it, print exactly as before.

The W-error and multi-error markers are also read and set without type assertions; that part changes no behaviour.
