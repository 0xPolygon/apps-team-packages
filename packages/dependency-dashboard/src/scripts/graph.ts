// Cytoscape rendering layer: element construction from a computed view of the
// model, the stylesheet, layout presets, and the canvas lifecycle (tooltips, tap
// handling, rebuilds). Owns nothing about app state — the orchestrator decides
// what is visible (state.ts computeView) and passes the resulting ID set in.

import cytoscape from 'cytoscape';
import cytoscapeDagre from 'cytoscape-dagre';

import type { DashboardConfig } from '../config.ts';
import type { Edge } from '../model.ts';
import type { Port, RouteNode } from './edge-route.ts';
import type { LayoutName } from './state.ts';

import {
  dashboardConfig,
  dashboardModel,
  defaultEdgeKind,
  edgeKindConfig,
  kindConfig,
  lineFacet
} from '../config.ts';
import { GROUP_FOCUS_PREFIX, modelIndex } from '../model.ts';
import {
  EDGE_COLOR,
  EDGE_VIA_COLOR,
  domainColor,
  edgeHoverText,
  entityFill,
  entityIcon,
  groupLabel,
  kindOfEntity,
  svgDataUri
} from './data.ts';
import { VIA_BOW, cappedFit, parallelBows, routeAround } from './edge-route.ts';
import { mutualPairs, pairKey } from './loops.ts';

cytoscape.use(cytoscapeDagre);

// The mark an edge with a caveat (Edge.caveat) carries in its label.
const CAVEAT_MARK = '⚠';
const CAVEAT_COLOR = '#fb923c';

export interface ElementOptions {
  groupBySecondary: boolean;
  edgeShown: (e: Edge) => boolean;
  // The overlay (config.overlay) — both default to empty sets when it is off,
  // so buildElements never needs its own on/off branch: an empty set simply
  // flags nothing. flaggedIds are entities carrying the overlay's flag;
  // impactedIds are their transitive blast-radius dependents (computed by the
  // orchestrator via blastRadiusOf — graph.ts stays a renderer,
  // it doesn't own blast-radius traversal).
  flaggedIds: ReadonlySet<string>;
  impactedIds: ReadonlySet<string>;
}

