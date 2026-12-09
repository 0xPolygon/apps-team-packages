// The flow renderer: the third sibling of the table and the graph canvas.
//
// The graph answers "what depends on what"; this answers "what is sent, who
// receives it, and what leaves". It draws fixed lanes (SVG) and a matrix (a
// table) instead of handing a graph engine a hub with dozens of lines, and it
// always reads left to right. What it draws comes from flow-data.ts and where
// from flow-layout.ts; this module only turns those into markup and wires the
// clicks. Every word an estate would recognise comes from config.flow.

import type { EdgeLineConfig } from '../config.ts';
import type { Edge, Entity } from '../model.ts';
import type { FlowGroup, FlowIndex, FlowLink, FlowRow, FlowSide, Matrix } from './flow-data.ts';
import type { LaneLayout, LaneSpec } from './flow-layout.ts';
import type { FlowShape } from './route.ts';
import type { Scope } from './state.ts';

import { dashboardConfig, dashboardModel, kindConfig, lineFacet } from '../config.ts';
import { modelIndex } from '../model.ts';
import { entityFill, entityIcon, inlineIcon } from './data.ts';
import { escapeHtml } from './dom.ts';
import {
  actorFlow,
  buildFlowIndex,
  buildMatrix,
  channelActorCount,
  flowTargetOf,
  matrixThreshold,
  messageLanes
} from './flow-data.ts';
import {
  CHAR_W,
  SMALL_CHAR_W,
  laneWidths,
  layoutLanes,
  linePath,
  rowText,
  splitName
} from './flow-layout.ts';
import { edgeFacetsAdmit, eligibleEntityIds } from './state.ts';

// What a row says beside or under its name: its flag, or that the rail hides
// what would be on its far side.
function rowNote(row: FlowRow): string {
  return row.flag ?? (row.filtered ? 'hidden by filters' : '');
}

