// The schema-neutral data a dashboard renders: entities, edges and domains in
// one shape, produced by each site's own adapter from its source data. The core
// never learns where a model came from, so a new dataset only needs an adapter
// and a DashboardConfig — kinds and facets are open string keys defined by the
// config.

// A secondary grouping of entities (a repository, a team, a host…), optional
// on every entity. The View menu can box entities by it, and url is where its
// name links to.
export interface RepoRef {
  id: string;
  url: string;
  label: string;
}

export interface Entity {
  id: string;
  label: string;
  // A key into config.kinds.
  kind: string;
  // Finer than a kind, for kinds whose members differ in colour or icon (an
  // resource type, say). A key into the kind's config.subtypes.
  subtype?: string;
  domains: readonly string[];
  // Optional secondary group (see RepoRef). Entities without one are never boxed.
  repo?: RepoRef;
  // Compound grouping on the canvas and in the rail's browse lists. Entities
  // sharing a group id render inside one container when 2+ are visible.
  group?: string;
  // Table columns and search read these; both are plain text.
  category?: string;
  summary?: string;
  // What search matches against, lowercased on use. Defaults to the label and id.
  searchText?: string;
  // Facet id to value, e.g. { size: 'large' }. A value must be one the
  // facet's config lists; an entity the facet does not apply to omits the key.
  facets: Readonly<Record<string, string>>;
  // Excluded from the launchpad's domain-tile counts because the default scope
  // hides it too, so a tile never promises entities the view does not show.
  hiddenByDefault?: boolean;
}

export interface EdgeEvidence {
  label: string;
  detail?: string;
  url?: string;
}

export interface Edge {
  from: string;
  to: string;
  // A key into config.edgeKinds; absent means the config's default edge kind.
  kind?: string;
  // Free-form relationship name; absent means 'depends-on'. config.canvas.relationStyles
  // can restyle a relation.
  relation?: string;
  // Entities the dependency routes through (an indirect, data-plane edge).
  via?: readonly string[];
  // What travels over the edge, when the dependency is a set of things rather than
  // one fact: an entity id where the model has the entity (a message), plain text
  // otherwise (an endpoint path). The canvas shows the count as a badge, the
  // inspect panel and the flow view list the names.
  carries?: readonly string[];
  // A short warning about the link itself, in the estate's words (say, that
  // nothing automatic produced it). Drawn as a mark on the line and spelled out
  // wherever the link is listed, so it cannot be read as an ordinary link.
  caveat?: string;
  role: string;
  // Edge facet id to value (config.edgeFacets), e.g. { confidence: 'checked' }.
  facets?: Readonly<Record<string, string>>;
  evidence?: readonly EdgeEvidence[];
}

export interface Domain {
  id: string;
  label: string;
  color: string;
  description: string;
}

export interface DashboardModel {
  // Entity order is draw order on the canvas: containers first, then entities
  // in this order.
  entities: readonly Entity[];
  edges: readonly Edge[];
  domains: readonly Domain[];
}

export interface ModelIndex {
  byId: ReadonlyMap<string, Entity>;
  ids: readonly string[];
  // group id to its members, in model order.
  groups: ReadonlyMap<string, readonly Entity[]>;
  domainColors: ReadonlyMap<string, string>;
}

const indexes = new WeakMap<DashboardModel, ModelIndex>();

// The model is immutable for the page's lifetime, so each lookup table is built
// once per model object rather than per call.
export function modelIndex(model: DashboardModel): ModelIndex {
  const cached = indexes.get(model);
  if (cached) return cached;
  const byId = new Map<string, Entity>();
  const groups = new Map<string, Entity[]>();
  for (const entity of model.entities) {
    byId.set(entity.id, entity);
    if (entity.group) {
      const members = groups.get(entity.group) ?? [];
      members.push(entity);
      groups.set(entity.group, members);
    }
  }
  const index: ModelIndex = {
    byId,
    ids: model.entities.map((e) => e.id),
    groups,
    domainColors: new Map(model.domains.map((d) => [d.id, d.color]))
  };
  indexes.set(model, index);
  return index;
}

// Prefix of the focus id that stands for a whole group rather than an entity.
export const GROUP_FOCUS_PREFIX = 'group:';

export function groupIdOf(focusId: string): string | null {
  return focusId.startsWith(GROUP_FOCUS_PREFIX) ? focusId.slice(GROUP_FOCUS_PREFIX.length) : null;
}

// Prefix of the focus id that stands for a loop: a mutual pair or a longer ring,
// focused as one thing. A loop is a property of its members together, so
// focusing one member and leaving the reader to find the other loses it.
export const LOOP_FOCUS_PREFIX = 'loop:';

// Members are percent-encoded so "+" can join them whatever an id contains, and
// sorted so one loop has one id however its members were listed.
export function loopFocusId(members: readonly string[]): string {
  return LOOP_FOCUS_PREFIX + [...members].sort().map(encodeURIComponent).join('+');
}

// The members a loop focus id names, or null for any other id.
export function loopMembersOf(focusId: string): string[] | null {
  if (!focusId.startsWith(LOOP_FOCUS_PREFIX)) return null;
  // A link cut inside a member's escape cannot be decoded; it names no loop
  // rather than failing the page at start-up.
  let members: string[];
  try {
    members = focusId
      .slice(LOOP_FOCUS_PREFIX.length)
      .split('+')
      .filter((part) => part !== '')
      .map(decodeURIComponent);
  } catch {
    return null;
  }
  return members.length >= 2 ? members : null;
}
