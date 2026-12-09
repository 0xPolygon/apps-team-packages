// The dashboard's interaction model: FOCUS / SCOPE / INSPECT.
//
// - FOCUS   — which entity the canvas is centred on (1-hop neighbourhood).
// - SCOPE   — which classes of entities and edge kinds are eligible to render.
//             Owned exclusively by the scope rail; this module defines the
//             lens macros that set it and the view computation.
// - INSPECT — truth about the selection, built from the FULL model
//             (inspect.ts); scope never hides a relationship from the panel.
//
// computeView() is the single function that turns (focus, scope, options)
// into the set of entity IDs the canvas may draw. Everything the rail
// displays (row counts) and the guardrail decides (node count) derives from
// the same logic, so the rail is always the visible truth of the canvas.

import type { DashboardModel, Edge } from '../model.ts';

import {
  dashboardConfig,
  dashboardModel,
  domainKeys,
  edgeKindConfig,
  edgeKindOf,
  isPrototypeKey,
  railEdgeFacets,
  scopeFacets,
  toggleEdgeKinds,
  typeRowKeys
} from '../config.ts';
import { groupIdOf, loopMembersOf, modelIndex } from '../model.ts';
import { entityById } from './data.ts';
import { mutualPairs, rings } from './loops.ts';

// Any scoped (non-focused) view that would draw more than this many nodes
// shows the guardrail interstitial instead of rendering, because a graph that
// large answers no question. The default lets a modest view render directly
// while a whole-model view asks for narrower intent first; a site whose views
// are larger or smaller sets config.view.guardrailLimit. Focus views are
// exempt: the user already named an exact entity.
export const DEFAULT_GUARDRAIL_LIMIT = 30;

export function guardrailLimit(): number {
  return dashboardConfig().view?.guardrailLimit ?? DEFAULT_GUARDRAIL_LIMIT;
}

// ── Canvas layout ─────────────────────────────────────────────────────────────
// Named here, not in graph.ts, so the URL codec (route.ts) and its Node-run
// tests can reference the layout union without pulling the cytoscape canvas —
// and its DOM globals — into a Node type program.
export type LayoutName = 'dagre' | 'cose';

// Map an entity ID to its scope-row key (its kind), or null for unknown IDs.
export function entityClass(id: string): string | null {
  return entityById(id)?.kind ?? null;
}

export function entityDomains(id: string): readonly string[] {
  return entityById(id)?.domains ?? [];
}

// ── Scope state ───────────────────────────────────────────────────────────────

export interface Scope {
  // One row per kind.
  types: Record<string, boolean>;
  // One toggle per toggleable edge kind.
  edges: Record<string, boolean>;
  domains: Record<string, boolean>;
  // Facet id to value to visible. Each facet is a first-class scope dimension,
  // composing with types/domains exactly like every other rail section. An
  // entity without a value for a facet is never excluded by it, mirroring how
  // no-domain entities behave under a domain restriction.
  facets: Record<string, Record<string, boolean>>;
  // Independent has-it/doesn't-have-it booleans (config.flags): unchecking one
  // hides the entities carrying that marker; unmarked entities are never
  // excluded by this dimension.
  flags: Record<string, boolean>;
  // Edge facet id to value to visible (config.edgeFacets[].rail): a dimension of
  // the LINKS, not the entities. A link carrying an unchecked value is drawn
  // nowhere; a link without a value is never excluded. Empty for a config with
  // no rail edge facet.
  edgeFacets: Record<string, Record<string, boolean>>;
}

// ── Lens macros ───────────────────────────────────────────────────────────────
// A lens is nothing more than a named preset of rail state. Clicking one
// visibly checks/unchecks the rows; manually tweaking a row simply stops the
// preset from matching — there is no hidden "modified" bookkeeping, the rail
// state is always the truth.
//
// Domain chips are deliberately NOT part of a lens: lenses answer "what kinds
// of things", domains answer "whose things" — the two compose.

function facetDefaults(): Scope['facets'] {
  return Object.fromEntries(
    scopeFacets().map((f) => [
      f.id,
      Object.fromEntries(f.values.map((v) => [v.key, v.defaultVisible ?? true]))
    ])
  );
}