function fit({
  text,
  width,
  charW = CHAR_W
}: {
  text: string;
  width: number;
  charW?: number;
}): string {
  const max = Math.max(4, Math.floor(width / charW));
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

// ── Line look: the pattern says how sure, never the colour ───────────────────

interface LineLook {
  pattern: EdgeLineConfig['pattern'];
  mark?: { text: string; color: string };
  // The facet value's label ("guess · unchecked"), for tooltips and cells.
  label: string;
}

// One look for the edges a line stands for. Edges that disagree draw as the
// lighter solid line with no mark: the line then claims nothing specific, and
// each edge keeps its own chip in the inspect panel.
function lookOf(edges: readonly Edge[]): LineLook {
  const look = facetLookOf(edges);
  const caveats = [...new Set(edges.flatMap((e) => (e.caveat ? [e.caveat] : [])))];
  if (caveats.length === 0) return look;
  // A caveat outranks the facet's own mark: it is about whether the link was
  // found at all, and the words go in the tooltip beside the facet's label.
  return {
    pattern: look.pattern,
    mark: { text: '!', color: '#fb923c' },
    label: [look.label, `⚠ ${caveats.join('; ')}`].filter((s) => s !== '').join(' · ')
  };
}

function facetLookOf(edges: readonly Edge[]): LineLook {
  const facet = lineFacet(dashboardConfig());
  if (!facet) return { pattern: 'solid', label: '' };
  const keys = new Set(edges.map((e) => e.facets?.[facet.id]));
  if (keys.size !== 1) return { pattern: 'light', label: '' };
  const value = facet.values.find((v) => keys.has(v.key));
  if (!value) return { pattern: 'solid', label: '' };
  return {
    pattern: value.line?.pattern ?? 'solid',
    ...(value.line?.mark ? { mark: value.line.mark } : {}),
    label: value.label
  };
}

function glyphSVG({
  glyph,
  color,
  x,
  y
}: {
  glyph: FlowRow['glyph'];
  color: string;
  x: number;
  y: number;
}): string {
  if (glyph === 'diamond') {
    return `<path d="M${x} ${y - 5}l5 5-5 5-5-5z" fill="${escapeHtml(color)}"/>`;
  }
  if (glyph === 'square') {
    return `<rect x="${x - 4.5}" y="${y - 4.5}" width="9" height="9" rx="1.5" fill="${escapeHtml(color)}"/>`;
  }
  if (glyph === 'arrow')
    return `<path d="M${x - 4} ${y - 5}l8 5-8 5z" fill="${escapeHtml(color)}"/>`;
  return `<circle cx="${x}" cy="${y}" r="4.5" fill="${escapeHtml(color)}"/>`;
}

// A line with its arrowhead and, when its look has one, the mark at its middle.
function lineSVG({
  x1,
  y1,
  x2,
  y2,
  color,
  look,
  attrs,
  title
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
  look: LineLook;
  attrs: string;
  title: string;
}): string {
  // The path stops short of the box so the arrowhead's tip, not its base, touches it.
  const d = linePath({ x1, y1, x2: x2 - 7, y2 });
  const mark = look.mark
    ? `<g class="flow-mark"><circle cx="${(x1 + x2) / 2}" cy="${(y1 + y2) / 2}" r="6.5" stroke="${escapeHtml(look.mark.color)}"/><text x="${(x1 + x2) / 2}" y="${(y1 + y2) / 2 + 3.5}" fill="${escapeHtml(look.mark.color)}">${escapeHtml(look.mark.text)}</text></g>`
    : '';
  return `<g class="flow-line flow-line--${escapeHtml(look.pattern)}" ${attrs} style="--c:${escapeHtml(color)}">
    <title>${escapeHtml(title)}</title>
    <path class="flow-line-hit" d="${d}"/>
    <path class="flow-line-path" d="${d}"/>
    <path class="flow-line-head" d="M${x2 - 8} ${y2 - 4.5}L${x2} ${y2}L${x2 - 8} ${y2 + 4.5}z"/>
    ${mark}
  </g>`;
}

// ── Lanes ────────────────────────────────────────────────────────────────────

interface LaneContent {
  spec: LaneSpec;
  // Row and group lookups per block, and the link behind each outer line.
  rowOf: (params: { block: number; key: string }) => FlowRow | undefined;
  groupOf: (params: { block: number; key: string }) => FlowGroup | undefined;
  linksOf: (params: { side: 'left' | 'right'; actorId: string; rowKey: string }) => FlowLink[];
  captions: { left: string; blocks: string[]; focus: string; right: string };
  focus: { entity: Entity; inside: string[] } | null;
}

function lanesSVG({
  content,
  layout,
  insideOpen
}: {
  content: LaneContent;
  layout: LaneLayout;
  insideOpen: boolean;
}): string {
  const config = dashboardConfig();
  const { byId } = modelIndex(dashboardModel());
  const parts: string[] = [];
  const caption = ({ x, text }: { x: number; text: string }): string =>
    `<text class="flow-caption" x="${x}" y="16">${escapeHtml(text.toUpperCase())}</text>`;
  parts.push(caption({ x: layout.columns.left, text: content.captions.left }));
  layout.columns.blocks.forEach((x, i) => {
    parts.push(caption({ x, text: content.captions.blocks[i] ?? '' }));
  });
  if (layout.columns.focus !== null) {
    parts.push(caption({ x: layout.columns.focus, text: content.captions.focus }));
  }
  parts.push(caption({ x: layout.columns.right, text: content.captions.right }));
  parts.push(`<path class="flow-rule" d="M0 26H${layout.width}"/>`);

  // Lines first, so boxes sit on top of their ends.
  for (const line of layout.lines) {
    const block = line.side === 'left' ? 0 : layout.columns.blocks.length - 1;
    const row = content.rowOf({ block, key: line.rowKey });
    if (!row) continue;
    if (line.type === 'inner') {
      const look = lookOf(row.edges);
      parts.push(
        lineSVG({
          ...line,
          color: row.color,
          look,
          attrs: `data-row="${escapeHtml(`${block} ${row.key}`)}"`,
          title: [row.label, look.label].filter((s) => s !== '').join(' · ')
        })
      );
      continue;
    }
    const actorId = line.actorId ?? '';
    const links = content.linksOf({ side: line.side, actorId, rowKey: line.rowKey });
    const look = lookOf(links.map((l) => l.edge));
    const actor = byId.get(actorId)?.label ?? actorId;
    const sentence = line.side === 'left' ? `${actor} → ${row.label}` : `${row.label} → ${actor}`;
    parts.push(
      lineSVG({
        ...line,
        color: row.color,
        look,
        attrs: `data-actor="${escapeHtml(actorId)}" data-row="${escapeHtml(`${block} ${row.key}`)}"`,
        title: [sentence, links[0]?.edge.role ?? '', look.label].filter((s) => s !== '').join(' · ')
      })
    );
  }

  for (const heading of layout.headings) {
    const group = content.groupOf({ block: heading.block, key: heading.key });
    if (!group) continue;
    const text = `<text class="flow-heading" x="${heading.x}" y="${heading.y + 15}" fill="${escapeHtml(group.color)}">${escapeHtml(fit({ text: group.heading, width: layout.rows[0]?.w ?? 300 }))}</text>`;
    parts.push(
      group.channelId
        ? `<g class="flow-click" data-entity-id="${escapeHtml(group.channelId)}" tabindex="0" role="button"><title>${escapeHtml(group.heading)}</title>${text}</g>`
        : text
    );
  }

  for (const box of layout.rows) {
    const row = content.rowOf({ block: box.block, key: box.key });
    if (!row) continue;
    const mid = box.y + box.h / 2;
    const fullNote = rowNote(row);
    // The name is written whole. A note that does not fit beside it goes on a
    // second line (the layout made the row taller), never in place of the name.
    const text = rowText({ label: row.label, note: fullNote, width: box.w });
    const mark = row.flag ? '⚑ ' : '';
    const two = text.tall;
    const nameY = two ? box.y + 15.5 : mid + 3.5;
    const secondY = box.y + 30.5;
    const name = text.name
      .map(
        (line, i) =>
          `<text class="flow-row-label" x="${box.x + 26}" y="${i === 0 ? nameY : secondY}">${escapeHtml(line)}</text>`
      )
      .join('');
    const noteText =
      text.note === 'beside'
        ? `<text class="flow-flag" x="${box.x + box.w - 8}" y="${mid + 3.5}" text-anchor="end">${mark}${escapeHtml(fullNote)}</text>`
        : text.note === 'below'
          ? `<text class="flow-flag" x="${box.x + 26}" y="${secondY}">${mark}${escapeHtml(fit({ text: fullNote, width: box.w - 44, charW: SMALL_CHAR_W }))}</text>`
          : text.note === 'after'
            ? `<text class="flow-flag" x="${box.x + box.w - 8}" y="${secondY}" text-anchor="end">${mark}${escapeHtml(fullNote)}</text>`
            : text.note === 'tooltip'
              ? `<text class="flow-flag" x="${box.x + box.w - 8}" y="${nameY}" text-anchor="end">${mark.trim()}</text>`
              : '';
    const click = row.entityId
      ? ` data-entity-id="${escapeHtml(row.entityId)}" tabindex="0" role="button"`
      : '';
    parts.push(`<g class="flow-row${row.flag ? ' flow-row--flag' : ''}${row.entityId ? ' flow-click' : ''}" data-row="${escapeHtml(`${box.block} ${row.key}`)}"${click}>
      <title>${escapeHtml([row.label, fullNote].filter((s) => s !== '').join(' · '))}</title>
      <rect class="flow-box" x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="5"/>
      ${glyphSVG({ glyph: row.glyph, color: row.color, x: box.x + 14, y: two ? box.y + 12 : mid })}
      ${name}
      ${noteText}
    </g>`);
  }

  for (const fold of layout.folds) {
    parts.push(`<g class="flow-fold flow-click" data-expand="${escapeHtml(fold.groupKey)}" tabindex="0" role="button">
      <rect x="${fold.x}" y="${fold.y}" width="${fold.w}" height="${fold.h}" rx="5"/>
      <text x="${fold.x + 14}" y="${fold.y + fold.h / 2 + 3.5}">+ ${fold.hidden} more · show all</text>
    </g>`);
  }

  for (const node of layout.nodes) {
    const entity = byId.get(node.id);
    const kind = entity ? kindConfig(entity.kind) : undefined;
    const color = entity ? entityFill(entity) : '#64748b';
    // A kind the site does not own, or one it draws dimmed, gets the dashed
    // outline, so "not a first-class entity" reads the same here as on the canvas.
    const dashed = kind?.external !== undefined || kind?.glyph.dim === true;
    const label = entity?.label ?? node.id;
    const twin = node.twin
      ? `<g class="flow-twin"><circle cx="${node.x + node.w - 15}" cy="${node.y + node.h / 2}" r="7.5"/><text x="${node.x + node.w - 15}" y="${node.y + node.h / 2 + 3.5}">↻</text></g>`
      : '';
    parts.push(`<g class="flow-node flow-click${dashed ? ' flow-node--dashed' : ''}" data-actor="${escapeHtml(node.id)}" data-entity-id="${escapeHtml(node.id)}" tabindex="0" role="button" style="--c:${escapeHtml(color)}">
      <title>${escapeHtml([label, kind?.typeLabel ?? '', node.twin ? 'also on the other side' : ''].filter((s) => s !== '').join(' · '))}</title>
      <rect x="${node.x}" y="${node.y}" width="${node.w}" height="${node.h}" rx="${node.h / 2}"/>
      ${nodeNameSVG({ label, x: node.x + 13, mid: node.y + node.h / 2, width: node.w - (node.twin ? 46 : 24) })}
      ${twin}
    </g>`);
  }

  if (layout.focusBox && content.focus) {
    const box = layout.focusBox;
    const { entity, inside } = content.focus;
    const kind = kindConfig(entity.kind);
    const cx = box.x + box.w / 2;
    const cy = box.y + Math.min(box.h / 2, 150);
    const flow = config.flow;
    const insideWords =
      flow === undefined
        ? ''
        : inside.length === 1
          ? flow.labels.inside.one
          : flow.labels.inside.many;
    const badge =
      inside.length > 0 && flow
        ? `<g class="flow-inside flow-click" data-inside tabindex="0" role="button" aria-expanded="${insideOpen}">
            <title>${escapeHtml(inside.join('\n'))}</title>
            <rect x="${box.x + 8}" y="${cy + 26}" width="${box.w - 16}" height="40" rx="6"/>
            <text x="${cx}" y="${cy + 43}" text-anchor="middle">↻ ${inside.length} ${escapeHtml(fit({ text: flow.labels.message, width: box.w - 60, charW: SMALL_CHAR_W }))}${inside.length === 1 ? '' : 's'}</text>
            <text x="${cx}" y="${cy + 57}" text-anchor="middle">${escapeHtml(fit({ text: insideWords, width: box.w - 14, charW: SMALL_CHAR_W }))}</text>
          </g>`
        : '';
    parts.push(`<g class="flow-focus">
      <g class="flow-click" data-details tabindex="0" role="button">
        <title>${escapeHtml(entity.label)}: show its details</title>
        <rect x="${box.x}" y="${box.y}" width="${box.w}" height="${box.h}" rx="10"/>
        <text class="flow-focus-name" x="${cx}" y="${cy}" text-anchor="middle">${escapeHtml(fit({ text: entity.label, width: box.w - 14, charW: 7.6 }))}</text>
        <text class="flow-focus-sub" x="${cx}" y="${cy + 16}" text-anchor="middle">${escapeHtml(fit({ text: kind?.typeLabel ?? '', width: box.w - 14, charW: SMALL_CHAR_W }))}</text>
      </g>
      ${badge}
    </g>`);
  }

  return `<svg class="flow-svg" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${layout.width} ${layout.height}" width="${layout.width}" height="${layout.height}" role="img" aria-label="Flow lanes, reading left to right">${parts.join('\n')}</svg>`;
}

// An actor's name in its lane box: on one line where it fits, otherwise on two
// smaller ones, so two names with a long shared prefix can still be told apart.
const NODE_SMALL_CHAR_W = 5.6;
function nodeNameSVG({
  label,
  x,
  mid,
  width
}: {
  label: string;
  x: number;
  mid: number;
  width: number;
}): string {
  if (label.length * CHAR_W <= width) {
    return `<text x="${x}" y="${mid + 3.5}">${escapeHtml(label)}</text>`;
  }
  const [first = '', second = ''] = splitName({
    text: label,
    max: Math.max(4, Math.floor(width / NODE_SMALL_CHAR_W))
  });
  return `<text class="flow-node-two" x="${x}" y="${mid - 1.5}">${escapeHtml(first)}</text><text class="flow-node-two" x="${x}" y="${mid + 9}">${escapeHtml(second)}</text>`;
}

function sideSpec(side: FlowSide): LaneSpec['left'] {
  return {
    actors: side.actors,
    links: side.links.map((l) => ({ actorId: l.actorId, rowKey: l.rowKey }))
  };
}

function lookup<T extends { key: string }>(blocks: T[][]) {
  return ({ block, key }: { block: number; key: string }): T | undefined =>
    blocks[block]?.find((item) => item.key === key);
}

// ── Matrix ───────────────────────────────────────────────────────────────────

// The config's matrix letters (flow.labels.cellLetters), E and R by default.
function cellLetters(): { emit: string; receive: string } {
  return dashboardConfig().flow?.labels.cellLetters ?? { emit: 'E', receive: 'R' };
}

function cellHTML({ emit, receive }: { emit?: Edge; receive?: Edge }): string {
  const edges = [emit, receive].flatMap((e) => (e ? [e] : []));
  if (edges.length === 0) return '';
  const look = lookOf(edges);
  const { emit: emitLetter, receive: receiveLetter } = cellLetters();
  const letters = escapeHtml(`${emit ? emitLetter : ''}${receive ? receiveLetter : ''}`);
  const type = emit && receive ? 'both' : emit ? 'emit' : 'receive';
  const mark = look.mark
    ? `<span class="fm-mark" style="color:${escapeHtml(look.mark.color)}">${escapeHtml(look.mark.text)}</span>`
    : '';
  const title = [emit?.role, receive?.role, look.label].filter((s) => s).join(' · ');
  return `<span class="fm-cell fm-cell--${type} fm-cell--${escapeHtml(look.pattern)}" title="${escapeHtml(title)}">${letters}${mark}</span>`;
}

function matrixHTML({ matrix }: { matrix: Matrix }): string {
  const flow = dashboardConfig().flow;
  if (!flow) return '';
  const { byId } = modelIndex(dashboardModel());
  const span = matrix.columns.length + 2;
  const head = matrix.columns
    .map((col) => {
      const entity = byId.get(col.actor);
      const typeLabel = entity ? (kindConfig(entity.kind)?.typeLabel ?? '') : '';
      const flag = col.unused
        ? `<span class="fm-col-flag" aria-label="${escapeHtml(col.unused)}">⚑</span>`
        : '';
      const title = [col.label, typeLabel, col.unused ?? ''].filter((s) => s !== '').join(' · ');
      return `<th scope="col" class="fm-col${col.unused ? ' fm-col--flag' : ''}"><button type="button" class="fm-col-btn" data-entity-id="${escapeHtml(col.actor)}" title="${escapeHtml(title)}"><span>${escapeHtml(col.label)}${flag}</span></button></th>`;
    })
    .join('');
  const body = matrix.groups
    .map((group) => {
      const channel = byId.get(group.channel);
      const open = channel
        ? `<button type="button" class="fm-open" data-entity-id="${escapeHtml(group.channel)}" title="Focus this ${escapeHtml(flow.labels.channel)}">${escapeHtml(group.label)}</button>`
        : `<span class="fm-open">${escapeHtml(group.label)}</span>`;
      const groupRow = `<tr class="fm-group"><td colspan="${span}"><div class="fm-group-in">
          <button type="button" class="fm-toggle" data-toggle-channel="${escapeHtml(group.channel)}" aria-expanded="${group.open}" title="${group.open ? 'Collapse' : 'Expand'}">${group.open ? '▾' : '▸'}</button>
          ${open}
          <span class="fm-group-meta">${escapeHtml(flow.labels.channel)} · ${group.emitters} emit, ${group.receivers} receive · ${group.rows.length} ${escapeHtml(flow.labels.message)}${group.rows.length === 1 ? '' : 's'}</span>
        </div></td></tr>`;
      if (!group.open) return groupRow;
      const rows = group.rows
        .map((row) => {
          const cells = matrix.columns
            .map((col) => `<td class="fm-c">${cellHTML(row.cells.get(col.actor) ?? {})}</td>`)
            .join('');
          const flag = row.flag ? ` <span class="fm-flag">⚑ ${escapeHtml(row.flag)}</span>` : '';
          return `<tr class="fm-row${row.flag ? ' fm-row--flag' : ''}" style="--c:${escapeHtml(row.color)}">
            <th scope="row"><button type="button" class="fm-msg" data-entity-id="${escapeHtml(row.message)}" title="${escapeHtml(byId.get(row.message)?.summary ?? row.label)}">${escapeHtml(row.label)}</button>${flag}</th>
            <td class="fm-sum">${row.emitters} → ${row.receivers}</td>
            ${cells}
          </tr>`;
        })
        .join('');
      return groupRow + rows;
    })
    .join('');
  return `<table class="flow-matrix">
      <thead><tr><th scope="col" class="fm-corner">${escapeHtml(flow.labels.message)}</th><th scope="col" class="fm-corner">emit → receive</th>${head}</tr></thead>
      <tbody>${body}</tbody>
    </table>`;
}

// ── Legend ───────────────────────────────────────────────────────────────────

// The legend lists only what the view in front of the reader can show: the
// direct kinds only beside an actor in focus (message and channel lanes have
// none), and in the matrix the facet values as the cells they change, because a
// matrix has no lines to match a line sample against.
export function legendHTML({ matrix, direct }: { matrix: boolean; direct: boolean }): string {
  const config = dashboardConfig();
  const flow = config.flow;
  if (!flow) return '';
  const items: string[] = [];
  for (const [key, style] of Object.entries(flow.messageStyles ?? {})) {
    items.push(
      matrix
        ? `<span style="--c:${escapeHtml(style.color)}"><span class="fm-cell fm-cell--emit fm-cell--solid">${escapeHtml(cellLetters().emit)}</span>${escapeHtml(style.emitVerb)} <span class="fm-cell fm-cell--receive fm-cell--solid">${escapeHtml(cellLetters().receive)}</span>${escapeHtml(style.receiveVerb)} (${escapeHtml(key)})</span>`
        : `<span><svg width="12" height="12" viewBox="-6 -6 12 12">${glyphSVG({ glyph: style.glyph, color: style.color, x: 0, y: 0 })}</svg>${escapeHtml(key)}</span>`
    );
  }
  if (!matrix && direct) {
    for (const kind of flow.direct ?? []) {
      const label = config.edgeKinds.find((k) => k.key === kind.kind)?.label ?? kind.kind;
      items.push(
        `<span><svg width="12" height="12" viewBox="-6 -6 12 12">${glyphSVG({ glyph: 'arrow', color: kind.color, x: 0, y: 0 })}</svg>${escapeHtml(label)}</span>`
      );
    }
  }
  for (const value of lineFacet(config)?.values ?? []) {
    if (!value.line) continue;
    const mark = value.line.mark
      ? `<span class="flow-legend-mark" style="color:${escapeHtml(value.line.mark.color)};border-color:${escapeHtml(value.line.mark.color)}">${escapeHtml(value.line.mark.text)}</span>`
      : '';
    items.push(
      matrix
        ? `<span style="--c:#94a3b8"><span class="fm-cell fm-cell--receive fm-cell--${escapeHtml(value.line.pattern)}">${escapeHtml(cellLetters().receive)}${value.line.mark ? `<span class="fm-mark" style="color:${escapeHtml(value.line.mark.color)}">${escapeHtml(value.line.mark.text)}</span>` : ''}</span>${escapeHtml(value.label)}</span>`
        : `<span><span class="flow-legend-line flow-legend-line--${escapeHtml(value.line.pattern)}"></span>${mark}${escapeHtml(value.label)}</span>`
    );
  }
  if (!matrix)
    items.push(`<span><span class="flow-legend-twin">↻</span>also on the other side</span>`);
  return `<div class="flow-legend">${items.join('')}</div>`;
}

// ── The view ─────────────────────────────────────────────────────────────────

export interface FlowView {
  // Draws the view and returns the model edges it shows, for the review chip.
  render: (params: { focusId: string | null; scope: Scope; shape: FlowShape }) => Edge[];
}

export function createFlowView({
  container,
  onFocusEntity,
  onShape,
  onDetails
}: {
  container: HTMLElement;
  onFocusEntity: (params: { id: string; label: string }) => void;
  onShape: (shape: FlowShape) => void;
  // The details panel for the focus is closed by default here (the lanes need
  // the width); the focus box and the Details button ask for it.
  onDetails: () => void;
}): FlowView {
  // What the user unfolded or collapsed. Local to the page, like a table's sort:
  // it refines one view and is not part of a shared link.
  const expanded = new Set<string>();
  const toggledChannels = new Set<string>();
  let insideOpen = false;
  let last: { focusId: string | null; scope: Scope; shape: FlowShape } | null = null;

  const rerender = (): void => {
    if (last) draw(last);
  };

  const activate = (target: Element): void => {
    const expand = target.closest<HTMLElement | SVGElement>('[data-expand]');
    if (expand?.dataset['expand'] !== undefined) {
      expanded.add(expand.dataset['expand']);
      rerender();
      return;
    }
    if (target.closest('[data-inside]')) {
      insideOpen = !insideOpen;
      rerender();
      return;
    }
    const toggle = target.closest<HTMLElement>('[data-toggle-channel]');
    if (toggle?.dataset['toggleChannel'] !== undefined) {
      const channel = toggle.dataset['toggleChannel'];
      if (toggledChannels.has(channel)) toggledChannels.delete(channel);
      else toggledChannels.add(channel);
      rerender();
      return;
    }
    if (target.closest('[data-details]')) {
      onDetails();
      return;
    }
    const shape = target.closest<HTMLElement>('[data-shape]')?.dataset['shape'];
    if (shape === 'lanes' || shape === 'matrix') {
      onShape(shape);
      return;
    }
    const id = target.closest<HTMLElement | SVGElement>('[data-entity-id]')?.dataset['entityId'];
    if (id === undefined) return;
    const entity = modelIndex(dashboardModel()).byId.get(id);
    if (entity) onFocusEntity({ id, label: entity.label });
  };
  container.addEventListener('click', (evt) => {
    if (evt.target instanceof Element) activate(evt.target);
  });
  // The SVG groups act as buttons; Enter and Space must work on them too.
  container.addEventListener('keydown', (evt) => {
    if (evt.key !== 'Enter' && evt.key !== ' ') return;
    if (!(evt.target instanceof SVGElement) || !evt.target.matches('[role="button"]')) return;
    evt.preventDefault();
    activate(evt.target);
  });

  // Hovering an actor or a row lights its lines and, for an actor drawn on both
  // sides, its other copy, so the two halves read as one entity.
  const setHot = ({ attr, value }: { attr: string; value: string | null }): void => {
    container.querySelectorAll('.is-hot').forEach((el) => {
      el.classList.remove('is-hot');
    });
    container.classList.toggle('has-hot', value !== null);
    if (value === null) return;
    container.querySelectorAll(`[${attr}]`).forEach((el) => {
      if (el.getAttribute(attr) === value) el.classList.add('is-hot');
    });
  };
  container.addEventListener('mouseover', (evt) => {
    if (!(evt.target instanceof Element)) return;
    const node = evt.target.closest('.flow-node');
    if (node) {
      setHot({ attr: 'data-actor', value: node.getAttribute('data-actor') });
      return;
    }
    const row = evt.target.closest('.flow-row');
    setHot({ attr: 'data-row', value: row ? row.getAttribute('data-row') : null });
  });
  container.addEventListener('mouseleave', () => {
    setHot({ attr: 'data-actor', value: null });
  });

  function draw({
    focusId,
    scope,
    shape
  }: {
    focusId: string | null;
    scope: Scope;
    shape: FlowShape;
  }): Edge[] {
    const config = dashboardConfig();
    const model = dashboardModel();
    const flow = config.flow;
    if (!flow) return [];
    const { byId } = modelIndex(model);
    const index: FlowIndex = buildFlowIndex({
      model,
      flow,
      admits: (edge) => edgeFacetsAdmit({ edge, scope })
    });
    const focus = focusId ? byId.get(focusId) : undefined;
    const target = flowTargetOf({ entity: focus, flow });
    const scroll = container.querySelector('.flow-scroll');
    const scrollTop = scroll?.scrollTop ?? 0;
    // The scroll box's own padding and border come off the container's width.
    const width = Math.max(0, container.clientWidth - 72);
    const shown: Edge[] = [];
    let title = '';
    let body = '';
    let shapeToggle = '';
    let asMatrix = false;

    const lanes = (content: LaneContent): string => {
      const sized = width > 0 ? { width } : {};
      // What a row has to say decides its height, and that depends on how wide
      // the rows come out for this window.
      const { rowW } = laneWidths({
        blocks: content.spec.blocks.length,
        focus: content.spec.focus,
        ...sized
      });
      const blocks = content.spec.blocks.map((groups, block) =>
        groups.map((group) => ({
          key: group.key,
          rows: group.rows.map((r) => {
            const row = content.rowOf({ block, key: r.key });
            return {
              key: r.key,
              tall: row
                ? rowText({ label: row.label, note: rowNote(row), width: rowW }).tall
                : false
            };
          })
        }))
      );
      const layout = layoutLanes({ ...content.spec, blocks, ...sized });
      return lanesSVG({ content, layout, insideOpen });
    };

    if (target?.type === 'actor' && focus) {
      const data = actorFlow({ focusId: focus.id, index, config, model });
      const blocks = [data.inbound.groups, data.outbound.groups];
      const rowBlocks = blocks.map((groups) => groups.flatMap((g) => g.rows));
      const insideNames = data.inside.map(
        (i) =>
          `${byId.get(i.message)?.label ?? i.message}${i.channel === '' ? '' : ` · ${byId.get(i.channel)?.label ?? i.channel}`}`
      );
      title = `What reaches ${focus.label}, and what it sends on`;
      body =
        lanes({
          spec: {
            blocks,
            focus: true,
            left: sideSpec(data.inbound),
            right: sideSpec(data.outbound),
            expanded
          },
          rowOf: lookup(rowBlocks),
          groupOf: lookup(blocks),
          linksOf: ({ side, actorId, rowKey }) =>
            (side === 'left' ? data.inbound : data.outbound).links.filter(
              (l) => l.actorId === actorId && l.rowKey === rowKey
            ),
          captions: {
            left: 'Who sends to it',
            blocks: ['What arrives', 'What leaves'],
            focus: 'Focus',
            right: 'Who receives it'
          },
          focus: { entity: focus, inside: insideNames }
        }) +
        (insideOpen && insideNames.length > 0
          ? `<div class="flow-inside-list"><strong>${insideNames.length} ${escapeHtml(insideNames.length === 1 ? flow.labels.inside.one : flow.labels.inside.many)}</strong><ul>${insideNames.map((n) => `<li>${escapeHtml(n)}</li>`).join('')}</ul></div>`
          : '');
      if (rowBlocks.every((rows) => rows.length === 0)) {
        body = `<p class="flow-empty">Nothing is recorded as reaching or leaving ${escapeHtml(focus.label)} under the current filters.</p>`;
      }
      for (const side of [data.inbound, data.outbound]) {
        shown.push(
          ...side.links.map((l) => l.edge),
          ...side.groups.flatMap((g) => g.rows).flatMap((r) => r.edges)
        );
      }
    } else {
      // A channel opens as lanes while it is small enough to draw with lines; a
      // hub would need dozens, so it opens as the matrix. The user can switch.
      const channelId = target?.type === 'channel' ? target.id : null;
      const hub =
        channelId !== null &&
        channelActorCount({ index, channel: channelId }) > matrixThreshold(flow);
      asMatrix =
        target === null || (channelId !== null && (shape === 'auto' ? hub : shape === 'matrix'));
      if (channelId !== null) {
        const btn = ({ key, label }: { key: 'lanes' | 'matrix'; label: string }): string =>
          `<button type="button" class="layout-btn${(key === 'matrix') === asMatrix ? ' active' : ''}" data-shape="${key}" aria-pressed="${(key === 'matrix') === asMatrix}">${label}</button>`;
        shapeToggle = `<div class="btn-group flow-shape" role="group" aria-label="Draw as lanes or as a matrix">${btn({ key: 'lanes', label: 'Lanes' })}${btn({ key: 'matrix', label: 'Matrix' })}</div>`;
      }
      if (asMatrix) {
        // With no focus the matrix follows the rail's domain and facet rows, so a
        // domain filter narrows the columns; a focused channel shows everyone on it.
        const eligible = focus ? null : eligibleEntityIds({ scope, hideIsolated: false });
        const matrix = buildMatrix({
          index,
          config,
          model,
          focusChannel: channelId,
          toggled: toggledChannels,
          actorAdmitted: (id) => eligible === null || eligible.has(id)
        });
        title = focus
          ? `Who emits and who receives each ${flow.labels.message} on ${focus.label}`
          : `Who emits and who receives each ${flow.labels.message}`;
        body =
          matrix.groups.length === 0
            ? `<p class="flow-empty">No ${escapeHtml(flow.labels.message)}s under the current filters.</p>`
            : matrixHTML({ matrix });
        for (const group of matrix.groups) {
          if (!group.open) continue;
          for (const row of group.rows) {
            for (const cell of row.cells.values()) {
              if (cell.emit) shown.push(cell.emit);
              if (cell.receive) shown.push(cell.receive);
            }
          }
        }
      } else if (focus && target) {
        const data = messageLanes({
          index,
          config,
          model,
          include: (fact) =>
            target.type === 'message' ? fact.message === focus.id : fact.channel === focus.id
        });
        const blocks = [data.groups];
        const styles = new Set(data.groups.flatMap((g) => g.rows).map((r) => r.styleKey));
        const only = styles.size === 1 ? flow.messageStyles?.[[...styles][0] ?? ''] : undefined;
        title =
          target.type === 'message'
            ? `Who emits ${focus.label}, and who receives it`
            : `What travels over ${focus.label}`;
        body =
          data.groups.length === 0
            ? `<p class="flow-empty">Nothing is recorded for ${escapeHtml(focus.label)} under the current filters.</p>`
            : lanes({
                spec: {
                  blocks,
                  focus: false,
                  left: sideSpec(data.left),
                  right: sideSpec(data.right),
                  expanded
                },
                rowOf: lookup(blocks.map((groups) => groups.flatMap((g) => g.rows))),
                groupOf: lookup(blocks),
                linksOf: ({ side, actorId, rowKey }) =>
                  (side === 'left' ? data.left : data.right).links.filter(
                    (l) => l.actorId === actorId && l.rowKey === rowKey
                  ),
                captions: {
                  left: only ? `${only.emitVerb} it` : 'Emits it',
                  blocks: [flow.labels.message],
                  focus: '',
                  right: only ? `${only.receiveVerb} it` : 'Receives it'
                },
                focus: null
              });
        shown.push(...data.left.links.map((l) => l.edge), ...data.right.links.map((l) => l.edge));
      }
    }

    const icon = focus ? entityIcon(focus) : null;
    container.innerHTML = `
      <div class="flow-head">
        <h2 class="flow-title">${icon ? inlineIcon({ iconKey: icon.key, color: icon.color }) : ''}${escapeHtml(title)}</h2>
        ${shapeToggle}
        ${focus ? '<button type="button" class="focus-nav-btn flow-details" data-details>Details</button>' : ''}
        ${legendHTML({ matrix: asMatrix, direct: target?.type === 'actor' })}
      </div>
      <div class="flow-scroll" tabindex="-1">${body}</div>`;
    const nextScroll = container.querySelector('.flow-scroll');
    if (nextScroll) nextScroll.scrollTop = scrollTop;
    return [...new Set(shown)];
  }

  return {
    render(params): Edge[] {
      // A new focus starts folded and at the top; a rail tweak keeps its place.
      if (last?.focusId !== params.focusId) {
        expanded.clear();
        insideOpen = false;
        const scroll = container.querySelector('.flow-scroll');
        if (scroll) scroll.scrollTop = 0;
      }
      last = params;
      return draw(params);
    }
  };
}
