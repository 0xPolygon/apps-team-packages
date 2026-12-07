// What the flow renderer draws, derived from the neutral model and config.flow.
//
// The model only says "this actor emits that message" and "this actor receives
// that message" (edge kinds the config assigns those roles), each through a
// channel (the edge's `via`). Everything the lanes and the matrix show is
// computed from those facts here, as plain data with no DOM, so an estate needs
// no code of its own for a flow view and the rules can be tested in Node:
//   - who sends each thing an actor receives, and who receives what it emits;
//   - what never reaches anyone, and what arrives from no one (flagged, never dropped);
//   - what an actor sends to itself (folded into one count);
//   - the actor by message grid of a channel.

import type { DashboardConfig, FlowConfig, FlowDirectConfig } from '../config.ts';
import type { DashboardModel, Edge, Entity } from '../model.ts';

import { modelIndex } from '../model.ts';

// One "actor emits message" or "actor receives message" fact on one channel.
// `channel` is '' for an edge that names none.
export interface FlowFact {
  actor: string;
  message: string;
  channel: string;
  edge: Edge;
  // Whether the rail's link filters admit the edge. Hidden facts still count when
  // deciding that something has NO sender, so a filter can never make a link
  // look missing from the data.
  admitted: boolean;
}

export interface FlowIndex {
  emits: FlowFact[];
  receives: FlowFact[];
  direct: { edge: Edge; config: FlowDirectConfig; admitted: boolean }[];
  // Actor and channel of each binding nothing uses.
  unused: { actor: string; channel: string }[];
}

export function buildFlowIndex({
  model,
  flow,
  admits
}: {
  model: DashboardModel;
  flow: FlowConfig;
  admits: (edge: Edge) => boolean;
}): FlowIndex {
  const emitKinds = new Set(flow.emits);
  const receiveKinds = new Set(flow.receives);
  const directByKind = new Map((flow.direct ?? []).map((d) => [d.kind, d]));
  const unusedKinds = new Set(flow.unusedBindings?.kinds ?? []);
  const index: FlowIndex = { emits: [], receives: [], direct: [], unused: [] };
  for (const edge of model.edges) {
    const kind = edge.kind ?? '';
    const admitted = admits(edge);
    if (emitKinds.has(kind) || receiveKinds.has(kind)) {
      const channels = edge.via && edge.via.length > 0 ? edge.via : [''];
      for (const channel of channels) {
        const fact = { actor: edge.from, message: edge.to, channel, edge, admitted };
        (emitKinds.has(kind) ? index.emits : index.receives).push(fact);
      }
      continue;
    }
    const direct = directByKind.get(kind);
    if (direct) index.direct.push({ edge, config: direct, admitted });
    else if (unusedKinds.has(kind)) index.unused.push({ actor: edge.from, channel: edge.to });
  }
  return index;
}

// ── Shared row and group shapes ───────────────────────────────────────────────

export interface FlowRow {
  key: string;
  label: string;
  // The message entity, when the row is one; absent for a direct-link row.
  entityId?: string;
  // Key into flow.messageStyles for a message row; the direct kind for a direct row.
  styleKey: string;
  color: string;
  glyph: 'diamond' | 'square' | 'circle' | 'arrow';
  // Set when nothing was found on the far side, in the estate's words.
  flag?: string;
  // The far side exists but the rail's link filters hide all of it.
  filtered: boolean;
  // The edges between the row and the thing in focus (the inner line's look).
  edges: Edge[];
}

export interface FlowGroup {
  key: string;
  heading: string;
  // The channel entity the group stands for, when it does.
  channelId?: string;
  color: string;
  rows: FlowRow[];
}

// A line between an actor in an outer lane and a row.
export interface FlowLink {
  actorId: string;
  rowKey: string;
  edge: Edge;
}

export interface FlowSide {
  groups: FlowGroup[];
  links: FlowLink[];
  // Actors in lane order of first appearance.
  actors: string[];
}

// ── Vocabulary helpers ────────────────────────────────────────────────────────

interface MessageLook {
  styleKey: string;
  color: string;
  glyph: 'diamond' | 'square' | 'circle';
  emitted: string;
  received: string;
}

