// Orchestrator: owns the app state machine (Launchpad ⇄ Graph view), browser
// history, and the wiring between the surfaces — each of which has exactly
// one verb:
//   Launchpad  → route an intent (search, question card, domain tile)
//   Scope rail → SCOPE  (what kinds of things/edges may render)
//   Canvas     → FOCUS  (which entity the view is centred on)
//   Inspect    → truth about the selection, from the full registry
//
// Every view transition is pushed into browser history with a full state
// snapshot, so Back/Forward walk the user's actual path — including back to
// the launchpad. Rail tweaks update the current entry in place (replaceState):
// they refine the current view rather than creating a new one.

import { z } from 'zod';

import type { LaunchpadCardConfig } from '../config.ts';
import type { Edge } from '../model.ts';
import type { HiddenConnection } from './inspect.ts';
import type { FlowShape, Route, ScopedRenderer } from './route.ts';
import type { LayoutName, Scope } from './state.ts';
import type { TableSort } from './table.ts';

import {
  dashboardConfig,
  dashboardModel,
  domainKeys,
  edgeKindOf,
  edgeNeedsReview,
  reviewFacet
} from '../config.ts';
import { loopFocusId, loopMembersOf } from '../model.ts';
import { entityById, entityInfo, focusTargetLabel } from './data.ts';
import { escapeHtml } from './dom.ts';
import { flowTargetOf } from './flow-data.ts';
import { createFlowView } from './flow.ts';
import { createCanvas } from './graph.ts';
import { createInspector } from './inspect.ts';
import { initLaunchpad } from './launchpad.ts';
import { createLinksView } from './links.ts';
import { renderRail, restoreRailFocus } from './rail.ts';
import { parseRoute, routeToHash } from './route.ts';
import { createSearchBox } from './search.ts';
import {
  GUARDRAIL_LIMIT,
  applyLens,
  computeView,
  defaultScope,
  hiddenBy,
  entityClass,
  entityDomains,
  transitiveRuntimeDependents,
  transitiveRuntimeDependentsOf
} from './state.ts';
import { createTableView } from './table.ts';

// The model is immutable for the page's lifetime, so the overlay's seed set and
// its transitive impact are computed once, on first use, not on every render().
// Empty when the config defines no overlay.
const NO_IDS: ReadonlySet<string> = new Set();
let overlayIds: { seeds: ReadonlySet<string>; impacted: ReadonlySet<string> } | null = null;

function overlaySets(): { seeds: ReadonlySet<string>; impacted: ReadonlySet<string> } {
  if (overlayIds) return overlayIds;
  const config = dashboardConfig();
  const flag = config.flags?.items.find((i) => i.key === config.overlay?.flag);
  const seeds = new Set(
    flag
      ? dashboardModel()
          .entities.filter((e) => e.facets[flag.facet] !== undefined)
          .map((e) => e.id)
      : []
  );
  overlayIds = { seeds, impacted: transitiveRuntimeDependentsOf(seeds) };
  return overlayIds;
}

// ── State ────────────────────────────────────────────────────────────────────

interface Crumb {
  id: string;
  label: string;
}

interface AppState {
  view: 'launchpad' | 'graph';
  // Set when a deep link (#/e/<id>) references an id that resolves to no
  // entity. Drives the not-found overlay instead of the old silent fall-through
  // to the launchpad. Always cleared on any successful transition.
  notFoundId: string | null;
  focusId: string | null;
  focusLabel: string | null;
  focusHistory: Crumb[];
  scope: Scope;
  hideIsolated: boolean;
  groupByRepo: boolean;
  // The config's canvas overlay ("show deprecation effects") — a view-option like
  // hideIsolated/groupByRepo (styling of what's already rendered), not a scope row
  // (it never hides/shows nodes). See overlaySets above.
  showDeprecationEffects: boolean;
  layout: LayoutName; // layout in effect now — single source of truth for buttons + render
  scopedLayout: LayoutName; // preference for scoped (unfocused) views, restored on clear-focus
  scopedRenderer: ScopedRenderer; // Table | Graph toggle for scoped views — tables by default
  // How a FOCUS view draws: the graph canvas, or (config.flow only, and only for
  // a kind the flow renderer knows) the flow lanes or matrix.
  focusRenderer: 'graph' | 'flow';
  flowShape: FlowShape;
  // The link table behind the review chip is open over the current view.
  linksOpen: boolean;
  renderAnyway: boolean; // guardrail escape hatch for the current scoped view
  railCollapsed: boolean;
  openSections: string[];
  inspectOpen: boolean;
  seq: number; // monotonic history depth — drives the in-app back affordance
}

const state: AppState = {
  view: 'launchpad',
  notFoundId: null,
  focusId: null,
  focusLabel: null,
  focusHistory: [],
  scope: defaultScope(),
  hideIsolated: true,
  groupByRepo: false,
  showDeprecationEffects: false,
  layout: dashboardConfig().view?.scopedLayout ?? 'cose',
  scopedLayout: dashboardConfig().view?.scopedLayout ?? 'cose',
  scopedRenderer: 'table',
  focusRenderer: 'graph',
  flowShape: 'auto',
  linksOpen: false,
  renderAnyway: false,
  railCollapsed: false,
  openSections: [],
  inspectOpen: false,
  seq: 0
};

// A lens primed by the "What breaks if X breaks?" card: applied when the next
// search selection lands. Transient UI intent — not part of history state.
let pendingLens: string | null = null;

// ── History snapshots ────────────────────────────────────────────────────────
// popstate delivers `unknown`; validate instead of casting.

const BoolRecord = z.record(z.string(), z.boolean());
const SnapshotSchema = z.object({
  view: z.enum(['launchpad', 'graph']),
  notFoundId: z.string().nullable(),
  focusId: z.string().nullable(),
  focusLabel: z.string().nullable(),
  focusHistory: z.array(z.object({ id: z.string(), label: z.string() })),
  scope: z.object({
    types: BoolRecord,
    edges: BoolRecord,
    domains: BoolRecord,
    facets: z.record(z.string(), BoolRecord),
    flags: BoolRecord,
    edgeFacets: z.record(z.string(), BoolRecord).default({})
  }),
  hideIsolated: z.boolean(),
  groupByRepo: z.boolean(),
  showDeprecationEffects: z.boolean(),
  layout: z.enum(['dagre', 'cose']),
  scopedLayout: z.enum(['dagre', 'cose']),
  scopedRenderer: z.enum(['table', 'graph', 'flow']),
  focusRenderer: z.enum(['graph', 'flow']).default('graph'),
  flowShape: z.enum(['auto', 'lanes', 'matrix']).default('auto'),
  linksOpen: z.boolean().default(false),
  renderAnyway: z.boolean(),
  railCollapsed: z.boolean(),
  openSections: z.array(z.string()),
  inspectOpen: z.boolean(),
  seq: z.number()
});