function flagKeys(): string[] {
  return (dashboardConfig().flags?.items ?? []).map((i) => i.key);
}

// Default scope for plain focus entry (search, browse): each kind's own default
// visibility, every domain on, each facet value at its default, every flag on
// (the toggles exist to narrow, never to pre-hide).
export function defaultScope(): Scope {
  return {
    types: Object.fromEntries(dashboardConfig().kinds.map((k) => [k.key, k.defaultVisible])),
    edges: Object.fromEntries(toggleEdgeKinds().map((k) => [k.key, k.defaultOn ?? false])),
    domains: Object.fromEntries(domainKeys().map((d) => [d, true])),
    facets: facetDefaults(),
    flags: Object.fromEntries(flagKeys().map((k) => [k, true])),
    // Every value on: a filter exists to narrow, never to pre-hide, and the
    // weakest links are the ones a reviewer most needs to see.
    edgeFacets: Object.fromEntries(
      railEdgeFacets().map((f) => [f.id, Object.fromEntries(f.values.map((v) => [v.key, true]))])
    )
  };
}

export function applyLens({ scope, lens }: { scope: Scope; lens: string }): void {
  const config = dashboardConfig();
  const def = config.lenses[lens];
  if (!def) return;
  const defaults = defaultScope();
  for (const k of typeRowKeys()) scope.types[k] = def.types.includes(k);
  for (const k of toggleEdgeKinds()) {
    scope.edges[k.key] = def.edges?.[k.key] ?? defaults.edges[k.key] ?? false;
  }
  for (const facet of scopeFacets()) {
    if (isPrototypeKey(facet.id)) continue;
    const admitted = def.facets?.[facet.id];
    const row = (scope.facets[facet.id] ??= {});
    for (const v of facet.values) {
      if (isPrototypeKey(v.key)) continue;
      row[v.key] = admitted
        ? admitted.includes(v.key)
        : (defaults.facets[facet.id]?.[v.key] ?? true);
    }
  }
  for (const k of flagKeys()) scope.flags[k] = def.flags?.[k] ?? true;
}

// Which lens (if any) the current rail state exactly matches. Drives the
// macro-button highlight — a manual row tweak deselects it automatically.
export function activeLens(scope: Scope): string | null {
  const config = dashboardConfig();
  for (const key of config.lensOrder) {
    const probe = defaultScope();
    applyLens({ scope: probe, lens: key });
    const typesMatch = typeRowKeys().every((k) => scope.types[k] === probe.types[k]);
    const edgesMatch = toggleEdgeKinds().every((k) => scope.edges[k.key] === probe.edges[k.key]);
    const facetsMatch = scopeFacets().every((f) =>
      f.values.every((v) => scope.facets[f.id]?.[v.key] === probe.facets[f.id]?.[v.key])
    );
    const flagsMatch = flagKeys().every((k) => scope.flags[k] === probe.flags[k]);
    if (typesMatch && edgesMatch && facetsMatch && flagsMatch) return key;
  }
  return null;
}

// ── View computation ──────────────────────────────────────────────────────────

// Whether the rail's edge-facet rows admit the link, whatever its kind. The flow
// renderer applies this alone (it reads its own edge kinds, not the rail's
// toggles), so one filter means the same thing in every view.
export function edgeFacetsAdmit({ edge, scope }: { edge: Edge; scope: Scope }): boolean {
  for (const facet of railEdgeFacets()) {
    const value = edge.facets?.[facet.id];
    if (value !== undefined && scope.edgeFacets[facet.id]?.[value] === false) return false;
  }
  return true;
}

function edgeEligible({ edge, scope }: { edge: Edge; scope: Scope }): boolean {
  if (!edgeFacetsAdmit({ edge, scope })) return false;
  const kind = edgeKindOf(edge);
  const config = edgeKindConfig(kind);
  if (!config || config.always) return true;
  return scope.edges[kind] ?? true;
}

function domainsAllOn(scope: Scope): boolean {
  return domainKeys().every((d) => scope.domains[d]);
}

