// The seam between the schema-neutral dashboard core and whichever estate it
// renders. Everything that names a specific estate — kinds, facets, their
// vocabulary, lenses, launchpad copy, branding — lives in a DashboardConfig
// supplied by the page entrypoint, never imported by the core, so any site can
// pass its own config and model without touching this package.
//
// Kinds, facets, edge kinds and flags are open string keys defined here. Every
// estate-specific feature (facet scope dimensions, flags, the
// overlay, the legend, the leaderboard, inspect sections) is optional: a config
// that omits one gets a dashboard without it, not an empty placeholder.
//
// The config and model are injected once, before the client entry point is
// imported. Most modules read them lazily at call time; the entry point itself
// builds its initial view state from the config as it is imported, so injecting
// after that import would render with no config at all.

import type cytoscape from 'cytoscape';

import type { DashboardModel, Edge, Entity } from './model.ts';

import { modelIndex } from './model.ts';

export interface IconRef {
  key: string;
  color: string;
}

export type GlyphShape = 'ellipse' | 'roundrect' | 'hex' | 'diamond';

// One rail/table/browse swatch. The same glyph classes the canvas legend uses,
// so every surface teaches one visual encoding.
export interface GlyphSpec {
  shape: GlyphShape;
  color: string;
  dim?: boolean;
}

export interface SubtypeConfig {
  color: string;
  icon?: IconRef;
}

export interface KindConfig {
  key: string;
  // Rail row label.
  label: string;
  // A key into config.sections: which rail section the row belongs to.
  section: string;
  // The rail row's swatches, in display order (a group of subtypes shows one each).
  rail: GlyphSpec[];
  // The table and browse-list glyph; colour comes from the entity's subtype or the kind.
  glyph: { shape: GlyphShape; dim?: boolean };
  // Overrides the glyph in the rail's browse lists where it differs from the table's.
  browseGlyph?: { shape: GlyphShape; dim?: boolean };
  defaultVisible: boolean;
  // The word shown in search results and the inspect header (subtype wins in search).
  typeLabel: string;
  // Canvas fill and search-result colour unless a subtype overrides it.
  color: string;
  // 'domain' tints search results by the entity's first domain instead of the fill.
  colorBy?: 'domain' | 'fill';
  // Canvas border: the first domain's colour, or none. Ignored for external kinds.
  border: 'domain' | 'none';
  // Marks a kind the estate does not own: hidden-by-default overlay, a dashed
  // boundary border in this colour, and boundary-styled edges touching it.
  external?: { borderColor: string };
  icon?: IconRef;
  subtypes?: Record<string, SubtypeConfig>;
  canvas: {
    // The cytoscape data.type, which config.canvas.nodeStyles selectors match.
    type: string;
    shape: string;
    // Emitted as data.subtype when defined (null is an explicit "none"), omitted
    // when undefined, so a selector keyed on it only ever sees kinds that opt in.
    subtype?: string | null;
    // Emits data.iconUri (the subtype's icon, or '' when false) when defined.
    iconFromSubtype?: boolean;
    // Splits the label at the first "/" onto two lines.
    wrapLabel?: boolean;
  };
}

export interface SectionConfig {
  key: string;
  title: string;
  // Browse-list groups of kind keys: each group is sorted together, and groups
  // are listed in this order.
  browse: string[][];
  // Lists the entity groups (compound containers) before the entities.
  groups?: boolean;
}

export interface FacetValueConfig {
  key: string;
  label: string;
  color: string;
  // Absent means visible in the default scope.
  defaultVisible?: boolean;
  // Canvas outline ring for the facet marked config.canvas.outlineFacet.
  outline?: { width: number; opacity?: number };
}

export interface FacetRailConfig {
  title: string;
  // Becomes the row checkbox's data-<attr> and the focus key prefix.
  attr: string;
  // The URL query parameter listing the facet's ON values.
  urlParam: string;
  // An info icon beside the section title, with this plain-text tooltip.
  info?: { ariaLabel: string; text: string };
  rowLabel: 'key' | 'label';
  // Repeats the label as the row label's tooltip.
  labelTitle?: boolean;
  swatchClass: string;
  countNoun: string;
  countSubject: 'key' | 'label';
}

export interface FacetConfig {
  id: string;
  label: string;
  values: FacetValueConfig[];
  // Informational: the kinds the facet applies to.
  appliesTo?: string[];
  // Present makes the facet a scope dimension with a rail section and URL param.
  rail?: FacetRailConfig;
}

export interface FlagItemConfig {
  key: string;
  // The entity facet whose presence sets the flag.
  facet: string;
  label: string;
  color: string;
}

// Independent has-it/doesn't-have-it booleans (unlike a facet's value enum),
// rendered as one rail section and one URL parameter.
export interface FlagsConfig {
  title: string;
  attr: string;
  urlParam: string;
  items: FlagItemConfig[];
}

export interface EdgeKindVisual {
  lineStyle: 'solid' | 'dotted' | 'dashed';
  width: number;
  opacity: number;
  legendWidth: number;
  legendOpacity: number;
  dashPattern?: [number, number];
}

