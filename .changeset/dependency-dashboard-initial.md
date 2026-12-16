---
'@polygonlabs/dependency-dashboard': minor
---

Add a schema-neutral dependency dashboard for Astro sites

Render a model of entities and edges with `Dashboard.astro` and a config that names the kinds,
facets, lenses and launchpad cards. The page gives a launchpad, a scope rail, a graph canvas, a
sortable table, an inspect panel and search, and every view is addressable by URL.

- The config is validated at build time, so a lens naming an unknown kind, a reserved key
  (`__proto__`, `constructor`, `prototype`) or an entity id of a reserved form (`group:`,
  `mutual:` or `secondary:` prefixes, or `e` and digits) fails the build instead of rendering
  wrong.
- Optional features are switched on per config: a flow view, link facet filters, line patterns,
  mutual-dependency merging, an overlay toggle and header popovers for a legend and data notes.
- Sites build their own table columns and inspect sections from the exported column builders and
  helpers (`./scripts/table`, `./scripts/data`, `./scripts/dom`); model values are escaped
  wherever the package writes them into the page.
- The page shell takes a `head` slot and a configurable `lang`, and makes no third-party request
  unless the config asks for web fonts.
