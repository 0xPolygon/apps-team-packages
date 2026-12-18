# @polygonlabs/dependency-dashboard

## 0.1.1

### Patch Changes

- [#114](https://github.com/0xPolygon/apps-team-packages/pull/114) [`6918ec4`](https://github.com/0xPolygon/apps-team-packages/commit/6918ec46c3904267ec7e3123b1c3d97609f2b299) Thanks [@MaximusHaximus](https://github.com/MaximusHaximus)! - A site can word the blast-radius leaderboard's subtitle itself

  The new optional `launchpad.blastChainLabel` replaces the whole generated phrase in the
  leaderboard's subtitle, including its last word "dependencies", so a site that counts many kinds
  can say, for example, "runtime dependencies" instead of a sentence that runs on. Left unset,
  empty or blank, the subtitle is unchanged.

## 0.1.0

### Minor Changes

- [#103](https://github.com/0xPolygon/apps-team-packages/pull/103) [`1dc0e93`](https://github.com/0xPolygon/apps-team-packages/commit/1dc0e934a99eee631c902003a7a1ed30f20a9bad) Thanks [@MaximusHaximus](https://github.com/MaximusHaximus)! - Add a schema-neutral dependency dashboard for Astro sites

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