export interface EdgeKindConfig {
  key: string;
  label: string;
  // The kind an edge without one belongs to.
  default?: boolean;
  // Always drawn, with no rail toggle.
  always?: boolean;
  defaultOn?: boolean;
  // Counts toward blast radius and connection counts.
  blastRadius: boolean;
  countNoun: string;
  visual: EdgeKindVisual;
  // Line colour on the canvas, for an estate where colour says what kind of link
  // it is. Wins over the indirect colour and any facet colouring; absent keeps
  // the core's colours.
  color?: string;
  // A short glyph shown before the count of what the edge carries (Edge.carries),
  // as a badge on the line. Absent draws no badge.
  badge?: string;
  // The words for this kind on a connection in the inspect panel, where the key
  // is an identifier and not something to read. Absent shows the key, and the
  // default kind stays unlabelled.
  chip?: string;
}

// How a facet value draws a line, the same in the graph, the flow lanes and the
// matrix. Line pattern is its own channel so it never competes with colour.
export interface EdgeLineConfig {
  // 'light' is solid but thinner and fainter.
  pattern: 'solid' | 'light' | 'dashed';
  // A glyph drawn on the line (a "?" for a guess, a tick for checked).
  mark?: { text: string; color: string };
}

export interface EdgeFacetValueConfig {
  key: string;
  label: string;
  title?: string;
  color?: string;
  line?: EdgeLineConfig;
  // Links with this value are counted in each view's review chip and listed in
  // the link table it opens.
  needsReview?: boolean;
}

export interface EdgeFacetRailConfig {
  title: string;
  // Becomes the row checkbox's data-<attr> and the focus key prefix.
  attr: string;
  // The URL query parameter listing the facet's ON values.
  urlParam: string;
  info?: { ariaLabel: string; text: string };
}

export interface EdgeFacetConfig {
  id: string;
  label: string;
  // Chip class: conn-badge-<badgeClass> and conn-badge-<badgeClass>-<value>.
  badgeClass?: string;
  values: EdgeFacetValueConfig[];
  // Present makes the facet a scope dimension for links: a rail section and a URL
  // param, filtering every renderer. A link without a value is never excluded.
  rail?: EdgeFacetRailConfig;
  // The noun of the review chip ("unchecked" gives "3 unchecked links in this
  // view"). Only meaningful when a value sets needsReview.
  reviewNoun?: string;
}

// One group of the things that travel in the flow view, keyed by the message
// entity's subtype: its colour, its glyph and the estate's words for it.
export interface FlowMessageStyle {
  color: string;
  glyph: 'diamond' | 'square' | 'circle';
  // Group headings in the lanes ("Tasks sent", "Tasks taken").
  emitted: string;
  received: string;
  // Matrix legend wording ("sends", "takes").
  emitVerb: string;
  receiveVerb: string;
}

// A direct actor-to-actor edge kind the flow view lists beside the messages (a
// request travels from the edge's `from` to its `to`).
export interface FlowDirectConfig {
  kind: string;
  color: string;
  // Group headings on the focused actor's inbound and outbound sides.
  received: string;
  made: string;
  // Row label for an edge that carries nothing.
  unnamed: string;
}

// The flow renderer: lanes and a matrix that read left to right, for estates
// where things are sent into a shared medium and read out of it. It names roles,
// never technologies, so the estate's own words stay in its config.
export interface FlowConfig {
  // Kinds that send and receive. A focus on one opens its flow.
  actors: string[];
  // Kinds of the things that travel.
  messages: string[];
  // Kinds of what they travel over; rows are grouped by these.
  channels: string[];
  // Edge kinds meaning "the actor (from) emits the message (to)", and "the actor
  // (from) receives the message (to)". The channel is the edge's `via`.
  emits: string[];
  receives: string[];
  direct?: FlowDirectConfig[];
  // Edge kinds from an actor to a channel it is bound to with nothing using the
  // binding: the matrix flags that actor's column header.
  unusedBindings?: { kinds: string[]; label: string };
  // A channel with more actors than this opens as the matrix, otherwise as
  // lanes, and is open by default in the unfocused matrix. Defaults to 8.
  matrixThreshold?: number;
  // Message subtype to its look and words. A subtype with no entry falls back to
  // the message kind's colour and neutral wording.
  messageStyles?: Record<string, FlowMessageStyle>;
  labels: {
    // The channel noun in headings ("queue").
    channel: string;
    actor: string;
    message: string;
    noSender: string;
    noReceiver: string;
    // After the count of messages an actor sends to itself: "1 message <one>",
    // "3 messages <many>". Two forms because the verb agrees with the count.
    inside: { one: string; many: string };
    // The letters in a matrix cell for an actor that emits into, and receives
    // from, the channel. Default "E" and "R" (emit, receive), the names of
    // the two roles here; a site sets its own domain's words.
    cellLetters?: { emit: string; receive: string };
  };
}