// ── Element construction ──────────────────────────────────────────────────────
// Given the final set of entity IDs (from computeView) emit compound
// containers, nodes, and edges.
export function buildElements(
  includedNodeIds: ReadonlySet<string>,
  { groupBySecondary, edgeShown, flaggedIds, impactedIds }: ElementOptions
): cytoscape.ElementDefinition[] {
  const config = dashboardConfig();
  const model = dashboardModel();
  const index = modelIndex(model);
  const elements: cytoscape.ElementDefinition[] = [];
  const outlineFacet = config.canvas.outlineFacet
    ? (config.facets ?? []).find((f) => f.id === config.canvas.outlineFacet)
    : undefined;

  // ── Group compound nodes (always-on) ─────────────────────────────────────
  // Entities the model puts in one group (Entity.group) render inside a
  // compound container, so that they belong together is obvious.
  // A group only appears when 2+ of its members are currently visible.
  const groupMembers = new Map<string, string[]>();
  for (const id of includedNodeIds) {
    const entity = index.byId.get(id);
    if (entity?.group) {
      const members = groupMembers.get(entity.group) ?? [];
      members.push(id);
      groupMembers.set(entity.group, members);
    }
  }
  const activeGroups = new Set<string>();
  for (const [groupId, members] of groupMembers) {
    if (members.length < 2) continue;
    const firstMember = members[0];
    const rep = firstMember ? index.byId.get(firstMember) : undefined;
    if (!rep) continue;
    activeGroups.add(groupId);
    elements.push({
      group: 'nodes',
      data: {
        id: `${GROUP_FOCUS_PREFIX}${groupId}`,
        label: groupLabel(groupId),
        type: 'entity-group',
        color: 'transparent',
        shape: 'roundrectangle',
        domainBorderColor: domainColor(rep.domains),
        iconUri: ''
      }
    });
  }

  // ── Secondary-group compound nodes (Entity.repo, opt-in toggle) ──────────
  if (groupBySecondary) {
    const usedRepos = new Map<string, string>();
    for (const id of includedNodeIds) {
      const entity = index.byId.get(id);
      if (!entity?.repo) continue;
      // Group membership wins the parent assignment below, so a secondary group
      // whose only visible members are grouped would render as an empty box.
      if (entity.group && activeGroups.has(entity.group)) continue;
      usedRepos.set(entity.repo.id, entity.repo.label);
    }
    for (const [repoId, label] of usedRepos) {
      elements.push({
        group: 'nodes',
        data: {
          id: `secondary:${repoId}`,
          label,
          type: 'secondary-group',
          color: '#1e293b',
          // Every node must carry domainBorderColor: the base stylesheet maps
          // border-color from it and cytoscape warns when the key is absent.
          domainBorderColor: 'transparent',
          shape: 'roundrectangle'
        }
      });
    }
  }

  // A node every one of whose links leads outside the view is drawn with no
  // line (config.canvas.markOutsideLinks): count those links so it can say so.
  const outside = new Map<string, number>();
  if (config.canvas.markOutsideLinks) {
    const linked = new Set<string>();
    for (const e of model.edges) {
      if (!edgeShown(e)) continue;
      const fromIn = includedNodeIds.has(e.from);
      const toIn = includedNodeIds.has(e.to);
      if (fromIn && toIn) {
        linked.add(e.from);
        linked.add(e.to);
      } else if (fromIn) outside.set(e.from, (outside.get(e.from) ?? 0) + 1);
      else if (toIn) outside.set(e.to, (outside.get(e.to) ?? 0) + 1);
    }
    for (const id of linked) outside.delete(id);
  }

  // Add entity nodes, in model order
  for (const entity of model.entities) {
    if (!includedNodeIds.has(entity.id)) continue;
    const kind = kindOfEntity(entity);
    const groupParent =
      entity.group && activeGroups.has(entity.group)
        ? `${GROUP_FOCUS_PREFIX}${entity.group}`
        : null;
    const repoParent =
      !groupParent && groupBySecondary && entity.repo ? `secondary:${entity.repo.id}` : null;
    const parent = groupParent ?? repoParent ?? undefined;
    const borderColor = kind.external
      ? kind.external.borderColor
      : kind.border === 'domain'
        ? domainColor(entity.domains)
        : 'transparent';
    let label = entity.label;
    if (kind.canvas.wrapLabel) {
      // Split "first/second" into two lines so neither half truncates
      const slashIdx = label.indexOf('/');
      if (slashIdx !== -1) label = label.slice(0, slashIdx) + '\n' + label.slice(slashIdx + 1);
    }
    const icon = entityIcon(entity);
    const outlineValue = outlineFacet ? entity.facets[outlineFacet.id] : undefined;
    const outlineColor = outlineFacet?.values.find((v) => v.key === outlineValue)?.color;
    elements.push({
      group: 'nodes',
      data: {
        id: entity.id,
        label,
        type: kind.canvas.type,
        ...(kind.canvas.subtype !== undefined ? { subtype: kind.canvas.subtype } : {}),
        color: entityFill(entity),
        domainBorderColor: borderColor,
        // The outline facet is a SECOND visual channel orthogonal to the domain
        // border: it drives an outline ring (outline ≠ border in cytoscape) plus
        // a size weight, so domain stays on the border and this reads as the
        // halo. The value as a data key lets the per-value selectors match.
        ...(outlineValue !== undefined && outlineColor !== undefined
          ? {
              outline: outlineValue,
              outlineColor,
              outlineIndex: outlineFacet?.values.findIndex((v) => v.key === outlineValue) ?? -1
            }
          : {}),
        shape: kind.canvas.shape,
        ...(kind.canvas.iconFromSubtype !== undefined
          ? {
              iconUri: kind.canvas.iconFromSubtype && icon ? svgDataUri({ iconKey: icon.key }) : ''
            }
          : {}),
        // 1/0 (not boolean) so the `node[overlay = 1]` / `node[impacted = 1]`
        // selectors match — same convention as the `indirect`/`external` edge
        // flags below. Both sets are empty when the overlay is off, so this
        // never needs its own on/off branch here.
        overlay: flaggedIds.has(entity.id) ? 1 : 0,
        impacted: impactedIds.has(entity.id) ? 1 : 0,
        ...(outside.has(entity.id) ? { note: outsideLinksNote(outside.get(entity.id) ?? 0) } : {}),
        ...(parent ? { parent } : {})
      }
    });
  }

  // Add edges — only if both endpoints are included
  const defaultKind = defaultEdgeKind().key;
  const drawn = [...model.edges.entries()].filter(
    ([, e]) => edgeShown(e) && includedNodeIds.has(e.from) && includedNodeIds.has(e.to)
  );
  const lines = lineFacet(config);
  // Edge kinds and relations are selected in the stylesheet by position, not by
  // key: a key is free text, and a quote in it would break a selector string.
  const kindIndex = (key: string): number => config.edgeKinds.findIndex((k) => k.key === key);
  const relationKeys = Object.keys(config.canvas.relationStyles ?? {});
  const relationIndex = (relation: string): number => relationKeys.indexOf(relation);
  // What the line pattern and the label on an edge say, for a config that opts
  // in: the pattern of its line-facet value, the value's mark, and the count of
  // what it carries behind the kind's badge glyph. All absent for a config with
  // none of these, so its edges carry no such data.
  const dress = (
    edges: readonly Edge[]
  ): { line?: string; mark?: string; markColor?: string; badge?: string; color?: string } => {
    const first = edges[0];
    if (!first) return {};
    const values = new Set(edges.map((e) => (lines ? e.facets?.[lines.id] : undefined)));
    // Members of a merged edge can disagree: the line then takes the look of a
    // value marked for review if any member has one, so a mutual line never
    // looks surer than its least certain direction.
    const value =
      lines?.values.find((v) => v.needsReview && values.has(v.key)) ??
      (values.size === 1 ? lines?.values.find((v) => values.has(v.key)) : undefined);
    const kind = edgeKindConfig(first.kind ?? defaultKind);
    const carried = edges.reduce((n, e) => n + (e.carries?.length ?? 0), 0);
    return {
      ...(value?.line ? { line: value.line.pattern } : {}),
      ...(value?.line?.mark
        ? { mark: value.line.mark.text, markColor: value.line.mark.color }
        : {}),
      ...(kind?.badge !== undefined && carried > 0 ? { badge: `${kind.badge} ${carried}` } : {}),
      ...(kind?.color !== undefined ? { color: kind.color } : {})
    };
  };
  const labelData = ({
    parts,
    color
  }: {
    parts: (string | undefined)[];
    color: string;
  }): { label?: string; labelColor?: string } => {
    const label = parts.filter((part) => part !== undefined && part !== '').join(' ');
    return label === '' ? {} : { label, labelColor: color };
  };

  // Mutual dependencies (config.canvas.mergeMutual): every pair linked in both
  // directions through the listed kinds collapses into one double-headed edge,
  // so two crossing arrows cannot hide that the pair is a loop.
  const merge = config.canvas.mergeMutual;
  const mergeKinds = new Set(merge?.kinds ?? []);
  const mergeable = drawn.flatMap(([, e]) => (mergeKinds.has(e.kind ?? defaultKind) ? [e] : []));
  const merged = new Map<string, Edge[]>(
    mutualPairs(mergeable).map(([a, b]) => [pairKey({ a, b }), []])
  );
  for (const e of mergeable) merged.get(pairKey({ a: e.from, b: e.to }))?.push(e);
  if (merge) {
    for (const members of merged.values()) {
      const [a, b] = [...new Set(members.flatMap((e) => [e.from, e.to]))].sort();
      if (a === undefined || b === undefined) continue;
      // An edge that names nothing it carries still counts as one link.
      const count = members.reduce((n, e) => n + Math.max(1, e.carries?.length ?? 0), 0);
      const look = dress(members);
      const caveats = [...new Set(members.flatMap((e) => (e.caveat ? [e.caveat] : [])))];
      const names = [a, b].map((id) => index.byId.get(id)?.label ?? id).join(' and ');
      elements.push({
        group: 'edges',
        data: {
          id: `mutual:${a}|${b}`,
          source: a,
          target: b,
          role: `${names} depend on each other`,
          kind: defaultKind,
          kindIndex: kindIndex(defaultKind),
          relation: 'depends-on',
          relationIndex: relationIndex('depends-on'),
          indirect: 0,
          external: 0,
          via: '',
          mutual: 1,
          ...(look.line ? { line: look.line } : {}),
          ...labelData({
            parts: [
              look.mark,
              caveats.length > 0 ? CAVEAT_MARK : undefined,
              `${merge.label} · ${count}`
            ],
            color: merge.color
          }),
          ...(caveats.length > 0 ? { caveat: caveats.join('; ') } : {}),
          tip: `${names} depend on each other: ${members.length} links, each listed in the panel`
        }
      });
    }
  }

  const separate = drawn.filter(
    ([, e]) =>
      !(mergeKinds.has(e.kind ?? defaultKind) && merged.has(pairKey({ a: e.from, b: e.to })))
  );
  // Two links through other entities between the same pair (an event link and a
  // command link, say) are different commitments and must stay two lines, but
  // the stylesheet bows every such line the same way, one exactly over the
  // other. With config.canvas.untangle each gets a bow of its own.
  const bows = config.canvas.untangle
    ? parallelBows(
        separate.flatMap(([i, e]) =>
          (e.via ?? []).length > 0 ? [{ id: `e${i}`, from: e.from, to: e.to }] : []
        )
      )
    : new Map<string, number>();

  for (const [i, e] of separate) {
    const via = e.via ?? [];
    const bow = bows.get(`e${i}`);
    const look = dress([e]);
    // An edge touching an external kind only renders when that kind's row is on
    // (both endpoints must be included); flag it so it paints as the muted
    // dashed boundary edge, distinct from edges between the dataset's own entities.
    const externalEdge = [e.from, e.to].some((end) => {
      const entity = index.byId.get(end);
      return entity ? kindConfig(entity.kind)?.external !== undefined : false;
    });
    elements.push({
      group: 'edges',
      data: {
        id: `e${i}`,
        source: e.from,
        target: e.to,
        role: e.role,
        kind: e.kind ?? defaultKind,
        kindIndex: kindIndex(e.kind ?? defaultKind),
        relation: e.relation ?? 'depends-on',
        relationIndex: relationIndex(e.relation ?? 'depends-on'),
        // 1/0 (not boolean) so the `edge[indirect = 1]` selector matches —
        // cytoscape data selectors compare against the literal value.
        indirect: via.length > 0 ? 1 : 0,
        external: externalEdge ? 1 : 0,
        via: via.join(', '),
        ...(bow !== undefined ? { bow } : {}),
        ...(look.line ? { line: look.line } : {}),
        ...labelData({
          parts: [look.mark, e.caveat ? CAVEAT_MARK : undefined, look.badge],
          color: e.caveat ? CAVEAT_COLOR : (look.markColor ?? look.color ?? '#cbd5e1')
        }),
        ...(e.caveat ? { caveat: e.caveat } : {}),
        ...(config.canvas.edgeTooltip ? { tip: config.canvas.edgeTooltip(e) } : {}),
        ...(config.canvas.edgeStyles
          ? Object.fromEntries(
              Object.entries(e.facets ?? {}).map(([facetId, value]) => [`facet_${facetId}`, value])
            )
          : {})
      }
    });
  }

  return elements;
}

