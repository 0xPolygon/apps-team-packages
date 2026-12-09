// Model access + visual-encoding helpers shared by every dashboard module.
// This is the single place that maps an entity to its colour, glyph and icon —
// the rail, canvas, search, table and inspect panel all read from here so the
// encoding can never drift between surfaces.

import type { IconRef, KindConfig } from '../config.ts';
import type { Entity } from '../model.ts';

import {
  dashboardConfig,
  dashboardModel,
  defaultEdgeKind,
  domainColorOf,
  domainLabelOf,
  edgeKindConfig,
  kindConfig
} from '../config.ts';
import { groupIdOf, loopMembersOf, modelIndex } from '../model.ts';
import { escapeHtml } from './dom.ts';

export const EDGE_COLOR = '#2d4a72';

// ── Indirect edge encoding (edge.via) ────────────────────────────────────────
// An edge carrying `via` is INDIRECT: it routes through other entities (the
// `via` list) rather than joining its two ends directly. That is an axis
// orthogonal to the edge kind — a via edge can be of any kind — so it gets its
// own channel rather than another kind: a line in its own colour plus a
// pronounced curve, distinct from direct edges whatever their line style. The
// colour lives here so the canvas style and the inspect-panel badge read from
// one source.
export const EDGE_VIA_COLOR = '#0d9488';

// The hover sentence for an edge when the config supplies none: its role, its
// kind unless that is the default kind (which every unmarked edge has, so naming
// it adds nothing), and what it routes through.
export function edgeHoverText({
  role,
  kind,
  via
}: {
  role: string;
  kind: string;
  via: string;
}): string {
  const parts = [role];
  if (kind !== defaultEdgeKind().key) parts.push(kind);
  if (via) parts.push(`via ${via}`);
  return parts.join(' · ');
}

export function entityById(id: string): Entity | undefined {
  return modelIndex(dashboardModel()).byId.get(id);
}

export function allEntityIds(): readonly string[] {
  return modelIndex(dashboardModel()).ids;
}

export function kindOfEntity(entity: Entity): KindConfig {
  const kind = kindConfig(entity.kind);
  if (!kind) throw new Error(`entity "${entity.id}" has unknown kind "${entity.kind}"`);
  return kind;
}

// Fill colour for the entity: its subtype's when the kind distinguishes subtypes.
export function entityFill(entity: Entity): string {
  const kind = kindOfEntity(entity);
  const sub = entity.subtype === undefined ? undefined : kind.subtypes?.[entity.subtype];
  return sub?.color ?? kind.color;
}

export function entityIcon(entity: Entity): IconRef | null {
  const kind = kindOfEntity(entity);
  const sub = entity.subtype === undefined ? undefined : kind.subtypes?.[entity.subtype];
  return sub?.icon ?? kind.icon ?? null;
}

// The legend glyph for one edge kind — an inline-styled line mirroring the
// canvas encoding from the SAME visual entry, so the rail legend and the canvas
// can never disagree about how a kind looks.
export function edgeLegendGlyph(kindKey: string): string {
  const v = edgeKindConfig(kindKey)?.visual;
  if (!v) return '';
  const style =
    `border-top:${v.legendWidth}px ${v.lineStyle} ${EDGE_COLOR};` + `opacity:${v.legendOpacity};`;
  return `<span class="glyph glyph-line" style="${escapeHtml(style)}"></span>`;
}

// Fallback grey for an entity with no (or an unknown) domain.
const NO_DOMAIN_COLOR = '#6b7280';

export function domainColor(domains: readonly string[] | undefined): string {
  if (!domains || domains.length === 0) return NO_DOMAIN_COLOR;
  return domainColorOf(domains[0] ?? '') ?? NO_DOMAIN_COLOR;
}

// Render a list of domains as coloured pills, shared by the table's Domains
// column and the inspect panel. The caller wraps these in a `.domain-chips`
// flex container with a real gap rather than relying on per-chip margins: flex
// is the only mechanism that separates the pills both visually AND in the text
// layer — `innerText` and screen readers see a break between items, so two
// domains read as "alpha beta", never the mashed
// "alphabeta" that per-chip `margin-right` on inline spans
// produced in the table cell. `chipClass` keeps each site's existing pill
// sizing.
export function domainChipsHTML({
  domains,
  chipClass
}: {
  domains: readonly string[];
  chipClass: string;
}): string {
  return domains
    .map(
      (d) =>
        `<span class="${escapeHtml(chipClass)}" style="background:${escapeHtml(String(domainColorOf(d)))}">${escapeHtml(domainLabelOf(d))}</span>`
    )
    .join('');
}

// Human-readable label for a group id; unlisted ids are title-cased.
export function groupLabel(groupId: string): string {
  return (
    dashboardConfig().groupLabels?.[groupId] ??
    groupId
      .split('-')
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ')
  );
}

