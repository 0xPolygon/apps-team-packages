# @polygonlabs/dependency-dashboard

A schema-neutral dependency dashboard for Astro sites. Showing a second estate in a dashboard
wired to one registry means forking thousands of lines of UI or bending one schema to fit data
it was never designed for. This package is the one shared UI, kept free of any estate's
vocabulary, so every site gets the same launchpad, scope rail, canvas, inspect panel, table,
search and URL/history behaviour from a single copy.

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

The package ships compiled JavaScript with type declarations, plus the Astro component and the
style sheets as source for the site's own Astro build to compile.

## Why the core is schema-neutral

The core renders from two injected inputs and imports no estate's schema or registry:

- a **model** (`model.ts`): entities, edges and domains in one neutral shape;
- a **config** (`config.ts`): branding, kinds, facets, lenses, launchpad cards, table columns and
  inspect sections.

Anything that names a specific estate (tier vocabulary, infra resource types, provenance, domain
colours) belongs in that estate's config. If the core imported it, the next estate would need a
core change, which is exactly the coupling this split removes. The design test for a new estate
is that it needs no edit in this package.

Core modules read the config and model lazily, at call time, and hold no config-derived module
state. The page therefore has to inject both (`setDashboard`) before importing the client
entrypoint, otherwise import order would decide which estate renders.

Every estate-specific feature is optional in the config. A config that omits a facet, flag or
inspect section gets a dashboard without it rather than an empty placeholder, which is what lets
one site's criticality tiers and another site's link certainty coexist without either leaking into
the other.

## Adding a dashboard

A dashboard is a thin Astro site with three parts of its own:

1. **An adapter** that turns the estate's registry into the neutral model. Keep registry parsing
   here so the core never sees the source schema.
2. **A config** describing how that model should look and behave. The config is validated, so a
   lens naming an unknown kind, or a facet value with no colour, fails the build instead of
   rendering wrong.
3. **An Astro root** that renders `Dashboard.astro` with the config and model, then injects them
   and imports the core client script.

Each estate is its own site, never one site showing two estates. The invented estate under
`test/fixtures/` is a worked config and model.

## Optional features

Some questions need more than "what depends on what", and some estates can say how sure they are
of a link. These are switched on per config. A site that uses none of them renders exactly as
before, so one site can leave them all off while another uses all of them.

| Config | What it adds | Why it is generic |
| --- | --- | --- |
| `flow` | A third renderer beside the table and the graph (URL `v=flow`): lanes for an actor, a message or a small channel in focus, and a matrix for a hub channel or no focus | It names roles (actors, messages, channels, and which edge kinds mean "emits" and "receives"), never a technology. A queue, a topic or a shared datastore all fit |
| `edgeFacets[].rail` | A rail section that filters links by a facet value, written to the URL | A filter on links, where `facets[].rail` filters entities |
| `edgeFacets[].values[].line` | One line pattern per value, the same in the graph, the lanes and the matrix | Pattern is its own channel, so colour stays free to mean something else |
| `edgeFacets[].values[].needsReview` | A chip counting those links in each view, opening a table of them | A worklist for whatever an estate calls unchecked |
| `edgeKinds[].color`, `.badge` | A line colour per edge kind, and a count badge for what an edge carries (`Edge.carries`) | Any edge can carry a list of things |
| `canvas.mergeMutual` | Two entities that depend on each other draw as one double-headed edge, and the rail lists every such pair and longer ring | Any estate can have mutual dependencies, and no layout should be asked to break a loop |
| `notes` | A second header popover for what the data does not cover | Every dataset has limits a reader must see |
| `canvas.untangle` | Every line stays readable as its own link: two lines between one pair bow to opposite sides, a line joins the facing sides of its nodes and bends around a node it would pass behind, ranks sit further apart, and a hovered line lights its two ends | Any graph dense enough hides a line under another or behind a node; the fix is geometry (`scripts/edge-route.ts`), not vocabulary |
| `canvas.markOutsideLinks` | A node drawn with no line because all its links lead outside the view says how many, and a focus drawn alone lists which neighbours the rail hides and by which row | A filtered view must not make a linked entity look unconnected |
| `view.maxFitZoom` | A fit never magnifies past this, so one lone node does not fill the canvas | A size rule, nothing about the estate |
| `view.rankExactMatches` | Search lists the exact name first, then names starting with the query | Any estate has names contained in longer names |
| `edgeKinds[].chip` | The words for a kind on a connection in the inspect panel and the loop table, instead of its key | A key is an identifier; the estate supplies the words |
| `inspect.connectionTitles` | Other headings than "Depends on" and "Used by" for one entity's two connection lists | Not every edge an estate models reads as a dependency in that direction |

The flow renderer always reads left to right, and it draws an actor that is on both sides twice.
A picture built that way cannot contain a loop, so nothing has to decide where to break one.

A loop the rail lists (`canvas.mergeMutual`) is focused as one thing: its focus id is
`loop:` followed by its members (`model.ts`), the canvas draws the members and the links
among them only, and the panel shows what each member needs from the others. The open link
table is in the URL as `r=1`.

Three things to know when switching these on:

- **Import `styles/flow.css` as well.** `styles/dashboard.css` is the sheet every site imports
  so the styles for the optional features live in their
  own sheet, which a site imports only when its config switches one of them on.
- **The model carries the inputs.** An emits or receives edge runs from the actor to the message,
  with the channel in `via`. `Edge.carries` lists what a link carries. The estate's adapter
  derives these; the core never reads a registry.
- **Line pattern and colour are separate on purpose.** A value marked for review should set a
  dashed pattern and a mark, so it never depends on colour alone.

## Tests

`test/` checks the config validator against the invented estate in `test/fixtures/`: a config
that agrees with its model passes, and a lens naming an unknown kind is rejected.