// Whether the facet + flag dimensions admit this entity. Both are per-entity
// restrictions (like domains, unlike the type rows which the focus view
// handles separately): an entity carrying a facet value whose row is unchecked
// is excluded, as is one carrying a flag whose toggle is off. Entities a
// dimension does not apply to are never excluded by it.
function dimensionsAdmit({ id, scope }: { id: string; scope: Scope }): boolean {
  const entity = entityById(id);
  if (!entity) return true;
  for (const facet of scopeFacets()) {
    const value = entity.facets[facet.id];
    if (value !== undefined && scope.facets[facet.id]?.[value] === false) return false;
  }
  for (const item of dashboardConfig().flags?.items ?? []) {
    if (entity.facets[item.facet] !== undefined && scope.flags[item.key] === false) return false;
  }
  return true;
}

export interface ViewInput {
  focusId: string | null;
  scope: Scope;
  hideIsolated: boolean;
}

export interface ComputedView {
  nodeIds: Set<string>;
  edgeShown: (e: Edge) => boolean;
  anchorIds: Set<string>;
}

export function computeView({ focusId, scope, hideIsolated }: ViewInput): ComputedView {
  const model = dashboardModel();
  const index = modelIndex(model);
  const edgeShown = (edge: Edge) => edgeEligible({ edge, scope });
  const nodeIds = new Set<string>();
  const anchorIds = new Set<string>();

  if (focusId) {
    // ── Focus view: anchors + their 1-hop neighbours ──────────────────────
    // Anchors are exempt from scope — the user explicitly navigated to them.
    // Neighbours respect the rail: hidden classes/domains/edge-kinds stay out.
    const groupId = groupIdOf(focusId);
    // An entity id wins, so an id that merely looks like a loop still resolves.
    const loop = index.byId.has(focusId) ? null : loopMembersOf(focusId);
    if (groupId !== null) {
      for (const member of index.groups.get(groupId) ?? []) anchorIds.add(member.id);
    } else if (index.byId.has(focusId)) {
      anchorIds.add(focusId);
    } else if (loop) {
      for (const member of loop) if (index.byId.has(member)) anchorIds.add(member);
    }

    for (const a of anchorIds) nodeIds.add(a);
    // A loop focus draws its members and the links among them, nothing else:
    // the neighbours of two or more hubs would bury the loop they were asked for.
    if (!loop) {
      for (const e of model.edges) {
        if (!edgeShown(e)) continue;
        if (anchorIds.has(e.from)) nodeIds.add(e.to);
        if (anchorIds.has(e.to)) nodeIds.add(e.from);
      }
    }

    for (const id of [...nodeIds]) {
      if (!index.byId.has(id)) {
        nodeIds.delete(id);
        continue;
      }
      if (anchorIds.has(id)) continue;
      const cls = entityClass(id);
      if (cls && !scope.types[cls]) {
        nodeIds.delete(id);
        continue;
      }
      if (!dimensionsAdmit({ id, scope })) {
        nodeIds.delete(id);
        continue;
      }
      const domains = entityDomains(id);
      if (domains.length > 0 && domains.every((d) => !scope.domains[d])) {
        nodeIds.delete(id);
      }
    }
  } else {
    // ── Scoped view: every entity whose class + domain the rail admits ────
    const connected = new Set<string>();
    if (hideIsolated) {
      for (const e of model.edges) {
        if (!edgeShown(e)) continue;
        connected.add(e.from);
        connected.add(e.to);
      }
    }

    for (const id of index.ids) {
      const cls = entityClass(id);
      if (!cls || !scope.types[cls]) continue;
      if (!dimensionsAdmit({ id, scope })) continue;
      const domains = entityDomains(id);
      if (domains.length > 0 && domains.every((d) => !scope.domains[d])) continue;
      if (hideIsolated && !connected.has(id)) continue;
      nodeIds.add(id);
    }

    // Domain-restricted views: entities that carry no domains (shared
    // building blocks, typically) are only meaningful when something in the
    // selected domains actually uses them — otherwise every domain view would
    // drag in every unassigned entity. With all domains on, they stay unconditionally.
    if (!domainsAllOn(scope)) {
      const domainAnchored = new Set([...nodeIds].filter((id) => entityDomains(id).length > 0));
      for (const id of [...nodeIds]) {
        if (domainAnchored.has(id)) continue;
        let linked = false;
        for (const e of model.edges) {
          if (!edgeShown(e)) continue;
          if (
            (e.from === id && domainAnchored.has(e.to)) ||
            (e.to === id && domainAnchored.has(e.from))
          ) {
            linked = true;
            break;
          }
        }
        if (!linked) nodeIds.delete(id);
      }
    }
  }

  return { nodeIds, edgeShown, anchorIds };
}