// What a node says under its name when all its links lead outside the view.
export function outsideLinksNote(count: number): string {
  return `↗ ${count} ${count === 1 ? 'link' : 'links'} out of view`;
}

// Cytoscape's node shapes, as its typings list them. A node's shape comes from
// the config as a plain string and reaches the stylesheet through data(), which
// cytoscape types as any; checking it here means a misspelt shape draws as the
// default ellipse instead of reaching the renderer unchecked.
const NODE_SHAPES: readonly cytoscape.Css.NodeShape[] = [
  'rectangle',
  'roundrectangle',
  'ellipse',
  'triangle',
  'pentagon',
  'hexagon',
  'heptagon',
  'octagon',
  'star',
  'barrel',
  'diamond',
  'vee',
  'rhomboid',
  'polygon',
  'tag',
  'round-rectangle',
  'round-triangle',
  'round-diamond',
  'round-pentagon',
  'round-hexagon',
  'round-heptagon',
  'round-octagon',
  'round-tag',
  'cut-rectangle',
  'bottom-round-rectangle',
  'concave-hexagon'
];

export function canvasNodeShape(value: unknown): cytoscape.Css.NodeShape {
  return NODE_SHAPES.find((shape) => shape === value) ?? 'ellipse';
}

// ── Cytoscape styles ─────────────────────────────────────────────────────────
// The stylesheet uses data-mapped values ('data(color)' etc.), which the
// bundled cytoscape typings only model loosely — Stylesheet[] accepts them.
// Built from the config at first render: the base rules are the core's, the
// outline, node-type and edge-kind rules come from the config.
function buildStyles(config: DashboardConfig): cytoscape.StylesheetStyle[] {
  const styles: cytoscape.StylesheetStyle[] = [
    {
      selector: 'node',
      style: {
        'background-color': 'data(color)',
        label: 'data(label)',
        color: '#e8edf5',
        'font-family': '"JetBrains Mono", monospace',
        'font-size': '11px',
        'text-valign': 'center',
        'text-halign': 'center',
        'text-wrap': 'ellipsis',
        'text-max-width': '88px',
        'text-overflow-wrap': 'anywhere',
        'min-zoomed-font-size': 6,
        width: '96px',
        height: '44px',
        // A data-mapper function rather than 'data(shape)': the bundled typings
        // constrain `shape` to the NodeShape union, which the mapper-string form
        // can't satisfy without a cast.
        shape: (ele: cytoscape.NodeSingular) => canvasNodeShape(ele.data('shape')),
        'border-width': 2,
        'border-color': 'data(domainBorderColor)'
      }
    }
  ];

  // Outline halo — outline is a separate ring outside the border, so domain
  // (border) and the outline facet never collide. Every valued node carries the
  // outline colour; width is set per value below so the hottest values read as
  // a thicker, brighter ring. Gated on [?outline] so compound containers
  // (groups, secondary groups) without a value don't trigger a missing-key warning
  // or get an outline.
  const outlineFacet = config.canvas.outlineFacet
    ? (config.facets ?? []).find((f) => f.id === config.canvas.outlineFacet)
    : undefined;
  if (outlineFacet) {
    styles.push({
      selector: 'node[?outline]',
      style: {
        'outline-color': 'data(outlineColor)',
        'outline-opacity': 0.85,
        'outline-offset': 2
      }
    });
    // Selected by the value's position, not its key: a key is free text, and a
    // quote in it would break a cytoscape selector string.
    for (const [i, v] of outlineFacet.values.entries()) {
      if (!v.outline) continue;
      styles.push({
        selector: `node[outlineIndex = ${i}]`,
        style: {
          'outline-width': v.outline.width,
          ...(v.outline.opacity !== undefined ? { 'outline-opacity': v.outline.opacity } : {})
        }
      });
    }
  }

  styles.push(...config.canvas.nodeStyles);

  styles.push(
    {
      // Group: always-on compound container for tightly-coupled sets
      selector: 'node[type = "entity-group"]',
      style: {
        'background-opacity': 0.07,
        'background-color': 'data(domainBorderColor)',
        'border-width': 1.5,
        'border-color': 'data(domainBorderColor)',
        'border-style': 'dashed',
        'text-valign': 'top',
        'text-halign': 'center',
        'font-size': '10px',
        'font-weight': 600,
        color: 'data(domainBorderColor)',
        padding: '28px'
      }
    },
    {
      selector: 'node[type = "secondary-group"]',
      style: {
        'background-opacity': 0.1,
        'border-width': 2,
        'border-color': '#334155',
        'border-style': 'dashed',
        'text-valign': 'top',
        'text-halign': 'center',
        'font-size': '9px',
        color: '#64748b',
        padding: '20px'
      }
    }
  );

  // Edges. The base rule is shared structural props (colour, arrow, curve) plus
  // the default kind's look; every other kind's line-style / width / opacity
  // come from its config visual — the SAME visual the rail legend reads — so
  // the canvas and legend cannot drift.
  const baseVisual = defaultEdgeKind().visual;
  styles.push({
    selector: 'edge',
    style: {
      'line-color': EDGE_COLOR,
      'target-arrow-color': EDGE_COLOR,
      'target-arrow-shape': 'triangle',
      'curve-style': 'bezier',
      'arrow-scale': 1.1,
      width: baseVisual.width,
      'line-style': baseVisual.lineStyle,
      opacity: baseVisual.opacity
    }
  });
  const defaultKey = defaultEdgeKind().key;
  for (const [i, kind] of config.edgeKinds.entries()) {
    if (kind.key === defaultKey) continue;
    styles.push({
      selector: `edge[kindIndex = ${i}]`,
      style: {
        'line-style': kind.visual.lineStyle,
        ...(kind.visual.dashPattern ? { 'line-dash-pattern': kind.visual.dashPattern } : {}),
        width: kind.visual.width,
        opacity: kind.visual.opacity
      }
    });
  }

  styles.push(...(config.canvas.edgeStyles ?? []));

  styles.push({
    // Indirect edges (via): the link routes through other entities rather than
    // joining its ends directly. An axis orthogonal to kind, so it recolours the
    // line (EDGE_VIA_COLOR) and bows it out with an explicit control point, so
    // an indirect edge is unmistakable from direct edges whatever their kind's
    // line style. Slightly bolder + more opaque than the base so the
    // recoloured line stays legible against the dark canvas.
    selector: 'edge[indirect = 1]',
    style: {
      'line-color': EDGE_VIA_COLOR,
      'target-arrow-color': EDGE_VIA_COLOR,
      'curve-style': 'unbundled-bezier',
      'control-point-distances': [40],
      'control-point-weights': [0.5],
      width: 1.5,
      opacity: 0.6
    }
  });
  for (const [i, style] of Object.values(config.canvas.relationStyles ?? {}).entries()) {
    styles.push({
      selector: `edge[relationIndex = ${i}]`,
      style: {
        'line-color': style.color,
        'target-arrow-color': style.color,
        width: style.width,
        opacity: style.opacity
      }
    });
  }

  // An estate where colour says what kind of link it is: placed after the
  // indirect rule so a kind's colour wins over the indirect colour.
  for (const [i, kind] of config.edgeKinds.entries()) {
    if (kind.color === undefined) continue;
    styles.push({
      selector: `edge[kindIndex = ${i}]`,
      style: { 'line-color': kind.color, 'target-arrow-color': kind.color }
    });
  }

  const boundary = config.kinds.find((k) => k.external)?.external;
  if (boundary) {
    // Edges to/from an external (unowned) kind: muted + dashed in the boundary
    // colour. These only appear when the external row is on, and the encoding
    // tells the reader the far end is outside the dataset. Placed after the
    // kind/indirect/relation rules so the boundary encoding wins on the overlay
    // edges. Kept below the highlight rules so hover still overrides.
    styles.push({
      selector: 'edge[external = 1]',
      style: {
        'line-color': boundary.borderColor,
        'target-arrow-color': boundary.borderColor,
        'line-style': 'dashed',
        'line-dash-pattern': [4, 4],
        opacity: 0.4
      }
    });
  }

  // Line pattern (the facet lineFacet picks): how sure a link is, on its own
  // channel. After the kind and boundary rules so an edge that carries a value
  // always shows it, whatever else styles the line.
  if (lineFacet(config)) {
    styles.push(
      // line-opacity, not opacity: the badge on a faint line must stay readable.
      {
        selector: 'edge[line = "solid"]',
        style: { 'line-style': 'solid', width: 2, opacity: 1, 'line-opacity': 0.9 }
      },
      {
        selector: 'edge[line = "light"]',
        style: { 'line-style': 'solid', width: 1, opacity: 1, 'line-opacity': 0.5 }
      },
      {
        selector: 'edge[line = "dashed"]',
        style: {
          'line-style': 'dashed',
          'line-dash-pattern': [6, 4],
          width: 1.5,
          opacity: 1,
          'line-opacity': 0.85
        }
      }
    );
  }
  if (
    lineFacet(config) ||
    config.edgeKinds.some((k) => k.badge !== undefined) ||
    config.canvas.mergeMutual ||
    dashboardModel().edges.some((e) => e.caveat !== undefined)
  ) {
    styles.push({
      // The badge on a line: the mark of its pattern and the count of what it carries.
      selector: 'edge[label]',
      style: {
        label: 'data(label)',
        color: 'data(labelColor)',
        'font-family': '"JetBrains Mono", monospace',
        'font-size': '10px',
        'font-weight': 700,
        'min-zoomed-font-size': 5,
        'text-background-color': '#0c1424',
        'text-background-opacity': 0.95,
        'text-background-padding': '3px',
        'text-background-shape': 'roundrectangle',
        'text-border-width': 1,
        'text-border-color': 'data(labelColor)',
        'text-border-opacity': 0.7
      }
    });
  }
  const mutual = config.canvas.mergeMutual;
  if (mutual) {
    styles.push({
      selector: 'edge[mutual = 1]',
      style: {
        'line-color': mutual.color,
        'target-arrow-color': mutual.color,
        'source-arrow-color': mutual.color,
        'source-arrow-shape': 'triangle',
        'curve-style': 'straight',
        width: 2.5,
        // Full strength whatever its members' kinds would have drawn: the label
        // is the only place the pair is named on the canvas.
        opacity: 1
      }
    });
  }

  if (config.canvas.untangle) {
    styles.push({
      // A line with a bow of its own (edge-route.ts): one of several between the
      // same pair, or one bent around a node it would pass behind. After the
      // mutual rule so a double-headed line can be bent too.
      selector: 'edge[bow]',
      style: {
        'curve-style': 'unbundled-bezier',
        'control-point-distances': 'data(bow)',
        'control-point-weights': [0.5]
      }
    });
    styles.push({
      // A routed line joins the facing sides of its two nodes (edge-route.ts).
      selector: 'edge[fromPort][toPort]',
      style: {
        'source-endpoint': (ele: cytoscape.EdgeSingular) => String(ele.data('fromPort')),
        'target-endpoint': (ele: cytoscape.EdgeSingular) => String(ele.data('toPort'))
      }
    });
  }
  if (config.canvas.markOutsideLinks) {
    styles.push({
      selector: 'node[note]',
      style: {
        label: (ele: cytoscape.NodeSingular) =>
          `${String(ele.data('label'))}\n${String(ele.data('note'))}`,
        'text-wrap': 'wrap',
        // Break between words only: the note must stay readable as a phrase.
        'text-overflow-wrap': 'whitespace'
      }
    });
  }

  if (config.overlay) {
    styles.push(
      {
        // Overlay part 1: the flagged entity itself. A hazard style
        // deliberately distinct from every other node state — dashed red border
        // + desaturated fill — so it reads as "stop, don't build on this"
        // rather than blending with the outline/domain encoding. Both flags are
        // always 0 when the toggle is off (buildElements receives empty sets),
        // so this rule is inert until the user opts in.
        selector: 'node[overlay = 1]',
        style: {
          'background-color': '#3f3f46',
          'border-color': '#ef4444',
          'border-style': 'dashed',
          'border-width': 3,
          opacity: 0.75
        }
      },
      {
        // Part 2: everything transitively depending on a flagged entity —
        // grayed out: obvious at a glance, but visually subordinate to the
        // flagged node itself. blastRadiusOf excludes the seed
        // set, so a node is never flagged both ways at once.
        selector: 'node[impacted = 1]',
        style: {
          'background-color': '#52525b',
          opacity: 0.4
        }
      }
    );
  }

  styles.push(
    {
      selector: '.highlighted',
      style: { 'border-width': 3, 'border-color': '#fbbf24', opacity: 1, 'z-index': 10 }
    },
    {
      selector: '.highlighted-edge',
      style: {
        width: 3,
        'line-color': '#fbbf24',
        'target-arrow-color': '#fbbf24',
        opacity: 1,
        'z-index': 10
      }
    },
    {
      selector: '.faded',
      style: { opacity: 0.15 }
    }
  );
  return styles;
}