function messageLook({
  entity,
  config
}: {
  entity: Entity | undefined;
  config: DashboardConfig;
}): MessageLook {
  const style = entity?.subtype ? config.flow?.messageStyles?.[entity.subtype] : undefined;
  if (style && entity?.subtype) {
    return {
      styleKey: entity.subtype,
      color: style.color,
      glyph: style.glyph,
      emitted: style.emitted,
      received: style.received
    };
  }
  const kind = config.kinds.find((k) => k.key === entity?.kind);
  return {
    styleKey: entity?.kind ?? 'message',
    color: kind?.color ?? '#94a3b8',
    glyph: 'circle',
    emitted: 'Emitted',
    received: 'Received'
  };
}

function labelOf({ id, byId }: { id: string; byId: ReadonlyMap<string, Entity> }): string {
  return byId.get(id)?.label ?? id;
}

function channelSuffix({
  channel,
  flow,
  byId
}: {
  channel: string;
  flow: FlowConfig;
  byId: ReadonlyMap<string, Entity>;
}): string {
  return channel === '' ? '' : ` · ${flow.labels.channel} ${labelOf({ id: channel, byId })}`;
}

// The flag for a message with nobody on the far side OF THIS CHANNEL. When the
// far side exists on another channel the flag says where, because "no sender
// found" alone would read as "nobody sends this", which is not what was found.
function missingFlag({
  missing,
  message,
  channel,
  opposite,
  flow,
  byId
}: {
  missing: string;
  message: string;
  channel: string;
  // Every fact of the far side (emits when looking for senders).
  opposite: readonly FlowFact[];
  flow: FlowConfig;
  byId: ReadonlyMap<string, Entity>;
}): string {
  const elsewhere = [
    ...new Set(
      opposite.filter((f) => f.message === message && f.channel !== channel).map((f) => f.channel)
    )
  ].filter((c) => c !== '');
  if (elsewhere.length === 0) return missing;
  return `${missing} on this ${flow.labels.channel} (seen on ${elsewhere.map((c) => labelOf({ id: c, byId })).join(', ')})`;
}

function pushUnique({ list, value }: { list: string[]; value: string }): void {
  if (!list.includes(value)) list.push(value);
}

// ── An actor in focus ─────────────────────────────────────────────────────────

export interface ActorFlow {
  focusId: string;
  inbound: FlowSide;
  outbound: FlowSide;
  // Messages the actor both emits and receives on one channel: its own traffic.
  inside: { message: string; channel: string }[];
  // Actors present on both sides (drawn twice, highlighted together).
  twins: string[];
}

// One side of an actor's flow. `mine` are the focus's own facts on this side and
// `theirs` the opposite facts of everyone (the senders of what it receives, or
// the receivers of what it emits).
function messageSide({
  focusId,
  mine,
  theirs,
  ownOpposite,
  heading,
  missing,
  config,
  byId
}: {
  focusId: string;
  mine: FlowFact[];
  theirs: FlowFact[];
  // `message channel` keys the focus has on the opposite side too.
  ownOpposite: ReadonlySet<string>;
  heading: (look: MessageLook) => string;
  missing: string;
  config: DashboardConfig;
  byId: ReadonlyMap<string, Entity>;
}): { side: FlowSide; inside: { message: string; channel: string }[] } {
  const flow = config.flow;
  const groups = new Map<string, FlowGroup>();
  const links: FlowLink[] = [];
  const actors: string[] = [];
  const inside: { message: string; channel: string }[] = [];
  const rows = new Map<string, FlowRow>();
  if (!flow) return { side: { groups: [], links, actors }, inside };

  for (const fact of mine) {
    if (!fact.admitted) continue;
    const factKey = `${fact.message} ${fact.channel}`;
    const others = theirs.filter(
      (t) => t.message === fact.message && t.channel === fact.channel && t.actor !== focusId
    );
    const self = ownOpposite.has(factKey);
    if (self && !inside.some((i) => i.message === fact.message && i.channel === fact.channel)) {
      inside.push({ message: fact.message, channel: fact.channel });
    }
    // The focus is the only other end: that is its own traffic, counted in the
    // inside badge, not a row with a "nobody found" flag.
    if (self && others.length === 0) continue;

    const look = messageLook({ entity: byId.get(fact.message), config });
    const groupKey = `${look.styleKey} ${fact.channel}`;
    let group = groups.get(groupKey);
    if (!group) {
      group = {
        key: groupKey,
        heading: heading(look) + channelSuffix({ channel: fact.channel, flow, byId }),
        ...(fact.channel === '' ? {} : { channelId: fact.channel }),
        color: look.color,
        rows: []
      };
      groups.set(groupKey, group);
    }
    const rowKey = `m ${factKey}`;
    let row = rows.get(rowKey);
    if (!row) {
      const shown = others.filter((t) => t.admitted);
      row = {
        key: rowKey,
        label: labelOf({ id: fact.message, byId }),
        entityId: fact.message,
        styleKey: look.styleKey,
        color: look.color,
        glyph: look.glyph,
        ...(others.length === 0
          ? {
              flag: missingFlag({
                missing,
                message: fact.message,
                channel: fact.channel,
                opposite: theirs,
                flow,
                byId
              })
            }
          : {}),
        filtered: others.length > 0 && shown.length === 0,
        edges: []
      };
      rows.set(rowKey, row);
      group.rows.push(row);
      for (const other of shown) {
        links.push({ actorId: other.actor, rowKey, edge: other.edge });
        pushUnique({ list: actors, value: other.actor });
      }
    }
    row.edges.push(fact.edge);
  }
  for (const group of groups.values()) group.rows.sort((a, b) => a.label.localeCompare(b.label));
  return {
    side: {
      groups: [...groups.values()].sort((a, b) => a.heading.localeCompare(b.heading)),
      links,
      actors
    },
    inside
  };
}