// A header popover of fixed content, always reachable.
export interface PopoverConfig {
  buttonLabel: string;
  title: string;
  dialogLabel: string;
  // Trusted site-authored HTML, inserted as markup without escaping. Never build
  // it from model data or anything a reader can influence.
  contentHTML: string;
}

export interface LensConfig {
  label: string;
  description: string;
  types: string[];
  // Omitted keys fall back to their default visibility.
  edges?: Record<string, boolean>;
  facets?: Record<string, string[]>;
  flags?: Record<string, boolean>;
  // Initial table ordering when the lens is entered from the launchpad.
  tableSort?: { key: string; dir: 'asc' | 'desc' };
}

export interface LaunchpadCardConfig {
  // Becomes the card's data-card attribute.
  id: string;
  title: string;
  subtitle: string;
  // 'prime-search' asks the user to pick an entity first (the lens is applied
  // to the focus view); 'lens' goes straight to the scoped view.
  action: 'prime-search' | 'lens';
  lens: string;
  // The renderer a 'lens' card opens in. Defaults to the table.
  renderer?: 'table' | 'graph' | 'flow';
}

export interface FacetTileConfig {
  facet: string;
  title: string;
  // Becomes data-<attr>-tile on each tile.
  attr: string;
  // Rendered as an HTML comment above the row, for maintainers reading the page source.
  note?: string;
}

export interface TableRow {
  entity: Entity;
  name: string;
  glyph: string;
  category: string;
  summary: string;
  dependents: number;
  dependencies: number;
  blast: number;
}

export interface TableColumnConfig {
  key: string;
  label: string;
  numeric?: boolean;
  // Absent makes the column unsortable.
  compare?: (a: TableRow, b: TableRow) => number;
  // The whole <td>: trusted site-authored HTML, inserted without escaping. The
  // function must escape every model value it puts in it (escapeHtml).
  cell: (row: TableRow) => string;
}

export interface InspectContext {
  entity: Entity;
}

