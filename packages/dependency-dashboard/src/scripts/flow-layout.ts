// Lane geometry for the flow renderer: where each actor, row and line goes.
//
// A fixed layout, not a graph engine: every column has a known x, rows stack
// top to bottom, and an actor sits beside the rows it is linked to. Everything
// travels left to right, so the picture cannot contain a loop and nothing has
// to decide where to break one. Pure numbers in, pure numbers out, so the rules
// (no overlaps, the same actor on both sides, folding long groups) are tested
// without a browser.

export interface LaneRowSpec {
  key: string;
  // Two lines of text instead of one (rowText decides): the row is taller.
  tall?: boolean;
}

export interface LaneGroupSpec {
  key: string;
  rows: LaneRowSpec[];
}

export interface LaneLinkSpec {
  actorId: string;
  rowKey: string;
}

export interface LaneSpec {
  // Row blocks, left to right: one block for message lanes, two (what arrives,
  // what leaves) around a focus box for an actor in focus.
  blocks: LaneGroupSpec[][];
  // Whether a focus box stands between the two blocks.
  focus: boolean;
  // Actor lanes and their lines: `left` meets the first block, `right` the last.
  left: { actors: string[]; links: LaneLinkSpec[] };
  right: { actors: string[]; links: LaneLinkSpec[] };
  // Group keys the user expanded past the fold.
  expanded: ReadonlySet<string>;
  // The width to fill. Columns widen or narrow to fit it, within limits, so names
  // stay readable at their real size instead of the whole picture being scaled.
  width?: number;
}

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LaneNode extends Box {
  id: string;
  side: 'left' | 'right';
  // Present on both sides: drawn twice, highlighted together.
  twin: boolean;
}

export interface LaneRow extends Box {
  key: string;
  block: number;
}

export interface LaneHeading {
  key: string;
  block: number;
  x: number;
  y: number;
}

// A "+ n more" row standing for the rows of a group beyond the fold.
export interface LaneFold extends Box {
  groupKey: string;
  block: number;
  hidden: number;
}