// Direct links on one side of the focus: a row per thing the link carries, so a
// reader sees which endpoint, not only which neighbour.
function directSide({
  focusId,
  index,
  inbound,
  byId
}: {
  focusId: string;
  index: FlowIndex;
  inbound: boolean;
  byId: ReadonlyMap<string, Entity>;
}): FlowSide {
  const groups = new Map<string, FlowGroup>();
  const rows = new Map<string, FlowRow>();
  const links: FlowLink[] = [];
  const actors: string[] = [];
  for (const { edge, config, admitted } of index.direct) {
    if (!admitted) continue;
    if ((inbound ? edge.to : edge.from) !== focusId) continue;
    const other = inbound ? edge.from : edge.to;
    if (other === focusId) continue;
    let group = groups.get(config.kind);
    if (!group) {
      group = {
        key: `direct ${config.kind}`,
        heading: inbound ? config.received : config.made,
        color: config.color,
        rows: []
      };
      groups.set(config.kind, group);
    }
    const items = edge.carries && edge.carries.length > 0 ? edge.carries : [null];
    for (const item of items) {
      // Inbound rows are the focus's own endpoints, so one path is one row however
      // many callers use it. Outbound rows belong to the callee: the same path on
      // two callees is two different endpoints.
      const rowKey = `d ${config.kind} ${inbound ? '' : other} ${item ?? ''}`;
      let row = rows.get(rowKey);
      if (!row) {
        row = {
          key: rowKey,
          label: item === null ? config.unnamed : labelOf({ id: item, byId }),
          styleKey: config.kind,
          color: config.color,
          glyph: 'arrow',
          filtered: false,
          edges: []
        };
        rows.set(rowKey, row);
        group.rows.push(row);
      }
      row.edges.push(edge);
      links.push({ actorId: other, rowKey, edge });
      pushUnique({ list: actors, value: other });
    }
  }
  return { groups: [...groups.values()], links, actors };
}

function joinSides(sides: FlowSide[]): FlowSide {
  const actors: string[] = [];
  for (const side of sides) for (const a of side.actors) pushUnique({ list: actors, value: a });
  return {
    groups: sides.flatMap((s) => s.groups),
    links: sides.flatMap((s) => s.links),
    actors
  };
}