export interface DashboardConfig {
  branding: {
    documentTitle: string;
    faviconHref: string;
    logoPath: string;
    logoFill: string;
    title: string;
    subtitle: string;
    // Placeholder of the header search box.
    searchPlaceholder: string;
  };
  // Omitted means the defaults.
  view?: {
    // Offer the View menu toggle that boxes entities by their secondary group
    // (Entity.repo). Defaults to true when any entity carries one.
    groupBySecondaryToggle?: boolean;
    // The words of that toggle. Defaults to "Group by secondary group".
    groupBySecondaryLabel?: string;
    // A scoped (unfocused) graph with more nodes than this shows the guardrail
    // instead of drawing. Defaults to 30.
    guardrailLimit?: number;
    // The layout a focus view opens in. Defaults to 'dagre' (a ranked tree); an
    // estate whose focus targets can have dozens of same-rank neighbours picks
    // 'cose' so they do not stack in one column.
    focusLayout?: 'dagre' | 'cose';
    // The layout a scoped (unfocused) graph opens in. Defaults to 'cose'; an
    // estate whose links all point at the dependency, with mutual pairs merged,
    // has no loops for a ranked layout to break and reads better as 'dagre'.
    scopedLayout?: 'dagre' | 'cose';
    // Search lists a label equal to the query first, then labels starting with
    // it. Absent keeps model order.
    rankExactMatches?: boolean;
    // The most a fit may magnify the canvas. Absent fits the drawing to the
    // window whatever its size, so one lone node fills the screen.
    maxFitZoom?: number;
  };
  launchpad: {
    subtitle: string;
    // The prompt under the hero search once a "pick an X" card is clicked.
    // Defaults to the core's own wording.
    searchHint?: string;
    // The words the blast-radius leaderboard's subtitle uses for what the chain
    // runs through ("runtime dependencies"), replacing the whole generated
    // phrase. Defaults to the blastRadius edge kinds' labels joined by "or",
    // then "dependencies"; an empty or blank value counts as unset.
    blastChainLabel?: string;
    cards: LaunchpadCardConfig[];
    // One tile row per facet, routing to the table filtered to one value.
    facetTiles?: FacetTileConfig[];
    // The blast-radius leaderboard also admits any entity carrying one of
    // these facet values, so an entity the config marks as important is listed even when
    // nothing depends on it.
    leaderboard?: {
      facet: string;
      values: string[];
      sort: { key: string; dir: 'asc' | 'desc' };
    };
  };
  kinds: KindConfig[];
  sections: SectionConfig[];
  facets?: FacetConfig[];
  flags?: FlagsConfig;
  edgeKinds: EdgeKindConfig[];
  edgeFacets?: EdgeFacetConfig[];
  lenses: Record<string, LensConfig>;
  lensOrder: string[];
  iconPaths: Record<string, string>;
  groupLabels?: Record<string, string>;
  canvas: {
    // The facet whose value draws as an outline ring (node data: outline,
    // outlineColor, outlineIndex).
    outlineFacet?: string;
    // Cytoscape rules for node types, inserted after the base node rule.
    nodeStyles: cytoscape.StylesheetStyle[];
    // Rules for edges, placed after the edge-kind rules. Presence also puts each
    // edge's facet values on the cytoscape edge as data.facet_<facetId>, so a
    // rule can key on them (edge[facet_sure = "guess"]); a config
    // without edgeStyles gets no such data.
    edgeStyles?: cytoscape.StylesheetStyle[];
    relationStyles?: Record<string, { color: string; width: number; opacity: number }>;
    // Two entities that depend on each other through these edge kinds are drawn
    // as one double-headed edge, and the rail lists every such pair and any
    // longer ring under railTitle.
    mergeMutual?: { kinds: string[]; label: string; color: string; railTitle: string };
    // The hover sentence for an edge. Absent keeps the core's "role · kind · via".
    edgeTooltip?: (edge: Edge) => string;
    // Keeps every line readable as its own link: two lines between the same pair
    // bow to opposite sides instead of one covering the other, a line joins the
    // facing sides of its two nodes and bends around any node it would otherwise
    // pass behind (where it reads as that node's link), the ranked layout leaves
    // room between ranks for them, and a hovered line lights its two ends.
    untangle?: boolean;
    // Marks a node drawn with no line because everything it is linked to is
    // outside the view, with how many links that is. Without it such a node is
    // indistinguishable from one that has no links at all.
    markOutsideLinks?: boolean;
  };
  // A View menu overlay: marks every entity carrying the flag (node data
  // overlay = 1) and greys out everything that transitively depends on one
  // (impacted = 1).
  overlay?: { flag: string; toggleLabel: string; toggleTitle: string };
  // A header popover explaining the config's own vocabulary (what the outline
  // colours mean, say).
  legend?: PopoverConfig;
  // A second header popover, for what a reader must know about the data itself
  // (what it does not cover).
  notes?: PopoverConfig;
  flow?: FlowConfig;
  table: {
    scope: TableColumnConfig[];
    blast: TableColumnConfig[];
  };
  inspect?: {
    // Each returns trusted site-authored HTML (or '') placed between the entity
    // header and its connections, without escaping. The function must escape
    // every model value it puts in it; the same holds for detail and
    // connectionDetails below.
    sections: ((ctx: InspectContext) => string)[];
    // The entity's own detail block (links, location, owners…), placed after the sections.
    detail?: (ctx: InspectContext) => string;
    // Extra lines inside each connection item, one trusted HTML string per line.
    connectionDetails?: (edge: Edge) => string[];
    // The headings of the two connection lists for one entity, where "Depends
    // on" and "Used by" would misdescribe its links (what a channel delivers to
    // does not depend on it in that direction). Absent, or a side left out,
    // keeps the core's words.
    connectionTitles?: (ctx: InspectContext) => { out?: string; in?: string };
    // The chip on a connection that routes through other entities (Edge.via).
    // Defaults to "INDIRECT", titled "Routes through another entity".
    indirectBadge?: { label: string; title: string };
  };
  // Extra columns of the link table the review chip opens; each returns a whole
  // <td> of trusted site-authored HTML (escape model values inside it).
  linkTable?: { columns: { label: string; cell: (edge: Edge) => string }[] };
  // The page shell. Omitted means lang "en" and no web fonts.
  page?: {
    // The html element's lang attribute.
    lang?: string;
    // Load the stylesheet's display fonts (Syne, JetBrains Mono) from Google
    // Fonts. Off by default so a page makes no third-party request unless the
    // site chooses to; without them the sheet falls back to system fonts.
    googleFonts?: boolean;
  };
}

let currentConfig: DashboardConfig | null = null;
let currentModel: DashboardModel | null = null;

// Validates before storing so a bad config or model fails at injection with
// every problem listed, not later as a half-rendered page.
export function setDashboard({
  config,
  model
}: {
  config: DashboardConfig;
  model: DashboardModel;
}): void {
  validateDashboard({ config, model });
  currentConfig = config;
  currentModel = model;
}

export function dashboardConfig(): DashboardConfig {
  if (!currentConfig) {
    throw new Error('Dashboard config not set: call setDashboard before rendering');
  }
  return currentConfig;
}

export function dashboardModel(): DashboardModel {
  if (!currentModel) {
    throw new Error('Dashboard model not set: call setDashboard before rendering');
  }
  return currentModel;
}

export function kindConfig(key: string): KindConfig | undefined {
  return dashboardConfig().kinds.find((k) => k.key === key);
}

export function typeRowKeys(): string[] {
  return dashboardConfig().kinds.map((k) => k.key);
}

export function domainKeys(): string[] {
  return dashboardModel().domains.map((d) => d.id);
}

export function domainColorOf(domain: string): string | undefined {
  return modelIndex(dashboardModel()).domainColors.get(domain);
}

// The label a domain shows under (rail rows, chips); an unknown id shows as itself.
export function domainLabelOf(domain: string): string {
  return dashboardModel().domains.find((d) => d.id === domain)?.label ?? domain;
}

