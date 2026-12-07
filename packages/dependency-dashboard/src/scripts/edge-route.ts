// Where a line on the canvas bends, as plain geometry.
//
// The graph library draws every line between two nodes the same way, so two
// kinds of link between one pair land on top of each other, and a line whose
// straight path crosses a third node disappears behind it and reads as that
// node's link. The library has no routing of its own and the ranked layout
// throws its routes away, so the core decides the bend: how far the middle of
// a line bows away from the straight path (its "bow", in the library's own
// units and sign). Pure numbers in and out, so the rules are tested in Node.

import { pairKey } from './loops.ts';

// The bow the stylesheet gives every line that routes through other entities.
export const VIA_BOW = 40;

// How much further out each later pair of parallel lines bows: enough that the
// badges at their middles do not overlap.
const PARALLEL_STEP = 50;

export interface BowLink {
  id: string;
  from: string;
  to: string;
}

// Lines that share both ends, each given its own bow: the first keeps the
// stylesheet's, the next takes the other side, later ones step further out.
// Sides are counted from one fixed end of the pair, because a bow's sign
// follows the line's own direction and two opposite lines would otherwise both
// "go left" onto each other. Returns only the lines that need a bow of their own.
export function parallelBows(links: readonly BowLink[]): Map<string, number> {
  const byPair = new Map<string, BowLink[]>();
  for (const link of links) {
    if (link.from === link.to) continue;
    const key = pairKey({ a: link.from, b: link.to });
    const list = byPair.get(key) ?? [];
    list.push(link);
    byPair.set(key, list);
  }
  const bows = new Map<string, number>();
  for (const list of byPair.values()) {
    if (list.length < 2) continue;
    list.forEach((link, i) => {
      const side = i % 2 === 0 ? 1 : -1;
      const fromLowEnd = side * (VIA_BOW + PARALLEL_STEP * Math.floor(i / 2));
      const bow = link.from < link.to ? fromLowEnd : -fromLowEnd;
      if (bow !== VIA_BOW) bows.set(link.id, bow);
    });
  }
  return bows;
}

