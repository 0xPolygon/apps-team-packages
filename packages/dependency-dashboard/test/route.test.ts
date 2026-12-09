// The URL hash is the dashboard's only persistence: a pasted link must reopen
// the sender's exact view. These pin that every route the builder writes parses
// back to the same state, and that a stale or hand-edited link degrades instead
// of failing.

import { beforeEach, describe, expect, it } from 'vitest';

import type { DashboardConfig } from '../src/config.ts';
import type { DashboardModel } from '../src/model.ts';
import type { FlowShape, Route, ScopedRenderer, ViewOptions } from '../src/scripts/route.ts';
import type { Scope } from '../src/scripts/state.ts';

import { setDashboard } from '../src/config.ts';
import { loopMembersOf } from '../src/model.ts';
import { defaultViewOptions, parseRoute, routeToHash } from '../src/scripts/route.ts';
import { applyLens, defaultScope } from '../src/scripts/state.ts';
import { exampleConfig, noFlowConfig } from './fixtures/config.ts';
import { exampleModel } from './fixtures/model.ts';

// The example estate plus one of each optional scope dimension the fixture
// lacks: an entity facet, a flag and two domains, so every URL list param is
// exercised.
const SWATCH_RAIL = {
  rowLabel: 'label',
  swatchClass: 'swatch',
  countNoun: 'entities',
  countSubject: 'label'
} as const;

const config: DashboardConfig = {
  ...exampleConfig,
  facets: [
    {
      id: 'size',
      label: 'Size',
      values: [
        { key: 'small', label: 'Small', color: '#111111' },
        { key: 'large', label: 'Large', color: '#222222', defaultVisible: false }
      ],
      rail: { title: 'Size', attr: 'size', urlParam: 's', ...SWATCH_RAIL }
    }
  ],
  flags: {
    title: 'Marks',
    attr: 'mark',
    urlParam: 'g',
    items: [
      { key: 'retired', facet: 'retired', label: 'Retired', color: '#333333' },
      { key: 'planned', facet: 'planned', label: 'Planned', color: '#444444' }
    ]
  }
};

const model: DashboardModel = {
  ...exampleModel,
  domains: [
    { id: 'north', label: 'North', color: '#555555', description: 'North side' },
    { id: 'south', label: 'South', color: '#666666', description: 'South side' }
  ]
};

const TYPE_KEYS = config.kinds.map((k) => k.key);
const TOGGLE_EDGE_KEYS = config.edgeKinds.map((k) => k.key);

beforeEach(() => {
  setDashboard({ config, model });
});

function roundTrip(route: Route): void {
  expect(parseRoute(routeToHash(route))).deep.equal(route);
}

function row({ record, key }: { record: Record<string, Record<string, boolean>>; key: string }) {
  const found = record[key];
  if (!found) throw new Error(`scope has no row ${key}`);
  return found;
}

// Every list param partly on, matching no lens and no default.
function mixedScope(): Scope {
  const scope = defaultScope();
  for (const k of TYPE_KEYS) scope.types[k] = k === 'job' || k === 'store';
  for (const k of TOGGLE_EDGE_KEYS) scope.edges[k] = k === 'needs' || k === 'emits';
  scope.domains['north'] = false;
  row({ record: scope.facets, key: 'size' })['large'] = true;
  row({ record: scope.facets, key: 'size' })['small'] = false;
  scope.flags['planned'] = false;
  row({ record: scope.edgeFacets, key: 'sure' })['guess'] = false;
  return scope;
}

function everythingOff(): Scope {
  const scope = defaultScope();
  for (const record of [scope.types, scope.edges, scope.domains, scope.flags]) {
    for (const k of Object.keys(record)) record[k] = false;
  }
  for (const group of [scope.facets, scope.edgeFacets]) {
    for (const values of Object.values(group)) {
      for (const k of Object.keys(values)) values[k] = false;
    }
  }
  return scope;
}

function allViewOptions(): ViewOptions[] {
  const out: ViewOptions[] = [];
  for (const layout of ['dagre', 'cose'] as const) {
    for (const hideIsolated of [true, false]) {
      for (const groupBySecondary of [true, false]) {
        for (const showOverlay of [true, false]) {
          out.push({ layout, hideIsolated, groupBySecondary, showOverlay });
        }
      }
    }
  }
  return out;
}

function scoped({
  renderer,
  scope = defaultScope(),
  options = defaultViewOptions({ kind: 'scoped' }),
  shape
}: {
  renderer: ScopedRenderer;
  scope?: Scope;
  options?: ViewOptions;
  shape?: FlowShape;
}): Route {
  return { kind: 'scoped', renderer, scope, options, ...(shape ? { flow: { shape } } : {}) };
}

function focus({
  id,
  scope = defaultScope(),
  options = defaultViewOptions({ kind: 'entity' }),
  shape
}: {
  id: string;
  scope?: Scope;
  options?: ViewOptions;
  shape?: FlowShape;
}): Route {
  return { kind: 'entity', id, scope, options, ...(shape ? { flow: { shape } } : {}) };
}

