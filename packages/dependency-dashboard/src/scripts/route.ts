// URL ⇄ view codec. The hash is the dashboard's only persistence, and a pasted
// link must reproduce the sender's exact view — so every scope-rail checkbox,
// the Table | Graph renderer and every View-menu option are written on EVERY
// history update, not just the ones that differ from the defaults. Encoding
// deviations would be shorter, but a link minted under one default set would
// silently mean something else the day a default changes.
//
//   #/                                                  launchpad
//   #/e/<id>?y=…&o=…&t=…&e=…&d=…&c=…&l=…&m=…            focus view
//   #/g?v=table|graph&y=…&o=…&t=…&e=…&d=…&c=…&l=…&m=…   scoped view
//
// View params:
//
//   v  renderer       table | graph     (scoped views only — focus is always graph)
//                     flow              (config.flow only: scoped AND focus views)
//   f  flow shape     lanes | matrix    (flow only, and only when the user chose one)
//   r  link table     1                 (only while the review chip's table is open)
//   y  canvas layout  dagre | cose
//   o  View-menu toggles that are ON   hideIsolated, groupByRepo, showDeprecationEffects
//
// The View menu is canvas-only, but its params ride along on table views too so
// that switching the recipient to Graph shows the sender's canvas.
//
// Scope params — each lists the ON rows of one rail section, comma-separated:
//
//   t  type rows      the config's kind keys
//   e  edge kinds     the toggleable edge kinds   (always-on kinds are not listed)
//   d  domains
//   …  one param per scope facet (config.facets[].rail.urlParam), listing its ON values
//   …  one param for the flags (config.flags.urlParam), listing the ON flags
//   …  one param per rail edge facet (config.edgeFacets[].rail.urlParam), listing its ON values
//
// One site might name its facet and flag params c (criticality), l (lifecycle)
// and m (deprecation markers); each estate's config chooses its own, and a config without facets or flags simply has none.
//
// A PRESENT-but-empty list param (`t=`, `o=`) means everything in it is off; an
// ABSENT param means "not specified" and keeps the default, so links minted
// before a param existed still open. Unknown tokens are dropped, not fatal.
// Legacy forms still parse: the single-domain path `#/d/<domain>` (superseded
// by `d=<domain>`) and a single facet value (a one-element list).

import type { LayoutName, Scope } from './state.ts';

import {
  dashboardConfig,
  domainKeys,
  railEdgeFacets,
  reviewFacet,
  scopeFacets,
  toggleEdgeKinds,
  typeRowKeys
} from '../config.ts';
import { defaultScope } from './state.ts';

// How a SCOPED (non-focus) view renders: as an inventory table or as the
// guarded topology canvas. Focus views are always graph — the 1-hop
// neighbourhood is topology by definition.
// 'flow' exists only for a config with a flow block: lanes and a matrix, unfocused.
export type ScopedRenderer = 'table' | 'graph' | 'flow';

// How a flow view is drawn. 'auto' lets the size of the thing in focus decide.
export type FlowShape = 'auto' | 'lanes' | 'matrix';

export interface ViewOptions {
  layout: LayoutName;
  hideIsolated: boolean;
  groupByRepo: boolean;
  showDeprecationEffects: boolean;
}

export type Route =
  | { kind: 'launchpad' }
  // `flow` is present only when the focus opens in the flow renderer (v=flow), so
  // a graph focus route is the same object it always was.
  | {
      kind: 'entity';
      id: string;
      scope: Scope;
      options: ViewOptions;
      flow?: { shape: FlowShape };
      // Present only while the link table behind the review chip is open over the
      // view (r=1), so a link to the worklist opens the worklist.
      links?: true;
    }
  | {
      kind: 'scoped';
      renderer: ScopedRenderer;
      scope: Scope;
      options: ViewOptions;
      // Only for the flow renderer, and only when the user overrode the shape.
      flow?: { shape: FlowShape };
      links?: true;
    };