// ── Layout presets ───────────────────────────────────────────────────────────
// cytoscape-dagre's options aren't covered by the bundled cytoscape typings;
// LayoutOptions is an open union (it includes BaseLayoutOptions), so a local
// interface keeps this typed without casts.
interface DagreLayoutOptions extends cytoscape.BaseLayoutOptions {
  name: 'dagre';
  rankDir: 'TB' | 'LR';
  nodeSep: number;
  rankSep: number;
  padding: number;
  ranker: 'network-simplex' | 'tight-tree' | 'longest-path';
}

function layoutOpts(name: LayoutName): cytoscape.LayoutOptions {
  if (name === 'dagre') {
    // With config.canvas.untangle every line runs in the gap between two ranks,
    // badge and all, so the gap has to be wide enough to tell the lines apart.
    const roomy = dashboardConfig().canvas.untangle === true;
    const dagre: DagreLayoutOptions = {
      name: 'dagre',
      rankDir: 'LR',
      nodeSep: 28,
      rankSep: roomy ? 100 : 55,
      padding: 32,
      ranker: 'network-simplex'
    };
    return dagre;
  }
  return {
    name: 'cose',
    animate: false,
    padding: 40,
    nodeRepulsion: () => 4800,
    nodeOverlap: 8,
    idealEdgeLength: () => 60,
    edgeElasticity: () => 80,
    nestingFactor: 8,
    gravity: 0.4,
    numIter: 1000,
    initialTemp: 200,
    coolingFactor: 0.95,
    minTemp: 1
  };
}

