// What the canvas draws for a view, with the two canvas options a dense estate
// switches on: every link stays a line of its own (canvas.untangle), and an
// entity whose links all lead out of the view says so (canvas.markOutsideLinks).

import { beforeEach, describe, expect, it } from 'vitest';

import type { DashboardConfig } from '../src/config.ts';
import type { DashboardModel } from '../src/model.ts';

import { setDashboard } from '../src/config.ts';
import { buildElements } from '../src/scripts/graph.ts';
import { noFlowConfig } from './fixtures/config.ts';
import { entity } from './fixtures/model.ts';

// Two workers linked twice through one queue, in two kinds; a worker whose one
// link leads to a store the view leaves out, a store the first worker also
// writes to; a worker with no links at all.
const model: DashboardModel = {
  entities: [
    entity({ id: 'hub', kind: 'worker' }),
    entity({ id: 'spoke', kind: 'worker' }),
    entity({ id: 'belt', kind: 'queue' }),
    entity({ id: 'outsider', kind: 'worker' }),
    entity({ id: 'vault', kind: 'store' }),
    entity({ id: 'island', kind: 'worker' })
  ],
  edges: [
    { from: 'hub', to: 'spoke', kind: 'needs', via: ['belt'], role: 'needs it' },
    { from: 'hub', to: 'spoke', kind: 'calls', via: ['belt'], role: 'calls it' },
    { from: 'outsider', to: 'vault', kind: 'stores', role: 'writes to it' },
    { from: 'hub', to: 'vault', kind: 'stores', role: 'writes to it' }
  ],
  domains: []
};

const config: DashboardConfig = {
  ...noFlowConfig,
  canvas: { ...noFlowConfig.canvas, untangle: true, markOutsideLinks: true }
};

beforeEach(() => {
  setDashboard({ config, model });
});

function draw(ids: string[]) {
  return buildElements(new Set(ids), {
    groupBySecondary: false,
    edgeShown: () => true,
    flaggedIds: new Set(),
    impactedIds: new Set()
  });
}

describe('the canvas', () => {
  // Catches two links between one pair drawn one over the other, so one kind
  // goes unseen.
  it('gives two links of different kinds between the same pair different bows', () => {
    const lines = draw(['hub', 'spoke', 'belt'])
      .filter(
        (el) => el.group === 'edges' && el.data.source === 'hub' && el.data.target === 'spoke'
      )
      .map((el) => el.data);
    expect(lines.map((d) => d['kind']).sort()).deep.equal(['calls', 'needs']);
    const [first, second] = lines;
    expect(first?.['bow']).not.equal(second?.['bow']);
  });

  // Catches a linked entity drawn as if it had no links, and a mark on one
  // whose line is drawn or that has no links at all.
  it('marks an entity whose only links lead outside the view, and no other', () => {
    const nodes = draw(['hub', 'spoke', 'belt', 'outsider', 'island'])
      .filter((el) => el.group === 'nodes')
      .map((el) => el.data);
    const node = (id: string) => nodes.find((d) => d.id === id);
    expect(node('outsider')).property('note', '↗ 1 link out of view');
    for (const id of ['hub', 'spoke', 'belt', 'island']) {
      expect(node(id), id).not.property('note');
    }
  });
});