// Focus views default to hierarchical — the 1-hop neighbourhood is a directed
// tree and LR rank order makes consumer→provider reading obvious — while scoped
// views default to force. These mirror the defaults dashboard.ts applies when
// entering each view interactively, so a link without view params opens the
// same way a click would.
export function defaultViewOptions({ kind }: { kind: 'entity' | 'scoped' }): ViewOptions {
  return {
    layout:
      kind === 'entity'
        ? (dashboardConfig().view?.focusLayout ?? 'dagre')
        : (dashboardConfig().view?.scopedLayout ?? 'cose'),
    hideIsolated: true,
    groupByRepo: false,
    showDeprecationEffects: false
  };
}

const LAYOUTS: LayoutName[] = ['dagre', 'cose'];
const TOGGLE_KEYS: (keyof Omit<ViewOptions, 'layout'>)[] = [
  'hideIsolated',
  'groupByRepo',
  'showDeprecationEffects'
];
function edgeKeys(): string[] {
  return toggleEdgeKinds().map((k) => k.key);
}

function flagKeys(): string[] {
  return (dashboardConfig().flags?.items ?? []).map((i) => i.key);
}

function onKeys({
  record,
  keys
}: {
  record: Record<string, boolean>;
  keys: readonly string[];
}): string {
  return keys.filter((k) => record[k]).join(',');
}

function applyList({
  record,
  keys,
  value
}: {
  record: Record<string, boolean>;
  keys: readonly string[];
  value: string | null;
}): void {
  if (value === null) return;
  const on = new Set(value.split(','));
  for (const k of keys) record[k] = on.has(k);
}

// Built by hand rather than via URLSearchParams.toString(), which would
// percent-encode every comma (`t=backend%2Cfrontend`). Every token is a schema
// enum key, row key or option name — letters, digits and dashes — so nothing
// needs escaping and the link stays readable.
function viewQuery(options: ViewOptions): string {
  return `y=${options.layout}&o=${TOGGLE_KEYS.filter((k) => options[k]).join(',')}`;
}

function scopeQuery(scope: Scope): string {
  const parts = [
    `t=${onKeys({ record: scope.types, keys: typeRowKeys() })}`,
    `e=${onKeys({ record: scope.edges, keys: edgeKeys() })}`,
    `d=${onKeys({ record: scope.domains, keys: domainKeys() })}`
  ];
  for (const facet of scopeFacets()) {
    const keys = facet.values.map((v) => v.key);
    parts.push(`${facet.rail.urlParam}=${onKeys({ record: scope.facets[facet.id] ?? {}, keys })}`);
  }
  const flags = dashboardConfig().flags;
  if (flags) parts.push(`${flags.urlParam}=${onKeys({ record: scope.flags, keys: flagKeys() })}`);
  for (const facet of railEdgeFacets()) {
    const keys = facet.values.map((v) => v.key);
    parts.push(
      `${facet.rail.urlParam}=${onKeys({ record: scope.edgeFacets[facet.id] ?? {}, keys })}`
    );
  }
  return parts.join('&');
}

function optionsFromParams({
  params,
  kind
}: {
  params: URLSearchParams;
  kind: 'entity' | 'scoped';
}): ViewOptions {
  const options = defaultViewOptions({ kind });
  const layout = LAYOUTS.find((l) => l === params.get('y'));
  if (layout) options.layout = layout;
  const toggles = params.get('o');
  if (toggles !== null) {
    const on = new Set(toggles.split(','));
    for (const k of TOGGLE_KEYS) options[k] = on.has(k);
  }
  return options;
}