export function actorFlow({
  focusId,
  index,
  config,
  model
}: {
  focusId: string;
  index: FlowIndex;
  config: DashboardConfig;
  model: DashboardModel;
}): ActorFlow {
  const { byId } = modelIndex(model);
  const flow = config.flow;
  const keyOf = (f: FlowFact): string => `${f.message} ${f.channel}`;
  const myEmits = index.emits.filter((f) => f.actor === focusId);
  const myReceives = index.receives.filter((f) => f.actor === focusId);
  const arrives = messageSide({
    focusId,
    mine: myReceives,
    theirs: index.emits,
    ownOpposite: new Set(myEmits.filter((f) => f.admitted).map(keyOf)),
    heading: (look) => look.received,
    missing: flow?.labels.noSender ?? '',
    config,
    byId
  });
  const leaves = messageSide({
    focusId,
    mine: myEmits,
    theirs: index.receives,
    ownOpposite: new Set(myReceives.filter((f) => f.admitted).map(keyOf)),
    heading: (look) => look.emitted,
    missing: flow?.labels.noReceiver ?? '',
    config,
    byId
  });
  const inbound = joinSides([directSide({ focusId, index, inbound: true, byId }), arrives.side]);
  const outbound = joinSides([directSide({ focusId, index, inbound: false, byId }), leaves.side]);
  return {
    focusId,
    inbound,
    outbound,
    inside: arrives.inside,
    twins: inbound.actors.filter((a) => outbound.actors.includes(a))
  };
}

// ── A message or a small channel in focus ─────────────────────────────────────

export interface MessageLanes {
  groups: FlowGroup[];
  // Emitters on the left, receivers on the right.
  left: FlowSide;
  right: FlowSide;
  twins: string[];
}

// Lanes for a set of (message, channel) rows: who emits each on the left, who
// receives each on the right. Used for one message (all its channels) and for
// one channel (all its messages).
export function messageLanes({
  index,
  config,
  model,
  include
}: {
  index: FlowIndex;
  config: DashboardConfig;
  model: DashboardModel;
  include: (fact: FlowFact) => boolean;
}): MessageLanes {
  const { byId } = modelIndex(model);
  const flow = config.flow;
  const groups = new Map<string, FlowGroup>();
  const rows = new Map<string, FlowRow>();
  const left: FlowSide = { groups: [], links: [], actors: [] };
  const right: FlowSide = { groups: [], links: [], actors: [] };
  const emitted = new Set<string>();
  const received = new Set<string>();
  const add = ({ fact, side, seen }: { fact: FlowFact; side: FlowSide; seen: Set<string> }) => {
    if (!include(fact)) return;
    const rowKey = `m ${fact.message} ${fact.channel}`;
    seen.add(rowKey);
    let row = rows.get(rowKey);
    if (!row) {
      const look = messageLook({ entity: byId.get(fact.message), config });
      row = {
        key: rowKey,
        label: labelOf({ id: fact.message, byId }),
        entityId: fact.message,
        styleKey: look.styleKey,
        color: look.color,
        glyph: look.glyph,
        filtered: false,
        edges: []
      };
      rows.set(rowKey, row);
      let group = groups.get(fact.channel);
      if (!group) {
        group = {
          key: `channel ${fact.channel}`,
          heading:
            fact.channel === ''
              ? (flow?.labels.message ?? '')
              : `${flow?.labels.channel ?? ''} ${labelOf({ id: fact.channel, byId })}`,
          ...(fact.channel === '' ? {} : { channelId: fact.channel }),
          color: look.color,
          rows: []
        };
        groups.set(fact.channel, group);
      }
      group.rows.push(row);
    }
    if (!fact.admitted) return;
    side.links.push({ actorId: fact.actor, rowKey, edge: fact.edge });
    pushUnique({ list: side.actors, value: fact.actor });
  };
  for (const fact of index.emits) add({ fact, side: left, seen: emitted });
  for (const fact of index.receives) add({ fact, side: right, seen: received });
  const facts = new Map<string, FlowFact>();
  for (const fact of [...index.emits, ...index.receives]) {
    facts.set(`m ${fact.message} ${fact.channel}`, fact);
  }
  for (const [key, row] of rows) {
    const fact = facts.get(key);
    if (flow && fact && !emitted.has(key)) {
      row.flag = missingFlag({
        missing: flow.labels.noSender,
        message: fact.message,
        channel: fact.channel,
        opposite: index.emits,
        flow,
        byId
      });
    } else if (flow && fact && !received.has(key)) {
      row.flag = missingFlag({
        missing: flow.labels.noReceiver,
        message: fact.message,
        channel: fact.channel,
        opposite: index.receives,
        flow,
        byId
      });
    }
    row.filtered =
      row.flag === undefined &&
      (!left.links.some((l) => l.rowKey === key) || !right.links.some((l) => l.rowKey === key));
  }
  const sorted = [...groups.values()].sort((a, b) => a.heading.localeCompare(b.heading));
  for (const group of sorted) group.rows.sort((a, b) => a.label.localeCompare(b.label));
  return {
    groups: sorted,
    left,
    right,
    twins: left.actors.filter((a) => right.actors.includes(a))
  };
}