function snapshot(): z.infer<typeof SnapshotSchema> {
  return {
    view: state.view,
    notFoundId: state.notFoundId,
    focusId: state.focusId,
    focusLabel: state.focusLabel,
    focusHistory: state.focusHistory.map((c) => ({ ...c })),
    scope: {
      types: { ...state.scope.types },
      edges: { ...state.scope.edges },
      domains: { ...state.scope.domains },
      facets: Object.fromEntries(
        Object.entries(state.scope.facets).map(([facet, values]) => [facet, { ...values }])
      ),
      flags: { ...state.scope.flags },
      edgeFacets: Object.fromEntries(
        Object.entries(state.scope.edgeFacets).map(([facet, values]) => [facet, { ...values }])
      )
    },
    hideIsolated: state.hideIsolated,
    groupByRepo: state.groupByRepo,
    showDeprecationEffects: state.showDeprecationEffects,
    layout: state.layout,
    scopedLayout: state.scopedLayout,
    scopedRenderer: state.scopedRenderer,
    focusRenderer: state.focusRenderer,
    flowShape: state.flowShape,
    linksOpen: state.linksOpen,
    renderAnyway: state.renderAnyway,
    railCollapsed: state.railCollapsed,
    openSections: [...state.openSections],
    inspectOpen: state.inspectOpen,
    seq: state.seq
  };
}

function restoreSnapshot(snap: z.infer<typeof SnapshotSchema>): void {
  state.view = snap.view;
  state.notFoundId = snap.notFoundId;
  state.focusId = snap.focusId;
  state.focusLabel = snap.focusLabel;
  state.focusHistory = snap.focusHistory;
  // Start from the default scope and overlay only the keys this config still
  // knows, so a snapshot saved under another config can't add stray rows.
  const scope = defaultScope();
  const restore = ({
    target,
    saved
  }: {
    target: Record<string, boolean>;
    saved: Record<string, boolean> | undefined;
  }): void => {
    for (const k of Object.keys(target)) {
      const v = saved?.[k];
      if (typeof v === 'boolean') target[k] = v;
    }
  };
  restore({ target: scope.types, saved: snap.scope.types });
  restore({ target: scope.edges, saved: snap.scope.edges });
  restore({ target: scope.domains, saved: snap.scope.domains });
  for (const [facet, values] of Object.entries(scope.facets)) {
    restore({ target: values, saved: snap.scope.facets[facet] });
  }
  restore({ target: scope.flags, saved: snap.scope.flags });
  for (const [facet, values] of Object.entries(scope.edgeFacets)) {
    restore({ target: values, saved: snap.scope.edgeFacets[facet] });
  }
  state.scope = scope;
  state.hideIsolated = snap.hideIsolated;
  state.groupByRepo = snap.groupByRepo;
  state.showDeprecationEffects = snap.showDeprecationEffects;
  state.layout = snap.layout;
  state.scopedLayout = snap.scopedLayout;
  // A snapshot saved under a config with the flow renderer must not select it here.
  const hasFlow = dashboardConfig().flow !== undefined;
  state.scopedRenderer = snap.scopedRenderer === 'flow' && !hasFlow ? 'table' : snap.scopedRenderer;
  state.focusRenderer = hasFlow ? snap.focusRenderer : 'graph';
  state.flowShape = snap.flowShape;
  state.linksOpen = snap.linksOpen;
  state.renderAnyway = snap.renderAnyway;
  state.railCollapsed = snap.railCollapsed;
  state.openSections = snap.openSections;
  state.inspectOpen = snap.inspectOpen;
  state.seq = snap.seq;
}

// The current view as a Route. The URL grammar — and the full-scope query
// every view carries so a pasted link reproduces the sender's exact rail state
// and renderer — lives in route.ts; this only maps app state onto it.
function currentRoute(): Route {
  const { scope, hideIsolated, groupByRepo, showDeprecationEffects } = state;
  const options = { layout: state.layout, hideIsolated, groupByRepo, showDeprecationEffects };
  // Keep the unresolved id in the URL so a refresh or Back re-shows the
  // not-found state — rewriting to '#/' here is exactly what made the bad
  // link look like a silent redirect home.
  if (state.notFoundId) return { kind: 'entity', id: state.notFoundId, scope, options };
  if (state.view === 'launchpad') return { kind: 'launchpad' };
  if (state.focusId) {
    return {
      kind: 'entity',
      id: state.focusId,
      scope,
      options,
      ...(focusUsesFlow() ? { flow: { shape: state.flowShape } } : {}),
      ...(state.linksOpen ? { links: true } : {})
    };
  }
  return {
    kind: 'scoped',
    renderer: state.scopedRenderer,
    scope,
    options,
    ...(state.scopedRenderer === 'flow' && state.flowShape !== 'auto'
      ? { flow: { shape: state.flowShape } }
      : {}),
    ...(state.linksOpen ? { links: true } : {})
  };
}

// Whether the entity in focus is one the flow renderer can draw (an actor, a
// message or a channel of config.flow). Anything else always draws as a graph.
function focusIsFlowable(): boolean {
  if (!state.focusId) return false;
  return flowTargetOf({ entity: entityById(state.focusId), flow: dashboardConfig().flow }) !== null;
}

function focusUsesFlow(): boolean {
  return state.focusRenderer === 'flow' && focusIsFlowable();
}

// Whether the current view is drawn by the flow renderer, focused or not.
function usingFlow(): boolean {
  if (state.view !== 'graph' || dashboardConfig().flow === undefined) return false;
  return state.focusId === null ? state.scopedRenderer === 'flow' : focusUsesFlow();
}

function hashFor(): string {
  return routeToHash(currentRoute());
}

function pushHistory(): void {
  state.seq += 1;
  history.pushState(snapshot(), '', hashFor());
}

function replaceHistory(): void {
  history.replaceState(snapshot(), '', hashFor());
}

// ── DOM handles ──────────────────────────────────────────────────────────────

// Typed element retrieval without casts: the instanceof check narrows to the
// requested constructor and fails loudly on load if the page markup and
// this module ever drift apart.
function mustGet<T extends HTMLElement>({ id, is }: { id: string; is: new () => T }): T {
  const el = document.getElementById(id);
  if (!(el instanceof is)) throw new Error(`expected #${id} to be a ${is.name}`);
  return el;
}

// For controls the page omits when the config lacks the feature: absence is
// fine, but an element of the wrong type is still a markup/code drift.
function optionalGet<T extends HTMLElement>({ id, is }: { id: string; is: new () => T }): T | null {
  const el = document.getElementById(id);
  if (el === null) return null;
  if (!(el instanceof is)) throw new Error(`expected #${id} to be a ${is.name}`);
  return el;
}