describe('route codec round trip', () => {
  // Catches a renderer (table, graph, flow) or the focus view not surviving a pasted link.
  it('round-trips every view', () => {
    for (const renderer of ['table', 'graph', 'flow'] as const) roundTrip(scoped({ renderer }));
    roundTrip(focus({ id: 'basket' }));
    roundTrip(focus({ id: 'basket', shape: 'auto' }));
  });

  // Catches a layout or a View-menu toggle (groupBySecondary, showOverlay included)
  // that is dropped or read back under another name.
  it('round-trips every layout and toggle combination', () => {
    for (const options of allViewOptions()) {
      roundTrip(scoped({ renderer: 'graph', options }));
      roundTrip(scoped({ renderer: 'table', options }));
      roundTrip(focus({ id: 'checkout', options }));
    }
  });

  // Catches a scope list (types, edges, domains, facet, flags, edge facet) encoded
  // only as a deviation from defaults, or one that loses a row.
  it('round-trips a mixed scope, an all-off scope and every lens', () => {
    roundTrip(scoped({ renderer: 'table', scope: mixedScope() }));
    roundTrip(scoped({ renderer: 'graph', scope: everythingOff() }));
    roundTrip(focus({ id: 'depot', scope: mixedScope() }));
    for (const lens of config.lensOrder) {
      const scope = mixedScope();
      applyLens({ scope, lens });
      roundTrip(scoped({ renderer: 'graph', scope }));
    }
  });

  // Catches a chosen flow shape lost from a scoped or focus link.
  it('round-trips each chosen flow shape', () => {
    for (const shape of ['lanes', 'matrix'] as const) {
      roundTrip(scoped({ renderer: 'flow', shape }));
      roundTrip(focus({ id: 'tasks-main', shape }));
    }
  });

  // Catches an id with reserved URL characters splitting the path or the query.
  it('round-trips focus ids that need percent-encoding, the group prefix included', () => {
    for (const id of ['group:pair', 'a?b&c=d', 'x/y #z']) roundTrip(focus({ id }));
  });
});

describe('route codec tolerance', () => {
  // Catches a link that throws, or flips other rows, on a token the config no longer has.
  it('ignores unknown tokens instead of throwing', () => {
    const route = parseRoute(
      '#/g?v=graph&y=spiral&o=groupBySecondary,nope&t=worker,nope&e=calls,nope&d=south,nope&s=large,nope&g=retired,nope&k=yes,nope'
    );
    if (route.kind !== 'scoped') throw new Error('expected a scoped route');
    expect(route.options).deep.equal({
      ...defaultViewOptions({ kind: 'scoped' }),
      hideIsolated: false,
      groupBySecondary: true
    });
    expect(TYPE_KEYS.filter((k) => route.scope.types[k])).deep.equal(['worker']);
    expect(TOGGLE_EDGE_KEYS.filter((k) => route.scope.edges[k])).deep.equal(['calls']);
    expect(route.scope.domains).deep.equal({ north: false, south: true });
    expect(route.scope.facets).deep.equal({ size: { small: false, large: true } });
    expect(route.scope.flags).deep.equal({ retired: true, planned: false });
    expect(route.scope.edgeFacets).deep.equal({ sure: { yes: true, maybe: false, guess: false } });
  });

  // Catches an unknown renderer or flow shape being taken literally.
  it('falls back to the table and the automatic shape for unknown values', () => {
    expect(parseRoute('#/g?v=chart')).deep.equal(scoped({ renderer: 'table' }));
    expect(parseRoute('#/g?v=flow&f=spiral')).deep.equal(scoped({ renderer: 'flow' }));
  });

  // Catches an old link (minted before a param existed) losing the defaults for
  // that param, and an empty list not meaning "all off".
  it('reads an absent param as the default and an empty one as all off', () => {
    expect(parseRoute('#/g?v=graph')).deep.equal(scoped({ renderer: 'graph' }));
    expect(parseRoute('#/e/basket')).deep.equal(focus({ id: 'basket' }));
    expect(parseRoute('#/g?v=graph&y=cose&o=&t=&e=&d=&s=&g=&k=')).deep.equal(
      scoped({
        renderer: 'graph',
        scope: everythingOff(),
        options: {
          layout: 'cose',
          hideIsolated: false,
          groupBySecondary: false,
          showOverlay: false
        }
      })
    );
  });

  // Catches a flow link opening a renderer the site does not have.
  it('ignores v=flow on a config with no flow renderer', () => {
    setDashboard({ config: noFlowConfig, model });
    expect(parseRoute('#/g?v=flow')).include({ kind: 'scoped', renderer: 'table' });
    expect(parseRoute('#/e/basket?v=flow&f=lanes')).not.property('flow');
  });

  // Catches a link cut inside a percent escape throwing at start-up.
  it('sends an entity link cut inside an escape to the launchpad', () => {
    expect(parseRoute('#/e/basket%E2%8')).deep.equal({ kind: 'launchpad' });
  });

  // Catches a loop link cut inside a member's (doubly escaped) escape throwing at start-up.
  it('reads a loop link cut inside a member escape as no loop', () => {
    const route = parseRoute('#/e/loop%3Aa%25E2%258%2Bbasket');
    if (route.kind !== 'entity') throw new Error('expected an entity route');
    expect(loopMembersOf(route.id)).equal(null);
  });

  // Catches a malformed path opening a broken view rather than the launchpad.
  it('sends an unrecognised path to the launchpad', () => {
    for (const hash of ['', '#', '#/', '#/nowhere', '#/e/']) {
      expect(parseRoute(hash)).deep.equal({ kind: 'launchpad' });
    }
  });
});
