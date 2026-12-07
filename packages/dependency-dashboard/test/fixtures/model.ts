// An invented estate of workers, jobs and queues, in the core's own model types.
// Nothing here describes a real system: the names are made up so that the core's
// optional features (the flow view, the link-facet filter, line patterns, the
// mutual merge) are exercised by data no real estate supplies, and a test
// written in one real estate's words would not notice that estate's vocabulary
// leaking into the core.

import type { DashboardModel, Edge, Entity } from '../../src/model.ts';

export function entity({
  id,
  kind,
  subtype
}: {
  id: string;
  kind: string;
  subtype?: string;
}): Entity {
  return { id, label: id, kind, domains: [], facets: {}, ...(subtype ? { subtype } : {}) };
}

export function fact({
  kind,
  from,
  to,
  via,
  sure = 'yes'
}: {
  kind: 'emits' | 'receives';
  from: string;
  to: string;
  via: string;
  sure?: string;
}): Edge {
  return { from, to, kind, via: [via], role: `${kind} it`, facets: { sure } };
}

export const EDGES: Edge[] = [
  // order-placed: basket emits; checkout and courier receive (courier only as a guess).
  fact({ kind: 'emits', from: 'basket', to: 'order-placed', via: 'tasks-main' }),
  fact({ kind: 'receives', from: 'checkout', to: 'order-placed', via: 'tasks-main' }),
  fact({ kind: 'receives', from: 'courier', to: 'order-placed', via: 'tasks-main', sure: 'guess' }),
  // payment-taken: checkout emits; basket receives. So checkout sits on both sides of basket.
  fact({ kind: 'emits', from: 'checkout', to: 'payment-taken', via: 'tasks-main' }),
  fact({ kind: 'receives', from: 'basket', to: 'payment-taken', via: 'tasks-main' }),
  // receipt-ready: basket sends it to itself.
  fact({ kind: 'emits', from: 'basket', to: 'receipt-ready', via: 'tasks-main' }),
  fact({ kind: 'receives', from: 'basket', to: 'receipt-ready', via: 'tasks-main' }),
  // refund-asked: depot emits, nobody receives.
  fact({ kind: 'emits', from: 'depot', to: 'refund-asked', via: 'tasks-main' }),
  // stock-low: basket receives it on tasks-side, where nobody emits it; emailer emits it on
  // tasks-main.
  fact({ kind: 'receives', from: 'basket', to: 'stock-low', via: 'tasks-side' }),
  fact({ kind: 'emits', from: 'emailer', to: 'stock-low', via: 'tasks-main' }),
  // Direct links. basket and depot call each other.
  {
    from: 'courier',
    to: 'basket',
    kind: 'calls',
    role: 'calls it',
    carries: ['/x', '/y'],
    facets: { sure: 'guess' }
  },
  { from: 'basket', to: 'depot', kind: 'calls', role: 'calls it', facets: { sure: 'yes' } },
  { from: 'depot', to: 'basket', kind: 'calls', role: 'calls it', facets: { sure: 'yes' } },
  // A dependency that carries two jobs, medium-sure.
  {
    from: 'checkout',
    to: 'courier',
    kind: 'needs',
    role: 'needs it',
    carries: ['order-placed', 'payment-taken'],
    facets: { sure: 'maybe' }
  },
  // A link with no facet value: no filter may ever hide it.
  { from: 'emailer', to: 'till-db', kind: 'stores', role: 'writes to it' },
  { from: 'emailer', to: 'tasks-main', kind: 'unused', role: 'binds it, uses nothing' }
];

export const exampleModel: DashboardModel = {
  entities: [
    ...['basket', 'checkout', 'courier', 'depot', 'emailer'].map((id) =>
      entity({ id, kind: 'worker' })
    ),
    entity({ id: 'order-placed', kind: 'job', subtype: 'task' }),
    entity({ id: 'payment-taken', kind: 'job', subtype: 'task' }),
    entity({ id: 'receipt-ready', kind: 'job', subtype: 'notice' }),
    entity({ id: 'refund-asked', kind: 'job', subtype: 'task' }),
    entity({ id: 'stock-low', kind: 'job', subtype: 'task' }),
    entity({ id: 'tasks-main', kind: 'queue' }),
    entity({ id: 'tasks-side', kind: 'queue' }),
    entity({ id: 'till-db', kind: 'store' })
  ],
  edges: EDGES,
  domains: []
};

// A function, like a real site's adapter, so the page and its client script each
// ask for the model the same way they would for an estate read from a registry.
export function buildExampleModel(): DashboardModel {
  return exampleModel;
}