const els = {
  launchpad: mustGet({ id: 'launchpad', is: HTMLElement }),
  graphView: mustGet({ id: 'graph-view', is: HTMLElement }),
  rail: mustGet({ id: 'scope-rail', is: HTMLElement }),
  cyContainer: mustGet({ id: 'cy', is: HTMLElement }),
  tooltip: mustGet({ id: 'edge-tooltip', is: HTMLElement }),
  guardrail: mustGet({ id: 'guardrail', is: HTMLElement }),
  guardrailCount: mustGet({ id: 'guardrail-count', is: HTMLElement }),
  emptyState: mustGet({ id: 'empty-state', is: HTMLElement }),
  notFound: mustGet({ id: 'not-found', is: HTMLElement }),
  notFoundSub: mustGet({ id: 'not-found-sub', is: HTMLElement }),
  btnNotFoundSearch: mustGet({ id: 'btn-not-found-search', is: HTMLButtonElement }),
  btnNotFoundHome: mustGet({ id: 'btn-not-found-home', is: HTMLButtonElement }),
  focusBanner: mustGet({ id: 'focus-banner', is: HTMLElement }),
  detailPanel: mustGet({ id: 'detail-panel', is: HTMLElement }),
  detailContent: mustGet({ id: 'detail-content', is: HTMLElement }),
  detailClose: mustGet({ id: 'detail-close', is: HTMLButtonElement }),
  headerSearch: mustGet({ id: 'search', is: HTMLInputElement }),
  headerSearchResults: mustGet({ id: 'search-results', is: HTMLUListElement }),
  heroSearch: mustGet({ id: 'hero-search', is: HTMLInputElement }),
  heroSearchResults: mustGet({ id: 'hero-search-results', is: HTMLUListElement }),
  heroSearchHint: mustGet({ id: 'hero-search-hint', is: HTMLElement }),
  blastLeaderboard: mustGet({ id: 'blast-leaderboard', is: HTMLElement }),
  blastTable: mustGet({ id: 'blast-table', is: HTMLElement }),
  tableView: mustGet({ id: 'table-view', is: HTMLElement }),
  rendererToggle: mustGet({ id: 'renderer-toggle', is: HTMLElement }),
  btnViewTable: mustGet({ id: 'btn-view-table', is: HTMLButtonElement }),
  btnViewGraph: mustGet({ id: 'btn-view-graph', is: HTMLButtonElement }),
  // Absent when the config has no flow block.
  btnViewFlow: optionalGet({ id: 'btn-view-flow', is: HTMLButtonElement }),
  flowView: optionalGet({ id: 'flow-view', is: HTMLElement }),
  // Absent when no link facet value is marked for review.
  linksView: optionalGet({ id: 'links-view', is: HTMLElement }),
  reviewChip: optionalGet({ id: 'review-chip', is: HTMLButtonElement }),
  btnStart: mustGet({ id: 'btn-start', is: HTMLButtonElement }),
  brandHome: mustGet({ id: 'brand-home', is: HTMLButtonElement }),
  viewOptions: mustGet({ id: 'view-options', is: HTMLElement }),
  viewOptionsBtn: mustGet({ id: 'view-options-btn', is: HTMLButtonElement }),
  viewOptionsMenu: mustGet({ id: 'view-options-menu', is: HTMLElement }),
  btnDagre: mustGet({ id: 'btn-dagre', is: HTMLButtonElement }),
  btnCose: mustGet({ id: 'btn-cose', is: HTMLButtonElement }),
  btnFit: mustGet({ id: 'btn-fit', is: HTMLButtonElement }),
  hideIsolated: mustGet({ id: 'hide-isolated', is: HTMLInputElement }),
  // Absent when no entity has a repository to group by.
  groupByRepo: optionalGet({ id: 'group-by-repo', is: HTMLInputElement }),
  // Absent when the config defines no overlay.
  showDeprecationEffects: optionalGet({ id: 'show-deprecation-effects', is: HTMLInputElement }),
  btnRenderAnyway: mustGet({ id: 'btn-render-anyway', is: HTMLButtonElement }),
  btnGuardrailSearch: mustGet({ id: 'btn-guardrail-search', is: HTMLButtonElement }),
  // Absent when the config defines no legend.
  tierLegendBtn: optionalGet({ id: 'tier-legend-btn', is: HTMLButtonElement }),
  tierLegendPopover: optionalGet({ id: 'tier-legend-popover', is: HTMLElement }),
  // Absent when the config defines no notes.
  notesBtn: optionalGet({ id: 'data-notes-btn', is: HTMLButtonElement }),
  notesPopover: optionalGet({ id: 'data-notes-popover', is: HTMLElement })
};

// ── Canvas + inspector ───────────────────────────────────────────────────────

const canvas = createCanvas({
  container: els.cyContainer,
  tooltip: els.tooltip,
  onNodeTap: ({ id, label }) => {
    focusEntity({ id, label });
  },
  onBackgroundTap: () => {
    // Deselect: close the inspect panel, keep the focus view.
    if (state.inspectOpen) {
      state.inspectOpen = false;
      replaceHistory();
      render();
    }
  }
});

// The "show" affordance shared by the inspect panel's section notices and the
// focus banner's hidden-neighbors badge: enable exactly the rail rows
// responsible for hiding each item (type row, domain rows, edge kind), so the
// canvas reconciles with full-registry truth instead of just dismissing the
// mismatch.
function revealHidden(hidden: HiddenConnection[]): void {
  for (const { id, kind } of hidden) {
    if (state.scope.edges[kind] === false) state.scope.edges[kind] = true;
    const cls = entityClass(id);
    if (cls && !state.scope.types[cls]) state.scope.types[cls] = true;
    const domains = entityDomains(id);
    if (domains.length > 0 && domains.every((d) => !state.scope.domains[d])) {
      for (const d of domains) state.scope.domains[d] = true;
    }
    // The facet and flag dimensions can hide a neighbour too — reveal also
    // re-enables the row responsible, so a one-click "show" reconciles every
    // dimension, not just type/domain/edge-kind.
    const entity = entityById(id);
    if (entity) {
      for (const [facet, value] of Object.entries(entity.facets)) {
        const rows = state.scope.facets[facet];
        if (rows && rows[value] === false) rows[value] = true;
      }
      for (const item of dashboardConfig().flags?.items ?? []) {
        if (entity.facets[item.facet] !== undefined && state.scope.flags[item.key] === false) {
          state.scope.flags[item.key] = true;
        }
      }
    }
  }
  replaceHistory();
  render();
}

const inspector = createInspector({
  panel: els.detailPanel,
  content: els.detailContent,
  closeBtn: els.detailClose,
  onNavigate: ({ id, label }) => {
    focusEntity({ id, label });
  },
  onClose: () => {
    state.inspectOpen = false;
    replaceHistory();
    render();
  },
  onRevealHidden: revealHidden
});

// ── Table renderers ──────────────────────────────────────────────────────────
// The scoped table is the canvas's sibling: same computed view, inventory
// rendering. The blast leaderboard is its launchpad variant, ranking the
// whole registry by transitive runtime dependents.

const tableView = createTableView({
  container: els.tableView,
  onFocusEntity: ({ id, label }) => {
    focusEntity({ id, label });
  }
});

// ── Flow renderer and link table (both absent unless the config opts in) ─────

const flowView = els.flowView
  ? createFlowView({
      container: els.flowView,
      onFocusEntity: ({ id, label }) => {
        focusEntity({ id, label });
      },
      onShape: (shape) => {
        state.flowShape = shape;
        replaceHistory();
        render();
      },
      onDetails: () => {
        state.inspectOpen = !state.inspectOpen;
        replaceHistory();
        render();
      }
    })
  : null;

const linksView = els.linksView
  ? createLinksView({
      container: els.linksView,
      onFocusEntity: ({ id, label }) => {
        focusEntity({ id, label });
      },
      onClose: () => {
        state.linksOpen = false;
        replaceHistory();
        render();
      }
    })
  : null;