// ── The matrix ────────────────────────────────────────────────────────────────

export interface MatrixCell {
  emit?: Edge;
  receive?: Edge;
}

export interface MatrixRow {
  message: string;
  label: string;
  styleKey: string;
  color: string;
  emitters: number;
  receivers: number;
  flag?: string;
  // Column actor id to its cell; absent means no cell.
  cells: Map<string, MatrixCell>;
}

export interface MatrixGroup {
  channel: string;
  label: string;
  // Distinct actors that emit, and that receive, anything on the channel.
  emitters: number;
  receivers: number;
  actors: number;
  open: boolean;
  rows: MatrixRow[];
}

export interface MatrixColumn {
  actor: string;
  label: string;
  // The estate's words for a binding nothing uses, when this actor has one on an
  // open channel.
  unused?: string;
}

export interface Matrix {
  groups: MatrixGroup[];
  columns: MatrixColumn[];
}

export const DEFAULT_MATRIX_THRESHOLD = 8;

export function matrixThreshold(flow: FlowConfig): number {
  return flow.matrixThreshold ?? DEFAULT_MATRIX_THRESHOLD;
}

// How many distinct actors a channel has, over every fact (filters do not
// change which renderer a channel opens in).
export function channelActorCount({
  index,
  channel
}: {
  index: FlowIndex;
  channel: string;
}): number {
  const actors = new Set<string>();
  for (const f of [...index.emits, ...index.receives]) {
    if (f.channel === channel) actors.add(f.actor);
  }
  return actors.size;
}