// The rail rows that keep one neighbour of the focus off the canvas, in the
// rail's own words, so a view can say why a link it knows about is not drawn
// instead of leaving the focus looking unconnected. `kind` is the kind of the
// edge that links the neighbour.
export function hiddenBy({
  id,
  kind,
  scope
}: {
  id: string;
  kind: string;
  scope: Scope;
}): string[] {
  const config = dashboardConfig();
  const reasons: string[] = [];
  if (scope.edges[kind] === false) {
    reasons.push(`Edges: ${edgeKindConfig(kind)?.label ?? kind}`);
  }
  const entity = entityById(id);
  if (!entity) return reasons;
  if (scope.types[entity.kind] === false) {
    reasons.push(config.kinds.find((k) => k.key === entity.kind)?.label ?? entity.kind);
  }
  if (entity.domains.length > 0 && entity.domains.every((d) => !scope.domains[d])) {
    const labels = entity.domains.map(
      (d) => dashboardModel().domains.find((domain) => domain.id === d)?.label ?? d
    );
    reasons.push(`Domains: ${labels.join(', ')}`);
  }
  for (const facet of scopeFacets()) {
    const value = entity.facets[facet.id];
    if (value !== undefined && scope.facets[facet.id]?.[value] === false) {
      reasons.push(
        `${facet.rail.title}: ${facet.values.find((v) => v.key === value)?.label ?? value}`
      );
    }
  }
  for (const item of config.flags?.items ?? []) {
    if (entity.facets[item.facet] !== undefined && scope.flags[item.key] === false) {
      reasons.push(`${config.flags?.title ?? 'Flags'}: ${item.label}`);
    }
  }
  return reasons;
}

function cloneScope(scope: Scope): Scope {
  return {
    types: { ...scope.types },
    edges: { ...scope.edges },
    domains: { ...scope.domains },
    facets: Object.fromEntries(Object.entries(scope.facets).map(([k, v]) => [k, { ...v }])),
    flags: { ...scope.flags },
    edgeFacets: Object.fromEntries(Object.entries(scope.edgeFacets).map(([k, v]) => [k, { ...v }]))
  };
}

// Entities the current domain/edge selection admits, with every type row
// forced on. The rail's per-row counts and browse lists share this so both
// stay consistent with what the renderers would actually show if the row were
// checked — including the rule that no-domain entities only count under a
// domain restriction when something in the selected domains actually uses
// them. Counting them unconditionally would make a rail count disagree with
// what the canvas draws for the same selection.
export function eligibleEntityIds({
  scope,
  hideIsolated
}: {
  scope: Scope;
  hideIsolated: boolean;
}): Set<string> {
  // Type-row counts must honour the active facet/flag selection (just like the
  // domain selection) so the rail stays the visible truth of the canvas: with a
  // facet filtered to one value, each type row counts only entities carrying it.
  const probe = cloneScope(scope);
  probe.types = Object.fromEntries(typeRowKeys().map((k) => [k, true]));
  return computeView({ focusId: null, scope: probe, hideIsolated }).nodeIds;
}

// Per-row live counts for the rail: how many entities of each class would be
// eligible under the current domain selection (independent of the row's own
// checkbox, so an unchecked row still shows what it is hiding).
export function rowCounts({
  scope,
  hideIsolated
}: {
  scope: Scope;
  hideIsolated: boolean;
}): Record<string, number> {
  const counts: Record<string, number> = Object.fromEntries(typeRowKeys().map((k) => [k, 0]));
  for (const id of eligibleEntityIds({ scope, hideIsolated })) {
    const cls = entityClass(id);
    if (cls) counts[cls] = (counts[cls] ?? 0) + 1;
  }
  return counts;
}