export interface RouteNode {
  id: string;
  // Centre and size.
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface RouteEdge {
  id: string;
  source: string;
  target: string;
  // The bow it has before routing: 0 for a straight line.
  bow: number;
}

// The middle of one side of a node, where a routed line leaves or arrives.
export type Port = 'left' | 'right' | 'top' | 'bottom';

export interface Ports {
  source: Port;
  target: Port;
}

export interface Route {
  bow: number;
  // Null leaves the ends where the library puts them: aimed at the other node's centre.
  ports: Ports | null;
}

interface Point {
  x: number;
  y: number;
}

// Sideways room between two nodes before a line joins their facing sides. Less
// than this and the line would double back on itself.
const MIN_GAP = 20;

// The facing sides of two nodes. The library aims a line at the other node's
// centre, so between two wide nodes in different rows it leaves through the
// bottom edge and runs straight into the node below. Leaving from the side that
// faces the target keeps it in the gap between the columns. Sideways wins over
// up-and-down because a ranked layout puts the gaps between its columns.
export function facingPorts({
  source,
  target
}: {
  source: RouteNode;
  target: RouteNode;
}): Ports | null {
  const gapX = Math.abs(target.x - source.x) - (source.w + target.w) / 2;
  const gapY = Math.abs(target.y - source.y) - (source.h + target.h) / 2;
  if (gapX >= MIN_GAP) {
    return target.x > source.x
      ? { source: 'right', target: 'left' }
      : { source: 'left', target: 'right' };
  }
  if (gapY >= MIN_GAP) {
    return target.y > source.y
      ? { source: 'bottom', target: 'top' }
      : { source: 'top', target: 'bottom' };
  }
  return null;
}

function portPoint({ node, port }: { node: RouteNode; port: Port }): Point {
  if (port === 'left') return { x: node.x - node.w / 2, y: node.y };
  if (port === 'right') return { x: node.x + node.w / 2, y: node.y };
  if (port === 'top') return { x: node.x, y: node.y - node.h / 2 };
  return { x: node.x, y: node.y + node.h / 2 };
}

// Where the ray from a node's centre towards a point leaves the node's box.
function exitPoint({ node, toward }: { node: RouteNode; toward: Point }): Point {
  const dx = toward.x - node.x;
  const dy = toward.y - node.y;
  if (dx === 0 && dy === 0) return { x: node.x, y: node.y };
  const scale = Math.min(
    dx === 0 ? Infinity : node.w / 2 / Math.abs(dx),
    dy === 0 ? Infinity : node.h / 2 / Math.abs(dy)
  );
  return { x: node.x + dx * scale, y: node.y + dy * scale };
}

// The points of the curve the library draws for a bow: one control point, set
// off from the middle of the centre-to-centre path by the bow, on the line's
// left for a positive bow (screen coordinates, y down). The ends are the ports,
// or without ports where the node's box meets the way to the control point.
export function curvePoints({
  source,
  target,
  bow,
  ports,
  samples = 32
}: {
  source: RouteNode;
  target: RouteNode;
  bow: number;
  ports: Ports | null;
  samples?: number;
}): Point[] {
  const a = exitPoint({ node: source, toward: target });
  const b = exitPoint({ node: target, toward: source });
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = Math.hypot(dx, dy);
  if (length === 0) return [];
  const control = {
    x: (a.x + b.x) / 2 + (-dy / length) * bow,
    y: (a.y + b.y) / 2 + (dx / length) * bow
  };
  const start = ports
    ? portPoint({ node: source, port: ports.source })
    : bow === 0
      ? a
      : exitPoint({ node: source, toward: control });
  const end = ports
    ? portPoint({ node: target, port: ports.target })
    : bow === 0
      ? b
      : exitPoint({ node: target, toward: control });
  const points: Point[] = [];
  for (let i = 0; i <= samples; i += 1) {
    const t = i / samples;
    const u = 1 - t;
    points.push({
      x: u * u * start.x + 2 * u * t * control.x + t * t * end.x,
      y: u * u * start.y + 2 * u * t * control.y + t * t * end.y
    });
  }
  return points;
}

// How many nodes, other than its own two ends, the curve passes behind.
export function nodesCrossed({
  edge,
  route,
  nodes,
  margin
}: {
  edge: RouteEdge;
  route: Route;
  nodes: readonly RouteNode[];
  margin: number;
}): number {
  const source = nodes.find((n) => n.id === edge.source);
  const target = nodes.find((n) => n.id === edge.target);
  if (!source || !target) return 0;
  const points = curvePoints({ source, target, ...route });
  let crossed = 0;
  for (const node of nodes) {
    if (node.id === edge.source || node.id === edge.target) continue;
    const halfW = node.w / 2 + margin;
    const halfH = node.h / 2 + margin;
    if (points.some((p) => Math.abs(p.x - node.x) <= halfW && Math.abs(p.y - node.y) <= halfH)) {
      crossed += 1;
    }
  }
  return crossed;
}

// Bows tried, smallest first, when a line's own path crosses a node.
const DETOURS = [30, 60, 90, 120, 160, 200, 260, 320];

// Two lines between the same pair stay at least this far apart in bow, or one
// reads as the other's shadow.
const MIN_SPREAD = 30;

// The route of every edge once none passes behind a node it does not touch.
// Each edge joins the facing sides of its two nodes. One whose path is then
// clear keeps its bow. One that still crosses a node takes the smallest detour
// that clears every node, on its own side first; if no detour is clear it takes
// the one that crosses fewest. Two edges between the same pair never end on the
// same bow, or one would hide the other.
export function routeAround({
  nodes,
  edges,
  margin = 6
}: {
  nodes: readonly RouteNode[];
  edges: readonly RouteEdge[];
  margin?: number;
}): Map<string, Route> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const routed = new Map<string, Route>();
  // Bows in use per pair of ends, measured from the pair's lower id.
  const taken = new Map<string, number[]>();
  for (const edge of edges) {
    const source = byId.get(edge.source);
    const target = byId.get(edge.target);
    if (!source || !target || source === target) {
      routed.set(edge.id, { bow: edge.bow, ports: null });
      continue;
    }
    const ports = facingPorts({ source, target });
    const flip = edge.source < edge.target ? 1 : -1;
    const pair = pairKey({ a: edge.source, b: edge.target });
    const used = taken.get(pair) ?? [];
    taken.set(pair, used);
    const side = edge.bow < 0 ? -1 : 1;
    const free = (bow: number): boolean =>
      used.every((other) => Math.abs(bow * flip - other) >= MIN_SPREAD);
    const candidates = [
      edge.bow,
      ...(edge.bow === 0 ? [] : [0]),
      ...DETOURS.flatMap((d) => [side * d, -side * d])
    ].filter((bow, i, all) => all.indexOf(bow) === i && free(bow));
    let best: Route = { bow: edge.bow, ports };
    let fewest = Infinity;
    // Facing sides first. Where every bow from there still crosses a node, the
    // library's own ends (aimed at the other node) give a second family of curves.
    search: for (const ends of ports ? [ports, null] : [null]) {
      for (const bow of candidates) {
        const route = { bow, ports: ends };
        const crossed = nodesCrossed({ edge, route, nodes, margin });
        if (crossed < fewest) {
          best = route;
          fewest = crossed;
        }
        if (crossed === 0) break search;
      }
    }
    used.push(best.bow * flip);
    routed.set(edge.id, best);
  }
  return routed;
}

// The zoom and pan that centre a drawing in its viewport without magnifying a
// small one past `maxZoom`: fitting one node to the window makes it fill the
// screen, which says nothing and hides that it is one ordinary node.
export function cappedFit({
  box,
  width,
  height,
  padding,
  maxZoom
}: {
  // The drawing's bounding box, in model coordinates.
  box: { x1: number; y1: number; w: number; h: number };
  width: number;
  height: number;
  padding: number;
  maxZoom: number;
}): { zoom: number; pan: { x: number; y: number } } {
  const fit = Math.min(
    box.w > 0 ? (width - 2 * padding) / box.w : Infinity,
    box.h > 0 ? (height - 2 * padding) / box.h : Infinity
  );
  const zoom = Math.max(0.01, Math.min(fit, maxZoom));
  return {
    zoom,
    pan: {
      x: (width - zoom * (2 * box.x1 + box.w)) / 2,
      y: (height - zoom * (2 * box.y1 + box.h)) / 2
    }
  };
}
