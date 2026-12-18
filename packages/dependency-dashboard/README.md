# @polygonlabs/dependency-dashboard

A schema-neutral dependency dashboard for Astro sites. Give it a model of entities and edges and a
config that names your kinds, facets and words, and it renders a launchpad, scope rail, graph
canvas, inspect panel, table, search and URL/history behaviour. The package carries no dataset's
vocabulary, so any site can use it without forking the UI or bending its data into someone else's
schema.

The interface copy (button labels, headings, hints) is English in 0.x; the config supplies the
dataset's own words.

## Install

```bash
pnpm add @polygonlabs/dependency-dashboard astro
```

`astro` (6.x) is a peer dependency. Cytoscape, its dagre layout and Zod come with the package.

## Usage

A page renders the component with a config and a model, then injects both before importing the
client entry point:

```astro
---
import '@polygonlabs/dependency-dashboard/styles/dashboard.css';
// Only when the config switches on an optional feature (see below).
import '@polygonlabs/dependency-dashboard/styles/flow.css';
import Dashboard from '@polygonlabs/dependency-dashboard/Dashboard.astro';
import { siteConfig } from '../config.ts';
import { buildSiteModel } from '../model.ts';

const model = buildSiteModel();
---

<Dashboard config={siteConfig} model={model}>
  <script>
    import { setDashboard } from '@polygonlabs/dependency-dashboard/config';
    import { siteConfig } from '../config.ts';
    import { buildSiteModel } from '../model.ts';

    setDashboard({ config: siteConfig, model: buildSiteModel() });
    await import('@polygonlabs/dependency-dashboard/client');
  </script>
</Dashboard>
```

| Export | What it is |
| --- | --- |
| `./Dashboard.astro` | The page component: `config` and `model` props |
| `./config` | `DashboardConfig` and its parts, `setDashboard`, `validateDashboard` |
| `./model` | `DashboardModel`, `Entity`, `Edge` |
| `./client` | The browser entry point; wires the page as an import side effect |
| `./styles/dashboard.css` | The sheet every site imports |
| `./styles/flow.css` | Styles for the optional features |
| `./scripts/table` | The table column builders: `nameColumn`, `categoryColumn`, `summaryColumn`, `connectionsColumn`, `blastColumn`, `directColumn` |
| `./scripts/data` | Helpers for a site's own table cells and inspect sections: `glyphHTML`, `domainChipsHTML`, `inlineIcon`, `entityInfo`, `entityFill`, `entityIcon`, `groupLabel` |
| `./scripts/dom` | `escapeHtml` (every model value a site puts in its HTML must pass through it) and `cssAttrValue` |

The package ships compiled JavaScript with type declarations, plus the Astro component and the
style sheets as source for the site's own Astro build to compile.

## Why the core is schema-neutral

The core renders from two injected inputs and imports no dataset's schema:

- a **model** (`model.ts`): entities, edges and domains in one neutral shape;
- a **config** (`config.ts`): branding, kinds, facets, lenses, launchpad cards, table columns and
  inspect sections.

Anything that names a specific dataset (its facet vocabulary, resource types, provenance, domain
colours) belongs in that site's config. If the core imported it, the next site would need a core
change, which is exactly the coupling this split removes. The design test for a new site is that
it needs no edit in this package.

The client entry point builds its initial view state from the config as it is imported, and the
other modules read the config and model at call time. The page therefore has to inject both
(`setDashboard`) before importing the client entry point; importing it first throws.

Every dataset-specific feature is optional in the config. A config that omits a facet, flag or
inspect section gets a dashboard without it rather than an empty placeholder.

## Adding a dashboard

A dashboard is a thin Astro site with three parts of its own:

1. **An adapter** that turns the site's source data into the neutral model. Keep parsing here so
   the core never sees the source schema.
2. **A config** describing how that model should look and behave. The config is validated, so a
   lens naming an unknown kind, or a facet value with no colour, fails the build instead of
   rendering wrong.
3. **An Astro root** that renders `Dashboard.astro` with the config and model, then injects them
   and imports the core client script.

Each dataset is its own site, never one site showing two datasets.

### Your own table columns and inspect sections

`config.table` lists the columns; the builders in `./scripts/table` give the generic ones, and a
site adds its own as `{ key, label, compare?, cell }`, where `cell(row)` returns the whole `<td>`.
`config.inspect.sections` are functions of `{ entity }` returning HTML for the panel. Both insert
their HTML without escaping, so pass every model value through `escapeHtml` (`./scripts/dom`).
The `./scripts/data` helpers draw the same glyphs and domain chips the core uses, and the core's
stylesheet already styles `col-num`, `tbl-clamp`, `conn-badge`, `domain-tag`, `detail-section`
and `detail-meta`; anything else a site's cells need goes in the site's own stylesheet.

### The page shell

`Dashboard.astro` owns the `<html>` element. `config.page.lang` sets its `lang` (default `en`). A
`head` slot (`<Fragment slot="head">…</Fragment>`) adds the site's own elements to `<head>`. The
page makes no third-party request by default: set `config.page.googleFonts: true` to load the
stylesheet's display fonts (Syne, JetBrains Mono) from Google Fonts, or load fonts yourself through
the `head` slot. Without either the sheet falls back to system fonts.