export function buildMatrix({
  index,
  config,
  model,
  focusChannel,
  toggled,
  actorAdmitted
}: {
  index: FlowIndex;
  config: DashboardConfig;
  model: DashboardModel;
  // One channel only, always open; null for every channel.
  focusChannel: string | null;
  // Channels whose open state the user flipped from the default.
  toggled: ReadonlySet<string>;
  actorAdmitted: (actorId: string) => boolean;
}): Matrix {
  const flow = config.flow;
  const { byId } = modelIndex(model);
  if (!flow) return { groups: [], columns: [] };
  const threshold = matrixThreshold(flow);
  const facts = (list: FlowFact[]): FlowFact[] =>
    list.filter(
      (f) =>
        f.admitted &&
        actorAdmitted(f.actor) &&
        (focusChannel === null || f.channel === focusChannel)
    );
  const emits = facts(index.emits);
  const receives = facts(index.receives);

  const byChannel = new Map<
    string,
    { rows: Map<string, MatrixRow>; emitters: Set<string>; receivers: Set<string> }
  >();
  const groupOf = (channel: string) => {
    let entry = byChannel.get(channel);
    if (!entry) {
      entry = { rows: new Map(), emitters: new Set(), receivers: new Set() };
      byChannel.set(channel, entry);
    }
    return entry;
  };
  const cellOf = ({ fact }: { fact: FlowFact }): MatrixCell => {
    const group = groupOf(fact.channel);
    let row = group.rows.get(fact.message);
    if (!row) {
      const look = messageLook({ entity: byId.get(fact.message), config });
      row = {
        message: fact.message,
        label: labelOf({ id: fact.message, byId }),
        styleKey: look.styleKey,
        color: look.color,
        emitters: 0,
        receivers: 0,
        cells: new Map()
      };
      group.rows.set(fact.message, row);
    }
    let cell = row.cells.get(fact.actor);
    if (!cell) {
      cell = {};
      row.cells.set(fact.actor, cell);
    }
    return cell;
  };
  for (const fact of emits) {
    cellOf({ fact }).emit = fact.edge;
    groupOf(fact.channel).emitters.add(fact.actor);
  }
  for (const fact of receives) {
    cellOf({ fact }).receive = fact.edge;
    groupOf(fact.channel).receivers.add(fact.actor);
  }

  const groups: MatrixGroup[] = [...byChannel.entries()].map(([channel, entry]) => {
    const actors = new Set([...entry.emitters, ...entry.receivers]).size;
    const openByDefault = focusChannel !== null || actors > threshold;
    const rows = [...entry.rows.values()].sort((a, b) => a.label.localeCompare(b.label));
    for (const row of rows) {
      for (const cell of row.cells.values()) {
        if (cell.emit) row.emitters += 1;
        if (cell.receive) row.receivers += 1;
      }
      // Counted over every fact, hidden ones included: a filter must not make a
      // message look as if nobody sends it.
      const anyEmit = index.emits.some((f) => f.message === row.message && f.channel === channel);
      const anyReceive = index.receives.some(
        (f) => f.message === row.message && f.channel === channel
      );
      if (!anyEmit) {
        row.flag = missingFlag({
          missing: flow.labels.noSender,
          message: row.message,
          channel,
          opposite: index.emits,
          flow,
          byId
        });
      } else if (!anyReceive) {
        row.flag = missingFlag({
          missing: flow.labels.noReceiver,
          message: row.message,
          channel,
          opposite: index.receives,
          flow,
          byId
        });
      }
    }
    return {
      channel,
      label: channel === '' ? flow.labels.message : labelOf({ id: channel, byId }),
      emitters: entry.emitters.size,
      receivers: entry.receivers.size,
      actors,
      open: toggled.has(channel) ? !openByDefault : openByDefault,
      rows
    };
  });
  // Hubs first, so the channels most services share lead the page.
  groups.sort((a, b) => b.actors - a.actors || a.label.localeCompare(b.label));

  // Columns: every actor with a cell in an open group, emitters first so the
  // filled cells sit left of the outlined ones, then actors with only an unused
  // binding on an open channel (a flagged header and no cells).
  const open = groups.filter((g) => g.open);
  const tally = new Map<string, { emit: number; receive: number }>();
  for (const group of open) {
    for (const row of group.rows) {
      for (const [actor, cell] of row.cells) {
        const t = tally.get(actor) ?? { emit: 0, receive: 0 };
        if (cell.emit) t.emit += 1;
        if (cell.receive) t.receive += 1;
        tally.set(actor, t);
      }
    }
  }
  const openChannels = new Set(open.map((g) => g.channel));
  const unused = new Set(
    index.unused
      .filter((u) => openChannels.has(u.channel) && actorAdmitted(u.actor))
      .map((u) => u.actor)
  );
  for (const actor of unused) if (!tally.has(actor)) tally.set(actor, { emit: 0, receive: 0 });
  const columns: MatrixColumn[] = [...tally.entries()]
    .map(([actor, t]) => ({ actor, label: labelOf({ id: actor, byId }), ...t }))
    .sort((a, b) => b.emit - a.emit || b.receive - a.receive || a.label.localeCompare(b.label))
    .map(({ actor, label }) => ({
      actor,
      label,
      ...(unused.has(actor) && flow.unusedBindings ? { unused: flow.unusedBindings.label } : {})
    }));
  return { groups, columns };
}

// ── What a focus opens as ─────────────────────────────────────────────────────

export type FlowTarget =
  { type: 'actor'; id: string } | { type: 'message'; id: string } | { type: 'channel'; id: string };

// Which flow view an entity opens, or null when the flow renderer has nothing to
// say about its kind (a package, say) and the graph should draw it instead.
export function flowTargetOf({
  entity,
  flow
}: {
  entity: Entity | undefined;
  flow: FlowConfig | undefined;
}): FlowTarget | null {
  if (!entity || !flow) return null;
  if (flow.actors.includes(entity.kind)) return { type: 'actor', id: entity.id };
  if (flow.messages.includes(entity.kind)) return { type: 'message', id: entity.id };
  if (flow.channels.includes(entity.kind)) return { type: 'channel', id: entity.id };
  return null;
}