// The links the review chip last counted, which the link table lists.
let reviewEdges: Edge[] = [];

els.reviewChip?.addEventListener('click', () => {
  state.linksOpen = true;
  pushHistory();
  render();
});

let blastTableReady = false;
function showBlastLeaderboard(): void {
  if (!blastTableReady) {
    const blastTable = createTableView({
      container: els.blastTable,
      variant: 'blast',
      // The config's leaderboard sort leads, blast breaks ties (see compareRows):
      // this is the fix for the documented anti-correlation — a top-tier entity
      // with blast-0 leads the board instead of being buried beneath high-blast
      // shared libraries.
      defaultSort: dashboardConfig().launchpad.leaderboard?.sort ?? { key: 'blast', dir: 'desc' },
      onFocusEntity: ({ id, label }) => {
        // Same transition as picking the entity in the primed hero search.
        const lens = pendingLens;
        pendingLens = null;
        els.heroSearchHint.hidden = true;
        focusEntity({ id, label, topLevel: true, lens, freshScope: true });
      }
    });
    // Include every entity that has blast radius OR a leaderboard facet value:
    // the facet rescues the high-criticality, low-blast entities that a
    // pure-blast filter would drop entirely.
    const board = dashboardConfig().launchpad.leaderboard;
    const onBoard = new Set(
      dashboardModel()
        .entities.filter((entity) => {
          if (transitiveRuntimeDependents(entity.id) > 0) return true;
          const value = board ? entity.facets[board.facet] : undefined;
          return value !== undefined && board !== undefined && board.values.includes(value);
        })
        .map((entity) => entity.id)
    );
    blastTable.render({ entityIds: onBoard });
    blastTableReady = true;
  }
  els.blastLeaderboard.hidden = false;
}

// Tracks whether the last canvas render used group-by-repo — flipping it
// changes the compound-node structure, which needs a full re-init.
let lastRenderedGroupByRepo: boolean | null = null;

// ── Transitions ──────────────────────────────────────────────────────────────

function focusEntity({
  id,
  label,
  topLevel = false,
  lens = null,
  freshScope = false
}: {
  id: string;
  label: string;
  topLevel?: boolean;
  lens?: string | null;
  // Launchpad entries are fresh intent: reset the rail to its default state
  // so scope left over from an earlier graph session can't silently filter
  // the new focus view. In-graph navigation keeps the current rail state.
  freshScope?: boolean;
}): void {
  if (state.view === 'graph' && id === state.focusId && !state.linksOpen) {
    // Re-selecting the focused entity just reopens the panel.
    if (!state.inspectOpen) {
      state.inspectOpen = true;
      replaceHistory();
      render();
    }
    return;
  }

  // A focus picked from inside the flow renderer stays in it; one picked from
  // the table, the canvas or the launchpad opens as the graph.
  state.focusRenderer = !topLevel && usingFlow() ? 'flow' : 'graph';
  state.flowShape = 'auto';
  state.linksOpen = false;

  if (topLevel) {
    // Search / browse — a fresh entry point, not a drilldown.
    state.focusHistory = [];
  } else if (state.focusId && state.focusLabel) {
    // Drilldown through the graph: extend the breadcrumb path, or truncate
    // it when navigating back to an ancestor.
    const ancestorIndex = state.focusHistory.findIndex((h) => h.id === id);
    if (ancestorIndex !== -1) {
      state.focusHistory = state.focusHistory.slice(0, ancestorIndex);
    } else {
      state.focusHistory.push({ id: state.focusId, label: state.focusLabel });
    }
  }

  // Entering focus from a scoped view: remember the scoped layout preference
  // and default the focused view to hierarchical (dagre) — the 1-hop
  // neighbourhood is a directed tree and LR rank order makes consumer→provider
  // reading obvious. The user can still override via view options.
  if (state.focusId === null) {
    if (state.view === 'graph') state.scopedLayout = state.layout;
    state.layout = dashboardConfig().view?.focusLayout ?? 'dagre';
  }

  if (freshScope) state.scope = defaultScope();
  if (lens) applyLens({ scope: state.scope, lens });

  state.notFoundId = null;
  state.view = 'graph';
  state.focusId = id;
  state.focusLabel = label;
  // The flow lanes need the panel's width, so there the panel waits to be asked
  // for (the focus box or the Details button); a graph focus opens it at once.
  state.inspectOpen = !focusUsesFlow();
  state.renderAnyway = false;
  pushHistory();
  render();
}

function enterScopedView({
  lens = null,
  domain = null,
  facetValue = null,
  tableSort,
  renderer = 'table'
}: {
  renderer?: ScopedRenderer;
  lens?: string | null;
  domain?: string | null;
  // A single-value entry point (the launchpad's facet tiles): turn on only this
  // value of the facet, exactly as `domain` turns on only one domain. Composes
  // with the single-domain path — never both at once from the launchpad.
  facetValue?: { facet: string; value: string } | null;
  // Initial table ordering for this entry point (e.g. Ops groups infra by
  // resource type via the Category column). Defaults to name ascending.
  tableSort?: TableSort;
}): void {
  // The user took a different route than the primed-search card suggested —
  // drop the pending lens so it can't silently apply to a later search.
  pendingLens = null;
  els.heroSearchHint.hidden = true;
  els.blastLeaderboard.hidden = true;
  state.notFoundId = null;
  state.view = 'graph';
  state.focusId = null;
  state.focusLabel = null;
  state.focusHistory = [];
  state.inspectOpen = false;
  state.renderAnyway = false;
  state.linksOpen = false;
  state.flowShape = 'auto';
  // Every scoped entry point lands on the inventory table unless it names its
  // own renderer; the Table | Graph toggle (history-tracked) switches on demand.
  state.scopedRenderer = renderer;
  state.scope = defaultScope();
  if (lens) applyLens({ scope: state.scope, lens });
  if (domain) {
    for (const d of domainKeys()) state.scope.domains[d] = d === domain;
  }
  if (facetValue) {
    const row = state.scope.facets[facetValue.facet];
    if (row) for (const k of Object.keys(row)) row[k] = k === facetValue.value;
  }
  state.layout = state.scopedLayout;
  tableView.reset(tableSort ? { sort: tableSort } : {});
  pushHistory();
  render();
}

function clearFocus(): void {
  // Leaving a flow focus returns to the unfocused flow view, not to a table the
  // user never asked for.
  if (focusUsesFlow()) state.scopedRenderer = 'flow';
  state.linksOpen = false;
  state.flowShape = 'auto';
  state.focusId = null;
  state.focusLabel = null;
  state.focusHistory = [];
  state.inspectOpen = false;
  state.layout = state.scopedLayout;
  pushHistory();
  render();
}

function goToLaunchpad(): void {
  if (state.view === 'launchpad' && state.notFoundId === null) return;
  state.notFoundId = null;
  state.view = 'launchpad';
  state.focusId = null;
  state.focusLabel = null;
  state.focusHistory = [];
  state.inspectOpen = false;
  state.linksOpen = false;
  pushHistory();
  render();
}

