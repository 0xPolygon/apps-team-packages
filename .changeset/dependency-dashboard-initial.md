---
'@polygonlabs/dependency-dashboard': minor
---

Add a schema-neutral dependency dashboard for Astro sites

Render a model of entities and edges with `Dashboard.astro` and a config that names the kinds,
facets, lenses and launchpad cards. The config is validated at build time, so a lens naming an
unknown kind fails the build instead of rendering wrong. Optional features (a flow view, link
facet filters, line patterns, mutual-dependency merging) are switched on per config.