// Facets that are scope dimensions (have a rail section).
export function scopeFacets(): (FacetConfig & { rail: FacetRailConfig })[] {
  const out: (FacetConfig & { rail: FacetRailConfig })[] = [];
  for (const facet of dashboardConfig().facets ?? []) {
    if (facet.rail) out.push({ ...facet, rail: facet.rail });
  }
  return out;
}

// Edge facets that are scope dimensions (have a rail section).
export function railEdgeFacets(): (EdgeFacetConfig & { rail: EdgeFacetRailConfig })[] {
  const out: (EdgeFacetConfig & { rail: EdgeFacetRailConfig })[] = [];
  for (const facet of dashboardConfig().edgeFacets ?? []) {
    if (facet.rail) out.push({ ...facet, rail: facet.rail });
  }
  return out;
}

// The edge facet whose values set the line pattern: the first that defines one.
export function lineFacet(config: DashboardConfig): EdgeFacetConfig | undefined {
  return (config.edgeFacets ?? []).find((f) => f.values.some((v) => v.line !== undefined));
}

// The edge facet whose values mark links for review, with its values.
export function reviewFacet(
  config: DashboardConfig
): { facet: EdgeFacetConfig; values: ReadonlySet<string> } | undefined {
  for (const facet of config.edgeFacets ?? []) {
    const values = facet.values.filter((v) => v.needsReview).map((v) => v.key);
    if (values.length > 0) return { facet, values: new Set(values) };
  }
  return undefined;
}

// Whether the edge carries a value marked for review.
export function edgeNeedsReview(edge: Edge): boolean {
  const review = reviewFacet(dashboardConfig());
  const value = review ? edge.facets?.[review.facet.id] : undefined;
  return value !== undefined && review !== undefined && review.values.has(value);
}

// URL parameters the core itself owns; a config's own params must avoid them.
const RESERVED_PARAMS = ['t', 'e', 'd', 'y', 'o', 'v', 'f', 'r'];

export function defaultEdgeKind(config: DashboardConfig = dashboardConfig()): EdgeKindConfig {
  const kinds = config.edgeKinds;
  const found = kinds.find((k) => k.default) ?? kinds[0];
  if (!found) throw new Error('Dashboard config has no edge kinds');
  return found;
}

export function edgeKindOf(edge: Edge): string {
  return edge.kind ?? defaultEdgeKind().key;
}

export function edgeKindConfig(key: string): EdgeKindConfig | undefined {
  return dashboardConfig().edgeKinds.find((k) => k.key === key);
}

// Config and model keys index plain objects (scope rows, facet records). A key
// of "__proto__", "constructor" or "prototype" would reach Object.prototype
// instead of an own property, so the validator rejects them as keys at build
// time, and a write keyed by a facet id still skips them.
const PROTOTYPE_KEYS = ['__proto__', 'constructor', 'prototype'];

export function isPrototypeKey(key: string): boolean {
  return PROTOTYPE_KEYS.includes(key);
}

// Entity ids share one id space with the ids the dashboard makes for itself: a
// group's focus id ("group:", read before any entity id) and the canvas's group
// boxes ("secondary:"), merged mutual edges ("mutual:") and edges ("e" and a
// number). An entity with such an id could never be opened, or would push another
// element off the canvas. ("loop:" is not reserved: an entity id wins over a loop
// reading.)
const RESERVED_ID_PREFIXES = ['group:', 'mutual:', 'secondary:'];
const CANVAS_EDGE_ID = /^e\d+$/;

function reservedKeyProblems({
  keys,
  where
}: {
  keys: readonly string[];
  where: string;
}): string[] {
  return keys
    .filter(isPrototypeKey)
    .map((k) => `${where}: "${k}" is reserved and cannot be used as a key`);
}

// Edge kinds with a rail toggle, in config order.
export function toggleEdgeKinds(): EdgeKindConfig[] {
  return dashboardConfig().edgeKinds.filter((k) => !k.always);
}

// Collects every internal-reference problem rather than stopping at the first,
// so one run shows the whole list of what to fix.
export function validateConfig(config: DashboardConfig): void {
  const problems = collectConfigProblems(config);
  if (problems.length > 0) {
    throw new Error(`Invalid dashboard config:\n - ${problems.join('\n - ')}`);
  }
}

export function validateDashboard({
  config,
  model
}: {
  config: DashboardConfig;
  model: DashboardModel;
}): void {
  const problems = [...collectConfigProblems(config), ...collectModelProblems({ config, model })];
  if (problems.length > 0) {
    throw new Error(`Invalid dashboard config:\n - ${problems.join('\n - ')}`);
  }
}