// Switch a focus view between the graph canvas and the flow renderer. A real
// view transition, so Back walks across it.
function setFocusRenderer(renderer: 'graph' | 'flow'): void {
  if (state.focusId === null || state.focusRenderer === renderer) return;
  state.focusRenderer = renderer;
  state.flowShape = 'auto';
  state.inspectOpen = renderer === 'graph';
  pushHistory();
  render();
}

// ── Rendering ────────────────────────────────────────────────────────────────

function renderFocusBanner(hiddenNeighbors: HiddenConnection[]): void {
  const banner = els.focusBanner;
  if (!state.focusId) {
    banner.hidden = true;
    return;
  }
  const backBtn =
    state.seq > 0
      ? `<button type="button" id="focus-back" class="focus-nav-btn focus-back-btn" title="Go back">←</button>`
      : '';
  const crumbs = state.focusHistory
    .map(
      (h, i) =>
        `<button type="button" class="focus-nav-btn focus-crumb" data-index="${i}">${escapeHtml(h.label)}</button>` +
        `<span class="focus-sep" aria-hidden="true">›</span>`
    )
    .join('');
  // Scope honesty on the canvas itself: if the rail hides neighbours of the
  // focused entity, the banner says so and offers the same one-click reveal
  // as the inspect panel — the graph must never silently under-draw.
  // Graph | Flow for a focus the flow renderer can draw.
  const flowOn = focusUsesFlow();
  const rendererSwitch = focusIsFlowable()
    ? `<span class="focus-renderer" role="group" aria-label="Draw this focus as a graph or as a flow">` +
      `<button type="button" id="focus-as-graph" class="focus-nav-btn${flowOn ? '' : ' is-active'}" aria-pressed="${!flowOn}">Graph</button>` +
      `<button type="button" id="focus-as-flow" class="focus-nav-btn${flowOn ? ' is-active' : ''}" aria-pressed="${flowOn}">Flow</button>` +
      `</span>`
    : '';
  const hiddenCount = new Set(hiddenNeighbors.map((h) => h.id)).size;
  const hiddenBadge =
    hiddenCount > 0
      ? `<button type="button" id="focus-hidden-reveal" class="focus-nav-btn focus-hidden-btn"
          title="Enable the scope rows that hide ${hiddenCount === 1 ? 'this neighbour' : 'these neighbours'}"
          aria-label="Show ${hiddenCount} ${hiddenCount === 1 ? 'neighbour' : 'neighbours'} hidden by current filters">+${hiddenCount} hidden by filters · show</button>`
      : '';
  banner.innerHTML =
    backBtn +
    crumbs +
    `<strong class="focus-current">${escapeHtml(state.focusLabel ?? state.focusId)}</strong>` +
    rendererSwitch +
    hiddenBadge +
    `<button type="button" id="focus-clear" class="focus-nav-btn focus-nav-btn--clear">Clear focus</button>`;
  banner.hidden = false;

  const back = banner.querySelector('#focus-back');
  // ← walks real browser history, which restores the previous snapshot.
  if (back) back.addEventListener('click', () => history.back());
  banner.querySelectorAll<HTMLButtonElement>('.focus-crumb').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = state.focusHistory[Number(btn.dataset.index)];
      if (target) focusEntity({ id: target.id, label: target.label });
    });
  });
  banner.querySelector('#focus-hidden-reveal')?.addEventListener('click', () => {
    revealHidden(hiddenNeighbors);
  });
  banner.querySelector('#focus-clear')?.addEventListener('click', clearFocus);
  banner.querySelector('#focus-as-graph')?.addEventListener('click', () => {
    setFocusRenderer('graph');
  });
  banner.querySelector('#focus-as-flow')?.addEventListener('click', () => {
    setFocusRenderer('flow');
  });
}

// config.canvas.markOutsideLinks: a focus drawn with nothing beside it, although
// the model links it to things the rail hides, says so on the canvas: which
// neighbours, and which rail row keeps each one out. Without it the focus reads
// as unconnected, and the only hint is a count in the banner.
let loneNote: HTMLElement | null = null;
let loneHidden: HiddenConnection[] = [];

function renderLoneNote({ hidden }: { hidden: HiddenConnection[] }): void {
  const show =
    dashboardConfig().canvas.markOutsideLinks === true &&
    state.focusId !== null &&
    hidden.length > 0;
  if (!show) {
    if (loneNote) loneNote.hidden = true;
    return;
  }
  if (!loneNote) {
    const created = document.createElement('div');
    created.className = 'lone-note';
    created.setAttribute('role', 'status');
    created.addEventListener('click', (evt) => {
      if (evt.target instanceof Element && evt.target.closest('[data-lone-reveal]')) {
        revealHidden(loneHidden);
      }
    });
    els.cyContainer.insertAdjacentElement('afterend', created);
    loneNote = created;
  }
  loneHidden = hidden;
  // One line per neighbour: several links to the same one share their reasons.
  const reasons = new Map<string, Set<string>>();
  for (const h of hidden) {
    const set = reasons.get(h.id) ?? new Set<string>();
    for (const reason of hiddenBy({ id: h.id, kind: h.kind, scope: state.scope })) set.add(reason);
    reasons.set(h.id, set);
  }
  // A hub can have dozens: name the first few, count the rest. "Show" brings all.
  const LISTED = 6;
  const items = [...reasons]
    .slice(0, LISTED)
    .map(([id, rows]) => {
      const info = entityInfo(id);
      const off = [...rows].map((row) => `<q>${escapeHtml(row)}</q>`).join(' and ');
      return `<li><strong>${escapeHtml(info?.label ?? id)}</strong> <span class="lone-note-type">${escapeHtml(info?.typeLabel ?? '')}</span>${off === '' ? '' : `: ${off} ${rows.size === 1 ? 'is' : 'are'} off in the rail`}</li>`;
    })
    .join('');
  const n = reasons.size;
  loneNote.innerHTML = `
    <p class="lone-note-title">${escapeHtml(state.focusLabel ?? '')} is linked to ${n === 1 ? 'one thing' : `${n} things`} this view does not draw</p>
    <ul>${items}${n > LISTED ? `<li class="lone-note-more">and ${n - LISTED} more</li>` : ''}</ul>
    <button type="button" class="focus-nav-btn focus-hidden-btn" data-lone-reveal>Show ${n === 1 ? 'it' : 'them'}</button>`;
  loneNote.hidden = false;
}

function syncViewOptions(): void {
  els.btnDagre.classList.toggle('active', state.layout === 'dagre');
  els.btnDagre.setAttribute('aria-pressed', String(state.layout === 'dagre'));
  els.btnCose.classList.toggle('active', state.layout === 'cose');
  els.btnCose.setAttribute('aria-pressed', String(state.layout === 'cose'));
  els.hideIsolated.checked = state.hideIsolated;
  if (els.groupByRepo) els.groupByRepo.checked = state.groupByRepo;
  if (els.showDeprecationEffects) els.showDeprecationEffects.checked = state.showDeprecationEffects;
}

// Whether the current view renders as the inventory table (scoped views with
// the table renderer selected). Focus views are always graph.
function usingTable(): boolean {
  return state.view === 'graph' && state.focusId === null && state.scopedRenderer === 'table';
}