export function glyphHTML({
  shape,
  color,
  dim = false
}: {
  shape: 'ellipse' | 'roundrect' | 'hex' | 'diamond';
  color: string;
  dim?: boolean;
}): string {
  return `<span class="glyph glyph-${escapeHtml(shape)}${dim ? ' glyph-dim' : ''}" style="background:${escapeHtml(color)}"></span>`;
}

export function svgDataUri({
  iconKey,
  fillColor = 'rgba(255,255,255,0.9)'
}: {
  iconKey: string;
  fillColor?: string;
}): string {
  const path = dashboardConfig().iconPaths[iconKey];
  if (!path) return '';
  const svg =
    `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'>` +
    `<path fill='${fillColor}' d='${path}'/>` +
    `</svg>`;
  return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
}

// Inline SVG helper for list/panel icons
export function inlineIcon({
  iconKey,
  color,
  cssClass = 'conn-inline-icon'
}: {
  iconKey: string;
  color: string;
  cssClass?: string;
}): string {
  const path = dashboardConfig().iconPaths[iconKey];
  if (!path) return '';
  return (
    `<svg class="${escapeHtml(cssClass)}" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" style="color:${escapeHtml(color)}" aria-hidden="true">` +
    `<path fill="currentColor" d="${escapeHtml(path)}"/></svg>`
  );
}

export interface EntityInfo {
  label: string;
  kind: string;
  typeLabel: string;
  subtype: string | null;
  icon: IconRef | null;
}

// Resolve an entity from the model — not from the rendered graph, so consumers
// (inspect panel, search) stay complete even when canvas scope excludes the
// entity from the rendered view.
export function entityInfo(id: string): EntityInfo | null {
  const entity = entityById(id);
  if (!entity) return null;
  return {
    label: entity.label,
    kind: entity.kind,
    typeLabel: kindOfEntity(entity).typeLabel,
    subtype: entity.subtype ?? null,
    icon: entityIcon(entity)
  };
}

// Resolve the display label for any focusable target — an entity or a group
// (`group:<id>`). Returns null when the ID resolves to nothing, so deep
// links to unknown targets can fall back gracefully.
export function focusTargetLabel(id: string): string | null {
  const groupId = groupIdOf(id);
  if (groupId !== null) {
    return modelIndex(dashboardModel()).groups.has(groupId) ? groupLabel(groupId) : null;
  }
  return entityInfo(id)?.label ?? loopLabel(id);
}

// The name of a loop focus: the pair, or how long the ring is. Null when the id
// is not a loop or names an entity the model does not have.
export function loopLabel(id: string): string | null {
  const members = loopMembersOf(id);
  if (!members) return null;
  const labels = members.map((member) => entityById(member)?.label);
  if (labels.some((label) => label === undefined)) return null;
  return members.length === 2 ? labels.join(' ↻ ') : `ring of ${members.length}`;
}

// ── Search index ──────────────────────────────────────────────────────────────
export interface SearchItem {
  id: string;
  label: string;
  kind: string;
  typeLabel: string;
  subtype: string | null;
  icon: IconRef | null;
  glyphShape: string;
  color: string;
  matchText: string;
}

// The entities a query matches, in index order unless the config asks for the
// best match first (config.view.rankExactMatches): then a label that IS the
// query leads, then labels that start with it, then the rest, each group still
// in index order. Without it, typing a whole name can leave that entity below
// longer names that merely contain it, or past the cut-off.
export function searchHits({
  index,
  query,
  limit
}: {
  index: readonly SearchItem[];
  query: string;
  limit: number;
}): SearchItem[] {
  const q = query.trim().toLowerCase();
  if (q === '') return [];
  const hits = index.filter((item) => item.matchText.includes(q));
  if (!dashboardConfig().view?.rankExactMatches) return hits.slice(0, limit);
  const rank = (item: SearchItem): number => {
    const label = item.label.toLowerCase();
    return label === q ? 0 : label.startsWith(q) ? 1 : 2;
  };
  return hits
    .map((item, i) => ({ item, i, rank: rank(item) }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .slice(0, limit)
    .map((entry) => entry.item);
}

// Flat index for fast substring search across every entity.
export function buildSearchIndex(): SearchItem[] {
  return dashboardModel().entities.map((entity) => {
    const kind = kindOfEntity(entity);
    return {
      id: entity.id,
      label: entity.label,
      kind: entity.kind,
      typeLabel: kind.typeLabel,
      subtype: entity.subtype ?? null,
      icon: entityIcon(entity),
      glyphShape: kind.glyph.shape,
      // A kind may ask to tint by domain (colorBy); everything else by its fill.
      color: kind.colorBy === 'domain' ? domainColor(entity.domains) : entityFill(entity),
      matchText: (entity.searchText ?? `${entity.label} ${entity.id}`).toLowerCase()
    };
  });
}