function collectConfigProblems(config: DashboardConfig): string[] {
  const problems: string[] = [];
  const check = ({ ok, message }: { ok: boolean; message: string }): void => {
    if (!ok) problems.push(message);
  };
  const unique = ({ keys, where }: { keys: string[]; where: string }): void => {
    check({ ok: new Set(keys).size === keys.length, message: `${where}: keys must be unique` });
  };

  const sectionKeys = config.sections.map((s) => s.key);
  unique({ keys: sectionKeys, where: 'sections' });
  const kindKeys = config.kinds.map((k) => k.key);
  check({ ok: kindKeys.length > 0, message: 'kinds: at least one kind is required' });
  unique({ keys: kindKeys, where: 'kinds' });
  const kinds = new Set(kindKeys);
  for (const kind of config.kinds) {
    check({
      ok: sectionKeys.includes(kind.section),
      message: `kinds: "${kind.key}" names unknown section "${kind.section}"`
    });
  }
  for (const section of config.sections) {
    for (const key of section.browse.flat()) {
      check({
        ok: kinds.has(key),
        message: `sections: "${section.key}" browses unknown kind "${key}"`
      });
    }
  }

  const facets = config.facets ?? [];
  unique({ keys: facets.map((f) => f.id), where: 'facets' });
  const facetValues = new Map<string, Set<string>>();
  for (const facet of facets) {
    facetValues.set(facet.id, new Set(facet.values.map((v) => v.key)));
    unique({ keys: facet.values.map((v) => v.key), where: `facets.${facet.id}.values` });
    for (const value of facet.values) {
      check({
        ok: value.label !== '' && value.color !== '',
        message: `facets.${facet.id}: value "${value.key}" needs a label and a colour`
      });
    }
    for (const kind of facet.appliesTo ?? []) {
      check({
        ok: kinds.has(kind),
        message: `facets.${facet.id}: appliesTo names unknown kind "${kind}"`
      });
    }
  }
  if (config.canvas.outlineFacet !== undefined) {
    check({
      ok: facetValues.has(config.canvas.outlineFacet),
      message: `canvas.outlineFacet: unknown facet "${config.canvas.outlineFacet}"`
    });
  }

  const edgeKindKeys = config.edgeKinds.map((k) => k.key);
  check({ ok: edgeKindKeys.length > 0, message: 'edgeKinds: at least one edge kind is required' });
  unique({ keys: edgeKindKeys, where: 'edgeKinds' });
  check({
    ok: config.edgeKinds.filter((k) => k.default).length <= 1,
    message: 'edgeKinds: at most one default edge kind'
  });
  const toggleable = new Set(config.edgeKinds.filter((k) => !k.always).map((k) => k.key));

  const flagKeys = new Set((config.flags?.items ?? []).map((i) => i.key));
  for (const item of config.flags?.items ?? []) {
    check({
      ok: item.label !== '' && item.color !== '',
      message: `flags: "${item.key}" needs a label and a colour`
    });
  }
  const guardrail = config.view?.guardrailLimit;
  check({
    ok: guardrail === undefined || (Number.isInteger(guardrail) && guardrail >= 1),
    message: 'view.guardrailLimit: must be a whole number, 1 or more'
  });
  if (config.overlay) {
    check({
      ok: flagKeys.has(config.overlay.flag),
      message: `overlay: unknown flag "${config.overlay.flag}"`
    });
  }

  const params = [
    ...facets.flatMap((f) => (f.rail ? [f.rail.urlParam] : [])),
    ...(config.flags ? [config.flags.urlParam] : []),
    ...(config.edgeFacets ?? []).flatMap((f) => (f.rail ? [f.rail.urlParam] : []))
  ];
  check({
    ok: new Set([...params, ...RESERVED_PARAMS]).size === params.length + RESERVED_PARAMS.length,
    message: `URL parameters: facet and flag params must be unique and not reuse ${RESERVED_PARAMS.join(', ')}`
  });

  // An attr becomes part of an attribute NAME (data-<attr>), where escaping
  // cannot help: a space or "=" would start a new attribute.
  const attrs = [
    ...facets.flatMap((f) => (f.rail ? [f.rail.attr] : [])),
    ...(config.flags ? [config.flags.attr] : []),
    ...(config.edgeFacets ?? []).flatMap((f) => (f.rail ? [f.rail.attr] : [])),
    ...(config.launchpad.facetTiles ?? []).map((t) => t.attr)
  ];
  for (const attr of attrs) {
    check({
      ok: /^[a-z][a-z0-9-]*$/.test(attr),
      message: `attr "${attr}": use lowercase letters, digits and dashes only`
    });
  }

  const columnKeys = new Set([...config.table.scope, ...config.table.blast].map((c) => c.key));
  unique({ keys: config.table.scope.map((c) => c.key), where: 'table.scope' });
  unique({ keys: config.table.blast.map((c) => c.key), where: 'table.blast' });

  const lensKeys = Object.keys(config.lenses);
  for (const key of config.lensOrder) {
    check({ ok: key in config.lenses, message: `lensOrder: "${key}" has no lens definition` });
  }
  check({
    ok: lensKeys.length === config.lensOrder.length,
    message: 'lenses: every lens must appear exactly once in lensOrder'
  });
  for (const key of lensKeys) {
    const lens = config.lenses[key];
    if (!lens) continue;
    for (const t of lens.types) {
      check({ ok: kinds.has(t), message: `lenses.${key}: unknown kind "${t}"` });
    }
    for (const e of Object.keys(lens.edges ?? {})) {
      check({
        ok: toggleable.has(e),
        message: `lenses.${key}: unknown toggleable edge kind "${e}"`
      });
    }
    for (const [facetId, values] of Object.entries(lens.facets ?? {})) {
      const known = facetValues.get(facetId);
      check({ ok: known !== undefined, message: `lenses.${key}: unknown facet "${facetId}"` });
      for (const v of values) {
        check({
          ok: known?.has(v) === true,
          message: `lenses.${key}: facet "${facetId}" has no value "${v}"`
        });
      }
    }
    for (const f of Object.keys(lens.flags ?? {})) {
      check({ ok: flagKeys.has(f), message: `lenses.${key}: unknown flag "${f}"` });
    }
    if (lens.tableSort) {
      check({
        ok: columnKeys.has(lens.tableSort.key),
        message: `lenses.${key}: tableSort names unknown column "${lens.tableSort.key}"`
      });
    }
  }

  for (const card of config.launchpad.cards) {
    check({
      ok: config.lensOrder.includes(card.lens),
      message: `launchpad.cards: card "${card.id}" names unknown lens "${card.lens}"`
    });
    check({
      ok: card.renderer !== 'flow' || config.flow !== undefined,
      message: `launchpad.cards: card "${card.id}" opens the flow renderer but the config has no flow block`
    });
  }
  for (const tile of config.launchpad.facetTiles ?? []) {
    check({
      ok: facets.some((f) => f.id === tile.facet && f.rail),
      message: `launchpad.facetTiles: "${tile.facet}" is not a scope facet`
    });
  }
  const board = config.launchpad.leaderboard;
  if (board) {
    const known = facetValues.get(board.facet);
    check({
      ok: known !== undefined,
      message: `launchpad.leaderboard: unknown facet "${board.facet}"`
    });
    for (const v of board.values) {
      check({
        ok: known?.has(v) === true,
        message: `launchpad.leaderboard: facet "${board.facet}" has no value "${v}"`
      });
    }
    check({
      ok: config.table.blast.some((c) => c.key === board.sort.key),
      message: `launchpad.leaderboard: sort names unknown column "${board.sort.key}"`
    });
  }

  problems.push(
    ...reservedKeyProblems({ keys: kindKeys, where: 'kinds' }),
    ...reservedKeyProblems({ keys: edgeKindKeys, where: 'edgeKinds' }),
    ...reservedKeyProblems({ keys: [...flagKeys], where: 'flags' }),
    ...reservedKeyProblems({ keys: facets.map((f) => f.id), where: 'facets' }),
    ...facets.flatMap((f) =>
      reservedKeyProblems({ keys: f.values.map((v) => v.key), where: `facets.${f.id}.values` })
    ),
    ...reservedKeyProblems({
      keys: (config.edgeFacets ?? []).map((f) => f.id),
      where: 'edgeFacets'
    }),
    ...(config.edgeFacets ?? []).flatMap((f) =>
      reservedKeyProblems({
        keys: f.values.map((v) => v.key),
        where: `edgeFacets.${f.id}.values`
      })
    )
  );

  unique({ keys: (config.edgeFacets ?? []).map((f) => f.id), where: 'edgeFacets' });
  for (const facet of config.edgeFacets ?? []) {
    unique({ keys: facet.values.map((v) => v.key), where: `edgeFacets.${facet.id}.values` });
    for (const value of facet.values) {
      check({
        ok: value.label !== '',
        message: `edgeFacets.${facet.id}: value "${value.key}" needs a label`
      });
    }
    check({
      ok: facet.reviewNoun !== undefined || !facet.values.some((v) => v.needsReview),
      message: `edgeFacets.${facet.id}: a value needs review but the facet has no reviewNoun`
    });
  }
  check({
    ok: (config.edgeFacets ?? []).filter((f) => f.values.some((v) => v.line)).length <= 1,
    message: 'edgeFacets: at most one facet may set line patterns'
  });

  for (const kind of config.canvas.mergeMutual?.kinds ?? []) {
    check({
      ok: edgeKindKeys.includes(kind),
      message: `canvas.mergeMutual: unknown edge kind "${kind}"`
    });
  }

  problems.push(...collectFlowProblems({ config, kinds, edgeKinds: new Set(edgeKindKeys) }));

  return problems;
}

