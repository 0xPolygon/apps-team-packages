// What a selection puts in scope: the entities and links a focus (an entity, or
// a whole group through the group: prefix) or a scoped view shows, and how the
// rail rows narrow it. A site relies on this to answer "what touches X".

import { beforeEach, describe, expect, it } from 'vitest';

import type { DashboardModel } from '../src/model.ts';
import type { ComputedView, Scope } from '../src/scripts/state.ts';

import { setDashboard } from '../src/config.ts';
import { GROUP_FOCUS_PREFIX } from '../src/model.ts';
import { computeView, defaultScope } from '../src/scripts/state.ts';
import { noFlowConfig } from './fixtures/config.ts';
import { entity } from './fixtures/model.ts';

// A small estate: a group of two workers, one dependency in and one store out,
// a worker two hops away and an entity with no links.
const model: DashboardModel = {
  entities: [
    { ...entity({ id: 'front', kind: 'worker' }), group: 'pair' },
    { ...entity({ id: 'back', kind: 'worker' }), group: 'pair' },
    entity({ id: 'caller', kind: 'worker' }),
    entity({ id: 'far', kind: 'worker' }),
    entity({ id: 'ledger', kind: 'store' }),
    entity({ id: 'lone', kind: 'job', subtype: 'task' })
  ],
  edges: [
    { from: 'front', to: 'back', kind: 'calls', role: 'calls it', facets: { sure: 'yes' } },
    { from: 'back', to: 'ledger', kind: 'stores', role: 'writes to it' },
    { from: 'caller', to: 'front', kind: 'needs', role: 'needs it', facets: { sure: 'guess' } },
    { from: 'far', to: 'caller', kind: 'calls', role: 'calls it' }
  ],
  domains: []
};

beforeEach(() => {
  setDashboard({ config: noFlowConfig, model });
});

function view({ focusId, scope = defaultScope() }: { focusId: string | null; scope?: Scope }) {
  return computeView({ focusId, scope, hideIsolated: true });
}

function shown(v: ComputedView): { entities: string[]; edges: string[] } {
  return {
    entities: [...v.nodeIds].sort(),
    edges: model.edges
      .filter((e) => v.edgeShown(e) && v.nodeIds.has(e.from) && v.nodeIds.has(e.to))
      .map((e) => `${e.from}>${e.to}`)
      .sort()
  };
}

describe('focusing an entity', () => {
  // Catches a focus that misses a direct neighbour or pulls in one two hops away.
  it('shows the entity and its one-hop neighbours, with the links between them', () => {
    const v = view({ focusId: 'front' });
    expect(shown(v)).deep.equal({
      entities: ['back', 'caller', 'front'],
      edges: ['caller>front', 'front>back']
    });
    expect([...v.anchorIds]).deep.equal(['front']);
  });

  // Catches an unchecked type row failing to hide a neighbour, or hiding the focus itself.
  it('drops a neighbour whose type row is off but never the focus', () => {
    const scope = defaultScope();
    scope.types['store'] = false;
    expect(shown(view({ focusId: 'back', scope })).entities).deep.equal(['back', 'front']);
    expect(shown(view({ focusId: 'ledger', scope })).entities).deep.equal(['back', 'ledger']);
  });

  // Catches an unchecked edge kind still pulling its far end into the view.
  it('drops a neighbour reached only by an edge kind that is off', () => {
    const scope = defaultScope();
    scope.edges['needs'] = false;
    expect(shown(view({ focusId: 'front', scope }))).deep.equal({
      entities: ['back', 'front'],
      edges: ['front>back']
    });
  });

  // Catches the edge-facet filter not applying to a focus view.
  it('drops a neighbour reached only by a link whose facet value is unchecked', () => {
    const scope = defaultScope();
    const sure = scope.edgeFacets['sure'];
    if (!sure) throw new Error('fixture config has no sure facet');
    sure['guess'] = false;
    expect(shown(view({ focusId: 'front', scope })).entities).deep.equal(['back', 'front']);
  });

  // Catches a stale link to a removed entity drawing a phantom node.
  it('shows nothing for an id the model does not have', () => {
    expect(shown(view({ focusId: 'gone' }))).deep.equal({ entities: [], edges: [] });
  });
});

describe('focusing a group', () => {
  // Catches the group: prefix being read as an entity id, or a member left out as an anchor.
  it('anchors every member and shows the neighbours of each', () => {
    const v = view({ focusId: `${GROUP_FOCUS_PREFIX}pair` });
    expect([...v.anchorIds].sort()).deep.equal(['back', 'front']);
    expect(shown(v)).deep.equal({
      entities: ['back', 'caller', 'front', 'ledger'],
      edges: ['back>ledger', 'caller>front', 'front>back']
    });
  });

  // Catches an unknown group falling back to some other view.
  it('shows nothing for a group no entity belongs to', () => {
    expect(shown(view({ focusId: `${GROUP_FOCUS_PREFIX}none` })).entities).deep.equal([]);
  });
});

describe('a scoped view', () => {
  // Catches the type rows or the isolated filter not narrowing an unfocused view.
  it('shows each admitted entity that has a shown link', () => {
    expect(shown(view({ focusId: null })).entities).deep.equal([
      'back',
      'caller',
      'far',
      'front',
      'ledger'
    ]);
    const scope = defaultScope();
    scope.types['worker'] = false;
    expect(shown(view({ focusId: null, scope })).entities).deep.equal(['ledger']);
    expect([
      ...computeView({ focusId: null, scope: defaultScope(), hideIsolated: false }).nodeIds
    ]).include('lone');
  });
});