function syncRendererToggle(): void {
  const scoped = state.view === 'graph' && state.focusId === null;
  els.rendererToggle.hidden = !scoped;
  const table = usingTable();
  const flow = usingFlow();
  // While the link table covers the view, no renderer button is "the one
  // showing": the table on screen is none of the three.
  const covered = state.linksOpen;
  const graph = scoped && !table && !flow;
  els.btnViewTable.classList.toggle('active', table && !covered);
  els.btnViewTable.setAttribute('aria-pressed', String(table && !covered));
  els.btnViewGraph.classList.toggle('active', graph && !covered);
  els.btnViewGraph.setAttribute('aria-pressed', String(graph && !covered));
  if (els.btnViewFlow) {
    els.btnViewFlow.classList.toggle('active', scoped && flow && !covered);
    els.btnViewFlow.setAttribute('aria-pressed', String(scoped && flow && !covered));
  }
  // The View popover holds canvas-only controls (layout, fit, hide-isolated,
  // group-by-repo) — meaningless over a table or the flow lanes, so it hides
  // with them.
  els.viewOptions.hidden = table || flow;
  if (table || flow) setMenuOpen(false);
}

const railActions = {
  onLens: (lens: string) => {
    applyLens({ scope: state.scope, lens });
    state.renderAnyway = false;
    replaceHistory();
    render();
  },
  onToggleType: ({ row, checked }: { row: string; checked: boolean }) => {
    state.scope.types[row] = checked;
    replaceHistory();
    render();
  },
  onToggleEdge: ({ kind, checked }: { kind: string; checked: boolean }) => {
    state.scope.edges[kind] = checked;
    replaceHistory();
    render();
  },
  onToggleDomain: ({ domain, checked }: { domain: string; checked: boolean }) => {
    state.scope.domains[domain] = checked;
    replaceHistory();
    render();
  },
  onToggleFacet: ({
    facet,
    value,
    checked
  }: {
    facet: string;
    value: string;
    checked: boolean;
  }) => {
    const row = state.scope.facets[facet];
    if (row) row[value] = checked;
    state.renderAnyway = false;
    replaceHistory();
    render();
  },
  onToggleEdgeFacet: ({
    facet,
    value,
    checked
  }: {
    facet: string;
    value: string;
    checked: boolean;
  }) => {
    const row = state.scope.edgeFacets[facet];
    if (row) row[value] = checked;
    state.renderAnyway = false;
    replaceHistory();
    render();
  },
  onToggleFlag: ({ flag, checked }: { flag: string; checked: boolean }) => {
    state.scope.flags[flag] = checked;
    state.renderAnyway = false;
    replaceHistory();
    render();
  },
  onEnableAllDomains: () => {
    for (const d of domainKeys()) state.scope.domains[d] = true;
    replaceHistory();
    render();
  },
  onFocusEntity: ({ id, label }: { id: string; label: string }) => {
    focusEntity({ id, label, topLevel: true });
  },
  onFocusLoop: ({ members }: { members: string[] }) => {
    const id = loopFocusId(members);
    const label = focusTargetLabel(id);
    if (label === null) return;
    // A loop drawn without the lines that make it one says nothing, so the edge
    // kinds its links use are switched on, as "show" does for a hidden neighbour.
    const inLoop = new Set(members);
    const kinds = new Set(dashboardConfig().canvas.mergeMutual?.kinds ?? []);
    for (const e of dashboardModel().edges) {
      const kind = edgeKindOf(e);
      if (!kinds.has(kind) || !inLoop.has(e.from) || !inLoop.has(e.to)) continue;
      if (state.scope.edges[kind] === false) state.scope.edges[kind] = true;
    }
    focusEntity({ id, label, topLevel: true });
  },
  onToggleSection: (section: string) => {
    state.openSections = state.openSections.includes(section)
      ? state.openSections.filter((s) => s !== section)
      : [...state.openSections, section];
    replaceHistory();
    render();
  },
  onToggleCollapse: () => {
    state.railCollapsed = !state.railCollapsed;
    replaceHistory();
    render();
    canvas.resizeAndFit();
  }
};