export interface LaneLine {
  // 'outer' joins an actor and a row; 'inner' joins a row and the focus box.
  type: 'outer' | 'inner';
  side: 'left' | 'right';
  actorId?: string;
  rowKey: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface LaneLayout {
  width: number;
  height: number;
  nodes: LaneNode[];
  rows: LaneRow[];
  headings: LaneHeading[];
  folds: LaneFold[];
  focusBox: Box | null;
  lines: LaneLine[];
  // x of each column, for the captions above them.
  columns: { left: number; blocks: number[]; focus: number | null; right: number };
}

// Narrowest and widest the columns go, as a share of their natural width. Below
// the narrow limit the view scrolls sideways rather than truncate every name.
const MIN_SCALE = 0.72;
const MAX_SCALE = 1.3;

export const LANE = {
  nodeW: 200,
  nodeH: 30,
  nodeGap: 8,
  rowW: 330,
  rowH: 26,
  // A row whose name and note do not fit on one line.
  rowTallH: 40,
  rowGap: 7,
  headingH: 24,
  groupGap: 14,
  focusW: 172,
  // Room between columns for the curves.
  gutter: 54,
  top: 40,
  bottom: 24,
  // Rows of a group shown before the rest fold into "+ n more".
  fold: 12
};

// Stacks boxes in one column so none overlaps, each as close as it can get to
// the y it wants (the middle of the rows it is linked to).
function stack({
  wanted,
  height,
  gap,
  top
}: {
  wanted: { id: string; y: number }[];
  height: number;
  gap: number;
  top: number;
}): Map<string, number> {
  const placed = new Map<string, number>();
  let floor = top;
  for (const item of [...wanted].sort((a, b) => a.y - b.y || a.id.localeCompare(b.id))) {
    const y = Math.max(item.y - height / 2, floor);
    placed.set(item.id, y);
    floor = y + height + gap;
  }
  return placed;
}

// The column widths for a spec, before anything is placed: what is written in a
// row depends on how wide the row will be.
export function laneWidths({
  blocks,
  focus,
  width
}: {
  blocks: number;
  focus: boolean;
  width?: number;
}): { nodeW: number; rowW: number; focusW: number; gutter: number } {
  const natural =
    2 * LANE.nodeW +
    blocks * (LANE.rowW + LANE.gutter) +
    LANE.gutter +
    (focus ? LANE.focusW + LANE.gutter : 0);
  const scale = Math.min(MAX_SCALE, Math.max(MIN_SCALE, (width ?? natural) / natural));
  return {
    nodeW: Math.round(LANE.nodeW * scale),
    rowW: Math.round(LANE.rowW * scale),
    focusW: Math.round(LANE.focusW * scale),
    gutter: Math.round(LANE.gutter * scale)
  };
}

// Approximate width of one character of the 11px monospace names, and of the
// 9px notes. SVG text cannot measure or wrap itself.
export const CHAR_W = 6.7;
export const SMALL_CHAR_W = 5.5;

// A name cut into at most two lines of `max` characters, at a word boundary
// where there is one (a hyphen, a slash, a dot, or where camelCase starts a new
// word), so the reader gets the whole name instead of its first half. Only a
// name too long for two lines loses its end.
export function splitName({ text, max }: { text: string; max: number }): string[] {
  if (text.length <= max) return [text];
  let at = -1;
  for (let i = 1; i <= Math.min(max, text.length - 1); i += 1) {
    const before = text.charAt(i - 1);
    const here = text.charAt(i);
    const afterMark = '-/._'.includes(before);
    const camel = /[a-z0-9]/.test(before) && /[A-Z]/.test(here);
    if (afterMark || camel) at = i;
  }
  // No boundary in reach, or only one that strands a few characters: cut at the width.
  if (at < max / 3) at = max;
  const rest = text.slice(at);
  return [text.slice(0, at), rest.length <= max ? rest : `${rest.slice(0, max - 1)}…`];
}

export interface RowText {
  // The name, on one line or two.
  name: string[];
  // Where the note (a flag, "hidden by filters") is written: beside a one-line
  // name, under it, after the second line of a two-line name, or only in the
  // tooltip when the name fills both lines.
  note: 'beside' | 'below' | 'after' | 'tooltip' | 'none';
  tall: boolean;
}

// How a row's name and its note share the row. The name is never cut to make
// room for the note: the note moves under it, and the row grows a line.
export function rowText({
  label,
  note,
  width
}: {
  label: string;
  note: string;
  // The row's width, glyph and padding included.
  width: number;
}): RowText {
  const room = width - 34;
  const noteW = note === '' ? 0 : (note.length + 4) * SMALL_CHAR_W;
  if (label.length * CHAR_W + noteW <= room) {
    return { name: [label], note: note === '' ? 'none' : 'beside', tall: false };
  }
  const max = Math.max(4, Math.floor(room / CHAR_W));
  if (label.length <= max) return { name: [label], note: 'below', tall: true };
  const name = splitName({ text: label, max });
  const second = name[1] ?? '';
  const where = note === '' ? 'none' : second.length * CHAR_W + noteW <= room ? 'after' : 'tooltip';
  return { name, note: where, tall: true };
}

export function layoutLanes(spec: LaneSpec): LaneLayout {
  const { blocks, focus, left, right, expanded } = spec;
  const { nodeW, rowW, focusW, gutter } = laneWidths({
    blocks: blocks.length,
    focus,
    ...(spec.width !== undefined ? { width: spec.width } : {})
  });
  const leftX = 0;
  const blockX: number[] = [];
  let cursor = nodeW + gutter;
  let focusX: number | null = null;
  blocks.forEach((_, i) => {
    blockX.push(cursor);
    cursor += rowW + gutter;
    if (focus && i === 0) {
      focusX = cursor;
      cursor += focusW + gutter;
    }
  });
  const rightX = cursor;
  const width = rightX + nodeW;

  const rows: LaneRow[] = [];
  const headings: LaneHeading[] = [];
  const folds: LaneFold[] = [];
  const rowAt = new Map<string, LaneRow>();
  // Where a line to a folded row lands instead.
  const foldAt = new Map<string, LaneFold>();
  let bottom = LANE.top;
  blocks.forEach((groups, block) => {
    const x = blockX[block] ?? 0;
    let y = LANE.top;
    for (const group of groups) {
      headings.push({ key: group.key, block, x, y });
      y += LANE.headingH;
      const open = expanded.has(group.key) || group.rows.length <= LANE.fold;
      const shown = open ? group.rows : group.rows.slice(0, LANE.fold - 1);
      for (const row of shown) {
        const h = row.tall ? LANE.rowTallH : LANE.rowH;
        const placed: LaneRow = { key: row.key, block, x, y, w: rowW, h };
        rows.push(placed);
        rowAt.set(`${block} ${row.key}`, placed);
        y += h + LANE.rowGap;
      }
      if (!open) {
        const fold: LaneFold = {
          groupKey: group.key,
          block,
          hidden: group.rows.length - shown.length,
          x,
          y,
          w: rowW,
          h: LANE.rowH
        };
        folds.push(fold);
        for (const row of group.rows.slice(shown.length)) foldAt.set(`${block} ${row.key}`, fold);
        y += LANE.rowH + LANE.rowGap;
      }
      y += LANE.groupGap - LANE.rowGap;
    }
    bottom = Math.max(bottom, y);
  });

  const lastBlock = blocks.length - 1;
  const target = ({ block, rowKey }: { block: number; rowKey: string }): Box | undefined =>
    rowAt.get(`${block} ${rowKey}`) ?? foldAt.get(`${block} ${rowKey}`);

  const twins = new Set(left.actors.filter((a) => right.actors.includes(a)));
  const nodes: LaneNode[] = [];
  const lines: LaneLine[] = [];
  const placeSide = ({
    side,
    block,
    x
  }: {
    side: 'left' | 'right';
    block: number;
    x: number;
  }): void => {
    const lane = side === 'left' ? left : right;
    const wanted = lane.actors.map((id) => {
      const ys = lane.links
        .filter((l) => l.actorId === id)
        .flatMap((l) => {
          const box = target({ block, rowKey: l.rowKey });
          return box ? [box.y + box.h / 2] : [];
        });
      const mean = ys.length > 0 ? ys.reduce((s, v) => s + v, 0) / ys.length : LANE.top;
      return { id, y: mean };
    });
    const placed = stack({ wanted, height: LANE.nodeH, gap: LANE.nodeGap, top: LANE.top });
    for (const id of lane.actors) {
      const y = placed.get(id) ?? LANE.top;
      nodes.push({ id, side, twin: twins.has(id), x, y, w: nodeW, h: LANE.nodeH });
      bottom = Math.max(bottom, y + LANE.nodeH + LANE.nodeGap);
    }
    // One line per actor and landing box: several folded rows share a landing.
    const drawn = new Set<string>();
    for (const link of lane.links) {
      const box = target({ block, rowKey: link.rowKey });
      const y = placed.get(link.actorId);
      if (!box || y === undefined) continue;
      const key = `${link.actorId} ${box.x} ${box.y}`;
      if (drawn.has(key)) continue;
      drawn.add(key);
      const mid = y + LANE.nodeH / 2;
      lines.push(
        side === 'left'
          ? {
              type: 'outer',
              side,
              actorId: link.actorId,
              rowKey: link.rowKey,
              x1: x + nodeW,
              y1: mid,
              x2: box.x,
              y2: box.y + box.h / 2
            }
          : {
              type: 'outer',
              side,
              actorId: link.actorId,
              rowKey: link.rowKey,
              x1: box.x + box.w,
              y1: box.y + box.h / 2,
              x2: x,
              y2: mid
            }
      );
    }
  };
  placeSide({ side: 'left', block: 0, x: leftX });
  placeSide({ side: 'right', block: lastBlock, x: rightX });

  const height = bottom + LANE.bottom;
  let focusBox: Box | null = null;
  if (focusX !== null) {
    const fx: number = focusX;
    focusBox = { x: fx, y: LANE.top, w: focusW, h: bottom - LANE.top };
    // Straight lines between each row and the focus box: in on the left, out on
    // the right, at the row's own height.
    for (const row of rows) {
      const y = row.y + row.h / 2;
      lines.push(
        row.block === 0
          ? {
              type: 'inner',
              side: 'left',
              rowKey: row.key,
              x1: row.x + row.w,
              y1: y,
              x2: fx,
              y2: y
            }
          : {
              type: 'inner',
              side: 'right',
              rowKey: row.key,
              x1: fx + focusW,
              y1: y,
              x2: row.x,
              y2: y
            }
      );
    }
  }

  return {
    width,
    height,
    nodes,
    rows,
    headings,
    folds,
    focusBox,
    lines,
    columns: { left: leftX, blocks: blockX, focus: focusX, right: rightX }
  };
}

// The SVG path of a line: a horizontal S-curve, so every line leaves and
// arrives level and an arrowhead can always point right.
export function linePath({
  x1,
  y1,
  x2,
  y2
}: {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}): string {
  if (y1 === y2) return `M${x1} ${y1}L${x2} ${y2}`;
  const bend = (x2 - x1) / 2;
  return `M${x1} ${y1}C${x1 + bend} ${y1} ${x2 - bend} ${y2} ${x2} ${y2}`;
}