// Per-value counts for one facet's rail section — how many entities of each
// value the current scope admits with that facet's own rows forced on (so an
// unchecked value still shows what it hides). Built from the same eligibility
// path as rowCounts so the count is what the canvas/table would actually draw
// if the row were checked.
export function facetCounts({
  scope,
  hideIsolated,
  facet
}: {
  scope: Scope;
  hideIsolated: boolean;
  facet: string;
}): Record<string, number> {
  const config = scopeFacets().find((f) => f.id === facet);
  const counts: Record<string, number> = Object.fromEntries(
    (config?.values ?? []).map((v) => [v.key, 0])
  );
  const probe = cloneScope(scope);
  probe.facets[facet] = Object.fromEntries((config?.values ?? []).map((v) => [v.key, true]));
  for (const id of eligibleEntityIds({ scope: probe, hideIsolated })) {
    const value = entityById(id)?.facets[facet];
    if (value !== undefined) counts[value] = (counts[value] ?? 0) + 1;
  }
  return counts;
}

// Per-flag counts — how many entities carrying each marker the current scope
// admits, with the flag toggles themselves forced on so an unchecked toggle
// still reports what it hides. Same eligibility path as the facet counts.
export function flagCounts({
  scope,
  hideIsolated
}: {
  scope: Scope;
  hideIsolated: boolean;
}): Record<string, number> {
  const items = dashboardConfig().flags?.items ?? [];
  const counts: Record<string, number> = Object.fromEntries(items.map((i) => [i.key, 0]));
  const probe = cloneScope(scope);
  probe.flags = Object.fromEntries(items.map((i) => [i.key, true]));
  for (const id of eligibleEntityIds({ scope: probe, hideIsolated })) {
    const entity = entityById(id);
    if (!entity) continue;
    for (const item of items) {
      if (entity.facets[item.facet] !== undefined) counts[item.key] = (counts[item.key] ?? 0) + 1;
    }
  }
  return counts;
}

// ── Connection metrics ────────────────────────────────────────────────────────
// Direct counts drive the table renderer's Connections column; the transitive
// closure drives the blast-radius leaderboard. Both consider only edge kinds
// marked blastRadius, so a kind the config does not count as breakage never
// inflates them. The model is immutable for the page's lifetime and small, so
// each map is computed once per model on first use and cached.

export interface RuntimeConnections {
  dependents: number;
  dependencies: number;
}

function isBlastEdge(edge: Edge): boolean {
  return edgeKindConfig(edgeKindOf(edge))?.blastRadius === true;
}

interface ModelMetrics {
  direct: Map<string, RuntimeConnections>;
  consumersOf: Map<string, string[]>;
  transitive: Map<string, number>;
}

const metricsCache = new WeakMap<DashboardModel, ModelMetrics>();

function metrics(): ModelMetrics {
  const model = dashboardModel();
  const cached = metricsCache.get(model);
  if (cached) return cached;
  const direct = new Map<string, RuntimeConnections>();
  const entry = (id: string): RuntimeConnections => {
    let c = direct.get(id);
    if (!c) {
      c = { dependents: 0, dependencies: 0 };
      direct.set(id, c);
    }
    return c;
  };
  // Reverse adjacency over blast edges: provider → direct consumers. Shared by
  // every transitive-blast-radius computation below (the per-entity leaderboard
  // count AND the overlay impact set) so the O(E) build happens once.
  const consumersOf = new Map<string, string[]>();
  for (const e of model.edges) {
    if (!isBlastEdge(e)) continue;
    entry(e.from).dependencies += 1;
    entry(e.to).dependents += 1;
    const list = consumersOf.get(e.to) ?? [];
    list.push(e.from);
    consumersOf.set(e.to, list);
  }
  const built: ModelMetrics = { direct, consumersOf, transitive: new Map() };
  metricsCache.set(model, built);
  return built;
}