function render(): void {
  document.body.dataset.view = state.view;

  if (state.view === 'launchpad') {
    els.launchpad.hidden = false;
    els.graphView.hidden = true;
    els.notFound.hidden = true;
    return;
  }
  els.launchpad.hidden = true;
  els.graphView.hidden = false;
  els.heroSearchHint.hidden = true;
  els.blastLeaderboard.hidden = true;

  // Unresolved deep link: the overlay is the whole view. Everything else in the
  // graph surface (rail, canvas, table, other overlays) stays hidden so the
  // not-found message is the only thing the user can act on. The id comes
  // straight from the URL (user-controlled), so it is set via textContent — the
  // browser never parses it as HTML, which is strictly safer than interpolating
  // an escapeHtml'd string into innerHTML and is what CodeQL wants.
  if (state.notFoundId) {
    els.notFoundSub.textContent = `No entity "${state.notFoundId}" found. It may be mistyped, renamed, or removed.`;
    els.notFound.hidden = false;
    els.guardrail.hidden = true;
    els.emptyState.hidden = true;
    els.tableView.hidden = true;
    els.focusBanner.hidden = true;
    els.rendererToggle.hidden = true;
    els.viewOptions.hidden = true;
    els.cyContainer.classList.add('canvas-blocked');
    if (els.flowView) els.flowView.hidden = true;
    if (els.reviewChip) els.reviewChip.hidden = true;
    linksView?.hide();
    inspector.hide();
    return;
  }
  els.notFound.hidden = true;

  const table = usingTable();
  const flow = usingFlow();

  // Scope rail (preserve keyboard position across the re-render). The table
  // renderer is an inventory — it never drops isolated entities — so its rail
  // counts ignore the canvas-only hide-isolated option.
  const active = document.activeElement;
  const focusKey = active instanceof HTMLElement ? (active.dataset.focusKey ?? null) : null;
  renderRail({
    container: els.rail,
    state: {
      scope: state.scope,
      hideIsolated: table ? false : state.hideIsolated,
      railCollapsed: state.railCollapsed,
      openSections: state.openSections
    },
    actions: railActions
  });
  restoreRailFocus({ container: els.rail, focusKey });

  // Renderer surface: table (inventory, never guarded) or canvas (topology,
  // guarded above GUARDRAIL_LIMIT) / empty state.
  const view = computeView({
    focusId: state.focusId,
    scope: state.scope,
    hideIsolated: table ? false : state.hideIsolated
  });
  // The flow renderer draws its own emptiness and is never guarded: it is fixed
  // lanes or a table, not a canvas that drowns in nodes.
  const tooMany =
    !table && !flow && !state.focusId && !state.renderAnyway && view.nodeIds.size > GUARDRAIL_LIMIT;
  const empty = !flow && view.nodeIds.size === 0;

  els.guardrail.hidden = !tooMany;
  els.emptyState.hidden = !(empty && !tooMany);
  els.tableView.hidden = !table || empty;
  els.cyContainer.classList.toggle('canvas-blocked', tooMany || empty || table || flow);
  if (els.flowView) els.flowView.hidden = !flow;

  // The links in this view that are marked for review, for the chip.
  let inView: Edge[] = dashboardModel().edges.filter(
    (e) => view.edgeShown(e) && view.nodeIds.has(e.from) && view.nodeIds.has(e.to)
  );

  if (flow && flowView) {
    inView = flowView.render({
      focusId: state.focusId,
      scope: state.scope,
      shape: state.flowShape
    });
  } else if (table) {
    if (!empty) tableView.render({ entityIds: view.nodeIds });
  } else if (tooMany) {
    els.guardrailCount.textContent = String(view.nodeIds.size);
  } else if (!empty) {
    const inspectVisibleBefore = inspector.isVisible();
    canvas.render({
      nodeIds: view.nodeIds,
      edgeShown: view.edgeShown,
      groupByRepo: state.groupByRepo,
      layout: state.layout,
      fullInit: lastRenderedGroupByRepo !== null && lastRenderedGroupByRepo !== state.groupByRepo,
      deprecatedIds: state.showDeprecationEffects ? overlaySets().seeds : NO_IDS,
      impactedIds: state.showDeprecationEffects ? overlaySets().impacted : NO_IDS
    });
    lastRenderedGroupByRepo = state.groupByRepo;
    if (inspectVisibleBefore !== (state.inspectOpen && state.focusId !== null)) {
      canvas.resizeAndFit();
    }
  }

  // Inspect panel — only on selection; absent otherwise. The hidden-by-scope
  // reconciliation notice compares the panel's full-registry lists against
  // the same computed view the canvas just drew.
  const shouldInspect = state.focusId !== null && state.inspectOpen;
  let inspectShown = false;
  if (shouldInspect && state.focusId) {
    inspectShown = inspector.show({
      id: state.focusId,
      isHidden: (entityId) => !view.nodeIds.has(entityId)
    });
  }
  if (!inspectShown) inspector.hide();
  if (!table && !flow) canvas.resizeAndFit();

  // Review chip and the link table it opens (config-gated: both elements are
  // absent unless a link facet value is marked for review).
  const review = reviewFacet(dashboardConfig());
  reviewEdges = tooMany ? [] : inView.filter((e) => edgeNeedsReview(e));
  if (els.reviewChip && review) {
    const n = reviewEdges.length;
    els.reviewChip.hidden = n === 0 || state.linksOpen;
    els.reviewChip.textContent = `${n} ${review.facet.reviewNoun ?? ''} ${n === 1 ? 'link' : 'links'} in this view`;
    els.reviewChip.title = 'List them, with what each one rests on';
  }
  if (linksView && review) {
    if (state.linksOpen) {
      linksView.show({
        edges: reviewEdges,
        title: `Links in this view marked ${review.facet.reviewNoun ?? 'for review'}`
      });
    } else linksView.hide();
  }

  // Hidden neighbours of the focused entity — every model edge touching an
  // anchor whose other endpoint the scope excluded from the computed view.
  // Drives the focus banner's "+N hidden by filters" badge.
  const hiddenNeighbors: HiddenConnection[] = [];
  // A loop focus leaves its members' other neighbours out on purpose, so they
  // are not "hidden by filters" and no row of the rail would bring them back.
  const loopFocus = state.focusId !== null && loopMembersOf(state.focusId) !== null;
  if (state.focusId && !flow && !(loopFocus && !entityById(state.focusId))) {
    for (const e of dashboardModel().edges) {
      const other = view.anchorIds.has(e.from) ? e.to : view.anchorIds.has(e.to) ? e.from : null;
      if (!other || view.anchorIds.has(other) || view.nodeIds.has(other)) continue;
      if (!entityById(other)) continue;
      hiddenNeighbors.push({ id: other, kind: edgeKindOf(e) });
    }
  }

  renderFocusBanner(hiddenNeighbors);
  renderLoneNote({
    hidden: !flow && view.nodeIds.size === view.anchorIds.size ? hiddenNeighbors : []
  });
  syncViewOptions();
  syncRendererToggle();
}

// ── popstate: Back/Forward restore full snapshots ───────────────────────────

window.addEventListener('popstate', (evt: PopStateEvent) => {
  const parsed = SnapshotSchema.safeParse(evt.state);
  if (parsed.success) {
    restoreSnapshot(parsed.data);
  } else {
    // No snapshot (e.g. the entry the page loaded on) — fall back to the hash.
    applyRoute(parseRoute(window.location.hash));
  }
  render();
});

// ── Routing (initial load deep links) ────────────────────────────────────────
// parseRoute (route.ts) has already decoded the hash into a Route carrying the
// full scope; this applies it to app state.

function applyRoute(route: Route): void {
  state.notFoundId = null;
  state.focusId = null;
  state.focusLabel = null;
  state.focusHistory = [];
  state.inspectOpen = false;
  state.renderAnyway = false;
  state.linksOpen = route.kind !== 'launchpad' && route.links === true;
  state.focusRenderer = 'graph';
  state.flowShape = route.kind === 'launchpad' ? 'auto' : (route.flow?.shape ?? 'auto');
  state.view = 'launchpad';
  if (route.kind === 'launchpad') {
    state.scope = defaultScope();
    return;
  }
  state.scope = route.scope;
  state.hideIsolated = route.options.hideIsolated;
  state.groupByRepo = route.options.groupByRepo;
  state.showDeprecationEffects = route.options.showDeprecationEffects;
  if (route.kind === 'entity') {
    const label = focusTargetLabel(route.id);
    if (label !== null) {
      state.view = 'graph';
      state.focusId = route.id;
      state.focusLabel = label;
      state.layout = route.options.layout;
      if (route.flow) state.focusRenderer = 'flow';
      state.inspectOpen = !focusUsesFlow();
    } else {
      // Unresolved deep link: hold the not-found state instead of silently
      // falling through to the launchpad, so the user knows the id was bad.
      // The graph view hosts the overlay; render() short-circuits to it.
      state.view = 'graph';
      state.notFoundId = route.id;
    }
  } else {
    state.view = 'graph';
    state.scopedRenderer = route.renderer;
    // The link's layout is also the scoped preference, so a later Clear
    // focus returns to it rather than to the built-in default.
    state.layout = route.options.layout;
    state.scopedLayout = route.options.layout;
  }
}

// ── Wire page controls ───────────────────────────────────────────────────────

function primeHeroSearch(lens: string): void {
  pendingLens = lens;
  const searchHint = dashboardConfig().launchpad.searchHint;
  if (searchHint !== undefined) els.heroSearchHint.textContent = searchHint;
  els.heroSearchHint.hidden = false;
  // "What breaks if X breaks?" also answers itself in aggregate: the
  // blast-radius leaderboard ranks every entity by transitive runtime
  // dependents, so the user can pick the X they didn't know to search for.
  showBlastLeaderboard();
  heroSearchBox.focus();
}

const heroSearchBox = createSearchBox({
  input: els.heroSearch,
  listbox: els.heroSearchResults,
  onSelect: ({ id, label }) => {
    const lens = pendingLens;
    pendingLens = null;
    els.heroSearchHint.hidden = true;
    focusEntity({ id, label, topLevel: true, lens, freshScope: true });
  }
});

createSearchBox({
  input: els.headerSearch,
  listbox: els.headerSearchResults,
  onSelect: ({ id, label }) => {
    focusEntity({ id, label, topLevel: true });
  }
});