// The flow block names kinds and edge kinds by role; each name must exist, and a
// kind can only play one role, otherwise the lanes could not tell a sender from
// what it sends.
function collectFlowProblems({
  config,
  kinds,
  edgeKinds
}: {
  config: DashboardConfig;
  kinds: ReadonlySet<string>;
  edgeKinds: ReadonlySet<string>;
}): string[] {
  const flow = config.flow;
  if (!flow) return [];
  const problems: string[] = [];
  const roles: [string, string[]][] = [
    ['actors', flow.actors],
    ['messages', flow.messages],
    ['channels', flow.channels]
  ];
  for (const [role, keys] of roles) {
    if (keys.length === 0) problems.push(`flow.${role}: at least one kind is required`);
    for (const key of keys) {
      if (!kinds.has(key)) problems.push(`flow.${role}: unknown kind "${key}"`);
    }
  }
  const allRoleKinds = roles.flatMap(([, keys]) => keys);
  if (new Set(allRoleKinds).size !== allRoleKinds.length) {
    problems.push('flow: a kind may be an actor, a message or a channel, not more than one');
  }
  const edgeRoles: [string, string[]][] = [
    ['emits', flow.emits],
    ['receives', flow.receives],
    ['direct', (flow.direct ?? []).map((d) => d.kind)],
    ['unusedBindings', flow.unusedBindings?.kinds ?? []]
  ];
  for (const [role, keys] of edgeRoles) {
    for (const key of keys) {
      if (!edgeKinds.has(key)) problems.push(`flow.${role}: unknown edge kind "${key}"`);
    }
  }
  if (flow.emits.length === 0) problems.push('flow.emits: at least one edge kind is required');
  if (flow.receives.length === 0) {
    problems.push('flow.receives: at least one edge kind is required');
  }
  const allEdgeRoles = edgeRoles.flatMap(([, keys]) => keys);
  if (new Set(allEdgeRoles).size !== allEdgeRoles.length) {
    problems.push(
      'flow: an edge kind may play only one of emits, receives, direct, unusedBindings'
    );
  }
  if (flow.matrixThreshold !== undefined && !(flow.matrixThreshold >= 1)) {
    problems.push('flow.matrixThreshold: must be 1 or more');
  }
  return problems;
}