function scopeFromParams(params: URLSearchParams): Scope {
  const scope = defaultScope();
  applyList({ record: scope.types, keys: typeRowKeys(), value: params.get('t') });
  applyList({ record: scope.edges, keys: edgeKeys(), value: params.get('e') });
  applyList({ record: scope.domains, keys: domainKeys(), value: params.get('d') });
  for (const facet of scopeFacets()) {
    applyList({
      record: (scope.facets[facet.id] ??= {}),
      keys: facet.values.map((v) => v.key),
      value: params.get(facet.rail.urlParam)
    });
  }
  const flags = dashboardConfig().flags;
  if (flags)
    applyList({ record: scope.flags, keys: flagKeys(), value: params.get(flags.urlParam) });
  for (const facet of railEdgeFacets()) {
    applyList({
      record: (scope.edgeFacets[facet.id] ??= {}),
      keys: facet.values.map((v) => v.key),
      value: params.get(facet.rail.urlParam)
    });
  }
  return scope;
}

const FLOW_SHAPES: FlowShape[] = ['lanes', 'matrix'];

// `f` is written only when the user chose a shape, so an untouched flow link
// keeps following the size rule as the data changes.
function shapeQuery(flow: { shape: FlowShape } | undefined): string {
  return flow && flow.shape !== 'auto' ? `&f=${flow.shape}` : '';
}

function flowFromParams(params: URLSearchParams): { shape: FlowShape } {
  return { shape: FLOW_SHAPES.find((s) => s === params.get('f')) ?? 'auto' };
}

export function routeToHash(route: Route): string {
  if (route.kind === 'launchpad') return '#/';
  const query = `${viewQuery(route.options)}&${scopeQuery(route.scope)}${route.links ? '&r=1' : ''}`;
  if (route.kind === 'entity') {
    const flow = route.flow ? `v=flow${shapeQuery(route.flow)}&` : '';
    return `#/e/${encodeURIComponent(route.id)}?${flow}${query}`;
  }
  return `#/g?v=${route.renderer}${shapeQuery(route.flow)}&${query}`;
}

export function parseRoute(hash: string): Route {
  const queryIdx = hash.indexOf('?');
  const path = queryIdx === -1 ? hash : hash.slice(0, queryIdx);
  const params = new URLSearchParams(queryIdx === -1 ? '' : hash.slice(queryIdx + 1));

  // A flow link opened on a site without the flow renderer falls back to the
  // graph or table, so `v=flow` can never select a renderer the page lacks.
  const wantsFlow = params.get('v') === 'flow' && dashboardConfig().flow !== undefined;

  // The link table exists only where a link facet value is marked for review.
  const links: { links?: true } =
    params.get('r') === '1' && reviewFacet(dashboardConfig()) !== undefined ? { links: true } : {};

  const entityMatch = /^#\/e\/(.+)$/.exec(path);
  if (entityMatch?.[1]) {
    return {
      kind: 'entity',
      id: decodeURIComponent(entityMatch[1]),
      scope: scopeFromParams(params),
      options: optionsFromParams({ params, kind: 'entity' }),
      ...(wantsFlow ? { flow: flowFromParams(params) } : {}),
      ...links
    };
  }

  // Absent `v` means table — the scoped default, and what pre-renderer links carry.
  const renderer: ScopedRenderer = wantsFlow
    ? 'flow'
    : params.get('v') === 'graph'
      ? 'graph'
      : 'table';
  const shape = wantsFlow ? flowFromParams(params) : undefined;
  const scoped = (scope: Scope): Route => ({
    kind: 'scoped',
    renderer,
    scope,
    options: optionsFromParams({ params, kind: 'scoped' }),
    ...(shape && shape.shape !== 'auto' ? { flow: shape } : {}),
    ...links
  });
  if (path === '#/g') return scoped(scopeFromParams(params));

  const domainMatch = /^#\/d\/(.+)$/.exec(path);
  const legacyDomain = domainKeys().find((d) => d === domainMatch?.[1]);
  if (legacyDomain) {
    const scope = scopeFromParams(params);
    // The path form predates the `d=` param; an explicit `d=` wins if both appear.
    if (!params.has('d')) for (const d of domainKeys()) scope.domains[d] = d === legacyDomain;
    return scoped(scope);
  }
  return { kind: 'launchpad' };
}