initLaunchpad({
  root: els.launchpad,
  actions: {
    onPrimeSearch: primeHeroSearch,
    onLensView: (lens) => {
      // A lens may name the table ordering it arrives with (e.g. an ops lens
      // sorts by Category so the infrastructure surface arrives grouped by
      // resource kind).
      const tableSort: TableSort | undefined = dashboardConfig().lenses[lens]?.tableSort;
      enterScopedView({ lens, ...(tableSort ? { tableSort } : {}) });
    },
    onCardView: (card: LaunchpadCardConfig) => {
      const tableSort: TableSort | undefined = dashboardConfig().lenses[card.lens]?.tableSort;
      enterScopedView({
        lens: card.lens,
        ...(card.renderer ? { renderer: card.renderer } : {}),
        ...(tableSort ? { tableSort } : {})
      });
    },
    onDomainView: (domain) => {
      enterScopedView({ domain });
    },
    onFacetView: (facetValue) => {
      enterScopedView({ facetValue });
    }
  }
});

els.brandHome.addEventListener('click', goToLaunchpad);
els.btnStart.addEventListener('click', goToLaunchpad);

// Table | Graph renderer toggle for scoped views. A real view transition —
// pushed into history so Back walks across table/graph just like any other
// step. renderAnyway re-arms so returning to Graph re-asks the >30-node
// question rather than remembering a stale escape hatch.
function setScopedRenderer(renderer: ScopedRenderer): void {
  if (state.focusId !== null || state.view !== 'graph') return;
  // With the link table open, the button of the view under it leads back to it.
  if (state.scopedRenderer === renderer && !state.linksOpen) return;
  state.scopedRenderer = renderer;
  state.flowShape = 'auto';
  state.linksOpen = false;
  state.renderAnyway = false;
  pushHistory();
  render();
}
els.btnViewTable.addEventListener('click', () => {
  setScopedRenderer('table');
});
els.btnViewGraph.addEventListener('click', () => {
  setScopedRenderer('graph');
});
els.btnViewFlow?.addEventListener('click', () => {
  setScopedRenderer('flow');
});

// View-options popover (layout, fit, hide-isolated, group-by-repo)
function setMenuOpen(open: boolean): void {
  els.viewOptionsMenu.hidden = !open;
  els.viewOptionsBtn.setAttribute('aria-expanded', String(open));
}
els.viewOptionsBtn.addEventListener('click', () => {
  setMenuOpen(els.viewOptionsMenu.hidden);
});
document.addEventListener('click', (evt) => {
  if (els.viewOptionsMenu.hidden) return;
  if (!(evt.target instanceof Node)) return;
  if (els.viewOptionsMenu.contains(evt.target) || els.viewOptionsBtn.contains(evt.target)) return;
  setMenuOpen(false);
});
document.addEventListener('keydown', (evt) => {
  if (evt.key === 'Escape' && !els.viewOptionsMenu.hidden) setMenuOpen(false);
});

// Legend popover — always visible (launchpad AND graph view), unlike the
// view-options menu above which is graph-only. Content is fixed (from the
// config, not app state) so it's filled once rather than on every render() call.
// Absent entirely when the config defines no legend.
const legendBtn = els.tierLegendBtn;
const legendPopover = els.tierLegendPopover;
const legend = dashboardConfig().legend;
if (legendBtn && legendPopover && legend) {
  legendPopover.innerHTML = legend.contentHTML;
  const setLegendOpen = (open: boolean): void => {
    legendPopover.hidden = !open;
    legendBtn.setAttribute('aria-expanded', String(open));
  };
  legendBtn.addEventListener('click', () => {
    setLegendOpen(legendPopover.hidden);
  });
  document.addEventListener('click', (evt) => {
    if (legendPopover.hidden) return;
    if (!(evt.target instanceof Node)) return;
    if (legendPopover.contains(evt.target) || legendBtn.contains(evt.target)) return;
    setLegendOpen(false);
  });
  document.addEventListener('keydown', (evt) => {
    if (evt.key === 'Escape' && !legendPopover.hidden) setLegendOpen(false);
  });
}

// The notes popover (config.notes): what the data does not cover, reachable from
// every view so nobody reads a picture as complete. Same behaviour as the legend.
const notesBtn = els.notesBtn;
const notesPopover = els.notesPopover;
const notes = dashboardConfig().notes;
if (notesBtn && notesPopover && notes) {
  notesPopover.innerHTML = notes.contentHTML;
  const setNotesOpen = (open: boolean): void => {
    notesPopover.hidden = !open;
    notesBtn.setAttribute('aria-expanded', String(open));
  };
  notesBtn.addEventListener('click', () => {
    setNotesOpen(notesPopover.hidden);
  });
  document.addEventListener('click', (evt) => {
    if (notesPopover.hidden) return;
    if (!(evt.target instanceof Node)) return;
    if (notesPopover.contains(evt.target) || notesBtn.contains(evt.target)) return;
    setNotesOpen(false);
  });
  document.addEventListener('keydown', (evt) => {
    if (evt.key === 'Escape' && !notesPopover.hidden) setNotesOpen(false);
  });
}

function setLayout(layout: LayoutName): void {
  state.layout = layout;
  if (state.focusId === null) state.scopedLayout = layout;
  replaceHistory();
  syncViewOptions();
  canvas.relayout(layout);
}
els.btnDagre.addEventListener('click', () => {
  setLayout('dagre');
});
els.btnCose.addEventListener('click', () => {
  setLayout('cose');
});
els.btnFit.addEventListener('click', () => {
  canvas.fit();
});
els.hideIsolated.addEventListener('change', () => {
  state.hideIsolated = els.hideIsolated.checked;
  replaceHistory();
  render();
});
els.groupByRepo?.addEventListener('change', () => {
  state.groupByRepo = els.groupByRepo?.checked ?? false;
  replaceHistory();
  render();
});
els.showDeprecationEffects?.addEventListener('change', () => {
  state.showDeprecationEffects = els.showDeprecationEffects?.checked ?? false;
  replaceHistory();
  render();
});

// Guardrail interstitial controls
els.btnRenderAnyway.addEventListener('click', () => {
  state.renderAnyway = true;
  replaceHistory();
  render();
});
els.btnGuardrailSearch.addEventListener('click', () => {
  els.headerSearch.focus();
});

// Not-found overlay: a way out, not a dead end — search for the entity the user
// meant, or return to the launchpad explicitly.
els.btnNotFoundSearch.addEventListener('click', () => {
  els.headerSearch.focus();
});
els.btnNotFoundHome.addEventListener('click', goToLaunchpad);
els.guardrail.querySelectorAll<HTMLButtonElement>('[data-guardrail-domain]').forEach((btn) => {
  btn.addEventListener('click', () => {
    const domain = domainKeys().find((d) => d === btn.dataset.guardrailDomain);
    if (!domain) return;
    for (const d of domainKeys()) state.scope.domains[d] = d === domain;
    state.renderAnyway = false;
    replaceHistory();
    render();
  });
});

// ── Go ───────────────────────────────────────────────────────────────────────

applyRoute(parseRoute(window.location.hash));
replaceHistory();
render();
if (state.view === 'launchpad') heroSearchBox.focus();