// After cose layout, snap entity-group children into a tight horizontal row
// centred on their centroid. Cose spreads them based on external edge tension;
// this pass snaps them back together inside their compound container.
function tightenEntityGroups(cy: cytoscape.Core): void {
  cy.nodes('[type = "entity-group"]').forEach((group) => {
    const children = group.children();
    if (children.length < 2) return;
    const positions = children.map((n) => n.position());
    const centX = positions.reduce((s, p) => s + p.x, 0) / positions.length;
    const centY = positions.reduce((s, p) => s + p.y, 0) / positions.length;
    const step = 124;
    const half = (children.length - 1) / 2;
    children.forEach((child, i) => {
      child.position({ x: centX + (i - half) * step, y: centY });
    });
  });
}

// ── Canvas lifecycle ─────────────────────────────────────────────────────────

// A port as the library names a point on a node: an offset from its centre.
const PORT_ENDPOINT: Record<Port, string> = {
  left: '-50% 0%',
  right: '50% 0%',
  top: '0% -50%',
  bottom: '0% 50%'
};

function isBuiltBow(value: unknown): value is { bow: number; own: boolean } {
  return (
    typeof value === 'object' &&
    value !== null &&
    'bow' in value &&
    typeof value.bow === 'number' &&
    'own' in value &&
    typeof value.own === 'boolean'
  );
}