A scoped graph with more than `config.view.guardrailLimit` nodes (default 30) asks the reader to
narrow it before drawing.

## Optional features

Some questions need more than "what depends on what", and some datasets can say more about a
link. These are switched on per config, and a site that uses none of them gets none of them.

| Config | What it adds | Why it is generic |
| --- | --- | --- |
| `flow` | A third renderer beside the table and the graph (URL `v=flow`): lanes for an actor, a message or a small channel in focus, and a matrix for a hub channel or no focus | It names roles (actors, messages, channels, and which edge kinds mean "emits" and "receives"), never a technology. A queue, a topic or a shared datastore all fit |
| `edgeFacets[].rail` | A rail section that filters links by a facet value, written to the URL | A filter on links, where `facets[].rail` filters entities |
| `edgeFacets[].values[].line` | One line pattern per value, the same in the graph, the lanes and the matrix | Pattern is its own channel, so colour stays free to mean something else |
| `edgeFacets[].values[].needsReview` | A chip counting those links in each view, opening a table of them | A worklist for whatever a dataset calls unchecked |
| `edgeKinds[].color`, `.badge` | A line colour per edge kind, and a count badge for what an edge carries (`Edge.carries`) | Any edge can carry a list of things |
| `canvas.mergeMutual` | Two entities that depend on each other draw as one double-headed edge, and the rail lists every such pair and longer ring | Any dataset can have mutual dependencies, and no layout should be asked to break a loop |
| `notes` | A second header popover for what the data does not cover | Every dataset has limits a reader must see |
| `canvas.untangle` | Every line stays readable as its own link: two lines between one pair bow to opposite sides, a line joins the facing sides of its nodes and bends around a node it would pass behind, ranks sit further apart, and a hovered line lights its two ends | Any graph dense enough hides a line under another or behind a node; the fix is geometry (`scripts/edge-route.ts`), not vocabulary |
| `canvas.markOutsideLinks` | A node drawn with no line because all its links lead outside the view says how many, and a focus drawn alone lists which neighbours the rail hides and by which row | A filtered view must not make a linked entity look unconnected |
| `view.maxFitZoom` | A fit never magnifies past this, so one lone node does not fill the canvas | A size rule, nothing about the dataset |
| `view.rankExactMatches` | Search lists the exact name first, then names starting with the query | Any dataset has names contained in longer names |
| `edgeKinds[].chip` | The words for a kind on a connection in the inspect panel and the loop table, instead of its key | A key is an identifier; the config supplies the words |
| `launchpad.blastChainLabel` | The words the blast-radius leaderboard's subtitle uses for what a chain of dependencies runs through, in place of the whole generated phrase including its last word "dependencies" (so write "runtime dependencies", not "runtime"); left unset, empty or blank, the generated phrase stays | A site that counts many edge kinds would otherwise get a list that runs on |
| `inspect.connectionTitles` | Other headings than "Depends on" and "Used by" for one entity's two connection lists | Not every edge a dataset models reads as a dependency in that direction |

The flow renderer always reads left to right, and it draws an actor that is on both sides twice.
A picture built that way cannot contain a loop, so nothing has to decide where to break one.

A loop the rail lists (`canvas.mergeMutual`) is focused as one thing: its focus id is
`loop:` followed by its members (`model.ts`), the canvas draws the members and the links
among them only, and the panel shows what each member needs from the others. The open link
table is in the URL as `r=1`.

Reserved names. These are the whole list; the site's build fails on any of them, naming the
offender:

- An entity id may not start with `group:`, `mutual:` or `secondary:`, nor be `e` followed by
  digits only (`e3`). The dashboard gives these ids to a group's focus and to the canvas's group
  boxes, merged mutual edges and edges, in the same id space as entities.
- No kind, edge kind, flag, domain, facet id or facet value may be `__proto__`, `constructor` or
  `prototype`.

Three things to know when switching these on:

- **Import `styles/flow.css` as well.** The styles for the optional features live in their own
  sheet, which a site imports only when its config switches one of them on.
- **The model carries the inputs.** An emits or receives edge runs from the actor to the message,
  with the channel in `via`. `Edge.carries` lists what a link carries. The site's adapter
  derives these; the core never reads source data.
- **Line pattern and colour are separate on purpose.** A value marked for review should set a
  dashed pattern and a mark, so it never depends on colour alone.

## Tests

`test/` runs against an invented dataset in `test/fixtures/` (in the repository, not in the
published package): the config validator (`config.test.ts`), the escaping of model values
and the prototype-key guard (`security.test.ts`), the canvas hover text (`edge-hover.test.ts`),
the URL codec (`route.test.ts`), what each focus and scope shows (`scope.test.ts`), the
flow view (`flow.test.ts`), the canvas's parallel lines and out-of-view marks (`canvas.test.ts`)
and the leaderboard's wording (`markup.test.ts`).