function collectModelProblems({
  config,
  model
}: {
  config: DashboardConfig;
  model: DashboardModel;
}): string[] {
  const problems: string[] = [];
  const kinds = new Map(config.kinds.map((k) => [k.key, k]));
  const facets = new Map(
    (config.facets ?? []).map((f) => [f.id, new Set(f.values.map((v) => v.key))])
  );
  const domains = new Set(model.domains.map((d) => d.id));
  const ids = new Set<string>();
  const edgeKinds = new Set(config.edgeKinds.map((k) => k.key));
  const edgeFacets = new Map(
    (config.edgeFacets ?? []).map((f) => [f.id, new Set(f.values.map((v) => v.key))])
  );

  problems.push(...reservedKeyProblems({ keys: [...domains], where: 'domains' }));
  for (const entity of model.entities) {
    if (ids.has(entity.id)) problems.push(`entities: duplicate id "${entity.id}"`);
    for (const prefix of RESERVED_ID_PREFIXES) {
      if (entity.id.startsWith(prefix))
        problems.push(`entities: "${entity.id}" starts with the reserved prefix "${prefix}"`);
    }
    if (CANVAS_EDGE_ID.test(entity.id))
      problems.push(`entities: "${entity.id}" has the reserved form "e" and a number`);
    ids.add(entity.id);
    const kind = kinds.get(entity.kind);
    if (!kind) {
      problems.push(`entities: "${entity.id}" has unknown kind "${entity.kind}"`);
      continue;
    }
    if (entity.subtype !== undefined && !(kind.subtypes && entity.subtype in kind.subtypes)) {
      problems.push(
        `entities: "${entity.id}" has subtype "${entity.subtype}" not defined on kind "${kind.key}"`
      );
    }
    for (const d of entity.domains) {
      if (!domains.has(d)) problems.push(`entities: "${entity.id}" names unknown domain "${d}"`);
    }
    for (const [facetId, value] of Object.entries(entity.facets)) {
      const known = facets.get(facetId);
      // Flag facets are not in config.facets; only facets the config declares are checked.
      if (known && !known.has(value)) {
        problems.push(
          `entities: "${entity.id}" has facet "${facetId}" value "${value}" the config does not define`
        );
      }
    }
  }
  for (const edge of model.edges) {
    for (const end of [edge.from, edge.to]) {
      if (!ids.has(end))
        problems.push(`edges: ${edge.from} -> ${edge.to} names unknown entity "${end}"`);
    }
    for (const via of edge.via ?? []) {
      if (!ids.has(via))
        problems.push(`edges: ${edge.from} -> ${edge.to} routes via unknown entity "${via}"`);
    }
    if (edge.kind !== undefined && !edgeKinds.has(edge.kind)) {
      problems.push(`edges: ${edge.from} -> ${edge.to} has unknown edge kind "${edge.kind}"`);
    }
    for (const [facetId, value] of Object.entries(edge.facets ?? {})) {
      const known = edgeFacets.get(facetId);
      if (!known)
        problems.push(`edges: ${edge.from} -> ${edge.to} has unknown edge facet "${facetId}"`);
      else if (!known.has(value)) {
        problems.push(
          `edges: ${edge.from} -> ${edge.to} has edge facet "${facetId}" value "${value}" the config does not define`
        );
      }
    }
  }
  return problems;
}