export interface CanvasCallbacks {
  container: HTMLElement;
  tooltip: HTMLElement;
  onNodeTap: (params: { id: string; label: string }) => void;
  onBackgroundTap: () => void;
}

export interface RenderParams {
  nodeIds: ReadonlySet<string>;
  edgeShown: (e: Edge) => boolean;
  groupBySecondary: boolean;
  layout: LayoutName;
  fullInit?: boolean;
  // See ElementOptions — empty sets when the overlay is off.
  flaggedIds: ReadonlySet<string>;
  impactedIds: ReadonlySet<string>;
}

export interface Canvas {
  render: (params: RenderParams) => void;
  relayout: (layout: LayoutName) => void;
  fit: (padding?: number) => void;
  resize: () => void;
  resizeAndFit: (padding?: number) => void;
}

// createCanvas wraps the cytoscape instance behind a small API so the
// orchestrator never touches cy directly. The instance is created lazily on
// first render (the container must be visible and sized — it is hidden while
// the launchpad is showing).
export function createCanvas({
  container,
  tooltip,
  onNodeTap,
  onBackgroundTap
}: CanvasCallbacks): Canvas {
  let cy: cytoscape.Core | null = null;

  // The bow each edge was built with, so a re-route after a drag starts from
  // the same place every time instead of from the last detour.
  const builtBow = (edge: cytoscape.EdgeSingular): { bow: number; own: boolean } => {
    const kept: unknown = edge.scratch('builtBow');
    if (isBuiltBow(kept)) return kept;
    const data: unknown = edge.data('bow');
    const built =
      typeof data === 'number'
        ? { bow: data, own: true }
        : {
            bow: edge.data('indirect') === 1 && edge.data('mutual') !== 1 ? VIA_BOW : 0,
            own: false
          };
    edge.scratch('builtBow', built);
    return built;
  };

  // config.canvas.untangle: bend every line that would pass behind a node it
  // does not touch. Runs once positions are final (after a layout, after a drag).
  function untangle(instance: cytoscape.Core): void {
    if (!dashboardConfig().canvas.untangle) return;
    const nodes: RouteNode[] = [];
    // A container is not something a line passes behind: its members are.
    instance.nodes().forEach((n) => {
      if (n.isParent()) return;
      nodes.push({
        id: n.id(),
        x: n.position('x'),
        y: n.position('y'),
        w: n.outerWidth(),
        h: n.outerHeight()
      });
    });
    const edges = instance.edges();
    const routed = routeAround({
      nodes,
      edges: edges.map((e) => ({
        id: e.id(),
        source: e.source().id(),
        target: e.target().id(),
        bow: builtBow(e).bow
      }))
    });
    instance.batch(() => {
      edges.forEach((e) => {
        const built = builtBow(e);
        const route = routed.get(e.id()) ?? { bow: built.bow, ports: null };
        if (route.bow !== built.bow || built.own) e.data('bow', route.bow);
        else e.removeData('bow');
        if (route.ports) {
          e.data({
            fromPort: PORT_ENDPOINT[route.ports.source],
            toPort: PORT_ENDPOINT[route.ports.target]
          });
        } else e.removeData('fromPort toPort');
      });
    });
  }

  // config.view.maxFitZoom: the capped fit, or null to keep the library's own.
  function cappedViewport(padding: number): { zoom: number; pan: { x: number; y: number } } | null {
    const maxZoom = dashboardConfig().view?.maxFitZoom;
    if (!cy || maxZoom === undefined) return null;
    return cappedFit({
      box: cy.elements().boundingBox(),
      width: cy.width(),
      height: cy.height(),
      padding,
      maxZoom
    });
  }

  // Positions are final: route the lines, and undo a layout's own fit where it
  // magnified a small drawing past the cap.
  function settle(instance: cytoscape.Core): void {
    untangle(instance);
    const capped = cappedViewport(40);
    if (capped) instance.viewport(capped);
  }

  function init(elements: cytoscape.ElementDefinition[], layoutName: LayoutName): void {
    if (cy) cy.destroy();
    // The custom wheelSensitivity is deliberate (the default zooms too far per
    // wheel step); cytoscape logs an unconditional warning for it at
    // construction. Suppress warnings only across the constructor call so
    // genuine runtime warnings (bad style mappings etc.) still surface.
    cytoscape.warnings(false);
    const instance = cytoscape({
      container,
      elements,
      style: buildStyles(dashboardConfig()),
      layout: layoutOpts(layoutName),
      wheelSensitivity: 0.3
    });
    cytoscape.warnings(true);
    cy = instance;
    instance.on('dragfree', 'node', () => {
      untangle(instance);
    });
    if (dashboardConfig().canvas.untangle) {
      // A line can still run close to a node it does not touch: on hover its
      // own two ends light up, so which pair it joins is never a guess.
      instance.on('mouseover', 'edge', (evt: cytoscape.EventObjectEdge) => {
        evt.target.addClass('highlighted-edge');
        evt.target.connectedNodes().addClass('highlighted');
      });
      instance.on('mouseout', 'edge', (evt: cytoscape.EventObjectEdge) => {
        evt.target.removeClass('highlighted-edge');
        evt.target.connectedNodes().removeClass('highlighted');
      });
    }

    // ── Edge hover tooltip ────────────────────────────────────────────────
    instance.on('mouseover', 'edge', (evt: cytoscape.EventObjectEdge) => {
      const role = String(evt.target.data('role'));
      const kind = String(evt.target.data('kind'));
      const via = String(evt.target.data('via') ?? '');
      const tip: unknown = evt.target.data('tip');
      // A site's own sentence (config.canvas.edgeTooltip) replaces the default.
      const caveat: unknown = evt.target.data('caveat');
      const text = typeof tip === 'string' ? tip : edgeHoverText({ role, kind, via });
      tooltip.textContent =
        typeof caveat === 'string' ? `${text} · ${CAVEAT_MARK} ${caveat}` : text;
      tooltip.style.display = 'block';
    });
    instance.on('mousemove', 'edge', (evt: cytoscape.EventObjectEdge) => {
      const { clientX, clientY } = evt.originalEvent;
      tooltip.style.left = `${clientX + 14}px`;
      tooltip.style.top = `${clientY - 10}px`;
    });
    instance.on('mouseout', 'edge', () => {
      tooltip.style.display = 'none';
    });

    instance.on('tap', 'node', (evt: cytoscape.EventObjectNode) => {
      const node = evt.target;
      if (node.data('type') === 'secondary-group') return;
      onNodeTap({
        id: String(node.data('id')),
        label: String(node.data('label')).replaceAll('\n', '/')
      });
    });
    instance.on('tap', (evt: cytoscape.EventObject) => {
      if (evt.target === instance) onBackgroundTap();
    });

    if (layoutName === 'cose') tightenEntityGroups(instance);
    settle(instance);
  }

  return {
    // Render a computed view. `fullInit` recreates the instance (needed when
    // the compound-node structure changes, i.e. the group-by-secondary toggle).
    render({
      nodeIds,
      edgeShown,
      groupBySecondary,
      layout,
      fullInit = false,
      flaggedIds,
      impactedIds
    }: RenderParams): void {
      const elements = buildElements(nodeIds, {
        groupBySecondary,
        edgeShown,
        flaggedIds,
        impactedIds
      });
      if (!cy || fullInit) {
        init(elements, layout);
        return;
      }
      cy.elements().remove();
      cy.add(elements);
      cy.layout(layoutOpts(layout)).run();
      if (layout === 'cose') tightenEntityGroups(cy);
      settle(cy);
    },
    relayout(layout: LayoutName): void {
      if (!cy) return;
      cy.layout(layoutOpts(layout)).run();
      if (layout === 'cose') tightenEntityGroups(cy);
      settle(cy);
    },
    fit(padding = 40): void {
      if (!cy) return;
      const capped = cappedViewport(padding);
      if (capped) cy.viewport(capped);
      else cy.fit(undefined, padding);
    },
    resize(): void {
      if (cy) cy.resize();
    },
    resizeAndFit(padding = 48): void {
      if (!cy) return;
      cy.resize();
      // Fit after the surrounding panels have repainted so the layout uses
      // the correct canvas width. Animated, so a rail-driven trim (lens click,
      // row toggle) visibly re-frames the remaining graph instead of leaving
      // it stranded at the old zoom; the rAF naturally debounces back-to-back
      // renders to one fit per frame.
      requestAnimationFrame(() => {
        if (!cy) return;
        cy.stop();
        const capped = cappedViewport(padding);
        cy.animate({
          ...(capped ?? { fit: { eles: cy.elements(), padding } }),
          duration: 220,
          easing: 'ease-in-out-cubic'
        });
      });
    }
  };
}
