// Mutual dependencies and longer rings among a set of directed links.
//
// A layout engine handed a loop has to break it somewhere arbitrary, and the
// reader cannot tell the break from a real hierarchy. So the core finds the
// loops itself: the canvas draws each mutual pair as one double-headed edge
// (config.canvas.mergeMutual), and the rail lists every pair and every longer
// ring by name. Pure functions over ids, so they run in Node tests.

export interface DirectedLink {
  from: string;
  to: string;
}

// The unordered key of a pair, lower id first, so a→b and b→a share it.
export function pairKey({ a, b }: { a: string; b: string }): string {
  return a < b ? `${a}\u0000${b}` : `${b}\u0000${a}`;
}

// Every pair of ids linked in both directions, each once, lower id first, sorted.
export function mutualPairs(links: readonly DirectedLink[]): [string, string][] {
  const directed = new Set<string>();
  for (const { from, to } of links) {
    if (from !== to) directed.add(`${from}\u0000${to}`);
  }
  const pairs = new Map<string, [string, string]>();
  for (const { from, to } of links) {
    if (from === to || !directed.has(`${to}\u0000${from}`)) continue;
    pairs.set(pairKey({ a: from, b: to }), from < to ? [from, to] : [to, from]);
  }
  return [...pairs.values()].sort((x, y) => x[0].localeCompare(y[0]) || x[1].localeCompare(y[1]));
}

// Groups of three or more ids that can all reach each other (strongly connected
// components, by Tarjan's algorithm written without recursion so a long chain
// cannot overflow the stack). A lone mutual pair is not a ring; it is listed as
// a pair. Members and rings are sorted so the output is stable.
export function rings(links: readonly DirectedLink[]): string[][] {
  const next = new Map<string, string[]>();
  const nodes = new Set<string>();
  for (const { from, to } of links) {
    nodes.add(from);
    nodes.add(to);
    if (from === to) continue;
    const list = next.get(from) ?? [];
    list.push(to);
    next.set(from, list);
  }

  const index = new Map<string, number>();
  const low = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const found: string[][] = [];
  let counter = 0;

  for (const root of [...nodes].sort()) {
    if (index.has(root)) continue;
    // Each frame is a node and how far through its neighbours the walk has got.
    const frames: { id: string; at: number }[] = [{ id: root, at: 0 }];
    index.set(root, counter);
    low.set(root, counter);
    counter += 1;
    stack.push(root);
    onStack.add(root);
    while (frames.length > 0) {
      const frame = frames[frames.length - 1];
      if (!frame) break;
      const neighbours = next.get(frame.id) ?? [];
      const neighbour = neighbours[frame.at];
      if (neighbour !== undefined) {
        frame.at += 1;
        if (!index.has(neighbour)) {
          index.set(neighbour, counter);
          low.set(neighbour, counter);
          counter += 1;
          stack.push(neighbour);
          onStack.add(neighbour);
          frames.push({ id: neighbour, at: 0 });
        } else if (onStack.has(neighbour)) {
          low.set(frame.id, Math.min(low.get(frame.id) ?? 0, index.get(neighbour) ?? 0));
        }
        continue;
      }
      frames.pop();
      const parent = frames[frames.length - 1];
      if (parent) {
        low.set(parent.id, Math.min(low.get(parent.id) ?? 0, low.get(frame.id) ?? 0));
      }
      if (low.get(frame.id) !== index.get(frame.id)) continue;
      const component: string[] = [];
      for (;;) {
        const member = stack.pop();
        if (member === undefined) break;
        onStack.delete(member);
        component.push(member);
        if (member === frame.id) break;
      }
      if (component.length > 2) found.push(component.sort());
    }
  }
  return found.sort((a, b) => (a[0] ?? '').localeCompare(b[0] ?? ''));
}
