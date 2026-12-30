---
'@polygonlabs/apps-team-lint': patch
---

Allow a default export in the OpenCode plugin at `.opencode/plugins/daystrom.js`

OpenCode 2.x loads only a module's default export, so `recommended()` no longer reports
`import-x/no-default-export` for that file. Every other file keeps the same rules.