// Direct blast-edge counts for one entity: how many things it uses, and how
// many things use it.
export function runtimeConnections(id: string): RuntimeConnections {
  return metrics().direct.get(id) ?? { dependents: 0, dependencies: 0 };
}

// BFS from a seed set across reversed blast edges — everything reached breaks
// (directly or through intermediaries) if every seed breaks. Excludes the seeds
// themselves from the returned set (matching the "blast radius" semantics
// transitiveRuntimeDependents already uses for a single id).
export function transitiveRuntimeDependentsOf(seedIds: Iterable<string>): Set<string> {
  const adjacency = metrics().consumersOf;
  const seeds = [...seedIds];
  const seen = new Set<string>(seeds);
  const queue = [...seeds];
  for (let i = 0; i < queue.length; i += 1) {
    const cur = queue[i];
    if (cur === undefined) break;
    for (const consumer of adjacency.get(cur) ?? []) {
      if (!seen.has(consumer)) {
        seen.add(consumer);
        queue.push(consumer);
      }
    }
  }
  for (const seed of seeds) seen.delete(seed);
  return seen;
}

// Transitive blast radius: the number of distinct entities that break
// (directly or through any chain of blast edges) if this entity breaks.
export function transitiveRuntimeDependents(id: string): number {
  const { transitive } = metrics();
  let count = transitive.get(id);
  if (count === undefined) {
    count = transitiveRuntimeDependentsOf([id]).size;
    transitive.set(id, count);
  }
  return count;
}

// Model-wide edge-kind counts (constant — shown next to the edge rows).
export function edgeKindCounts(): Record<string, number> {
  const counts: Record<string, number> = Object.fromEntries(
    dashboardConfig().edgeKinds.map((k) => [k.key, 0])
  );
  for (const e of dashboardModel().edges) {
    const kind = edgeKindOf(e);
    counts[kind] = (counts[kind] ?? 0) + 1;
  }
  return counts;
}

// Model-wide link counts per value of one edge facet (constant, like the edge-kind
// counts): how many links each rail row governs.
export function edgeFacetCounts(facet: string): Record<string, number> {
  const config = railEdgeFacets().find((f) => f.id === facet);
  const counts: Record<string, number> = Object.fromEntries(
    (config?.values ?? []).map((v) => [v.key, 0])
  );
  for (const e of dashboardModel().edges) {
    const value = e.facets?.[facet];
    if (value !== undefined) counts[value] = (counts[value] ?? 0) + 1;
  }
  return counts;
}

export interface ScopeLoops {
  // Each mutual pair with the links running each way.
  pairs: { a: string; b: string; aNeedsB: Edge[]; bNeedsA: Edge[] }[];
  rings: string[][];
}

// The loops among the links config.canvas.mergeMutual names, under the rail's
// link filters (so unchecking a weak value shows which loops rest on it). Kind
// toggles are ignored: a loop exists whether or not its edges are drawn now.
export function loopsInScope(scope: Scope): ScopeLoops {
  const kinds = new Set(dashboardConfig().canvas.mergeMutual?.kinds ?? []);
  const index = modelIndex(dashboardModel());
  const links = dashboardModel().edges.filter(
    (e) =>
      kinds.has(edgeKindOf(e)) &&
      edgeFacetsAdmit({ edge: e, scope }) &&
      index.byId.has(e.from) &&
      index.byId.has(e.to)
  );
  return {
    pairs: mutualPairs(links).map(([a, b]) => ({
      a,
      b,
      aNeedsB: links.filter((e) => e.from === a && e.to === b),
      bNeedsA: links.filter((e) => e.from === b && e.to === a)
    })),
    rings: rings(links)
  };
}

// Entities carrying each domain — launchpad tiles and rail domain chips share
// these counts. Entities the default scope hides are left out, so a tile never
// promises entities the view it opens never shows.
export function domainCounts(): Record<string, number> {
  const counts: Record<string, number> = Object.fromEntries(domainKeys().map((d) => [d, 0]));
  for (const entity of dashboardModel().entities) {
    if (entity.hiddenByDefault) continue;
    for (const d of entity.domains) counts[d] = (counts[d] ?? 0) + 1;
  }
  return counts;
}
