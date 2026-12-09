// What the flow view shows for a model: the lanes around an actor, a message or
// a channel in focus, and the matrix of a channel. Plain data, no DOM, so a
// site's flow view can be checked without a browser; the SVG drawing itself
// (flow.ts) is not covered here.

import { beforeEach, describe, expect, it } from 'vitest';

import type { Edge } from '../src/model.ts';
import type { FlowGroup } from '../src/scripts/flow-data.ts';

import { setDashboard } from '../src/config.ts';
import {
  actorFlow,
  buildFlowIndex,
  buildMatrix,
  channelActorCount,
  flowTargetOf,
  messageLanes
} from '../src/scripts/flow-data.ts';
import { legendHTML } from '../src/scripts/flow.ts';
import { exampleConfig as config, FLOW } from './fixtures/config.ts';
import { exampleModel as model } from './fixtures/model.ts';

const everyone = (): boolean => true;

function indexFor(admits: (edge: Edge) => boolean = everyone) {
  return buildFlowIndex({ model, flow: FLOW, admits });
}

function rows(groups: FlowGroup[]) {
  return groups.flatMap((g) => g.rows);
}

function labels(groups: FlowGroup[]): string[] {
  return rows(groups)
    .map((r) => r.label)
    .sort();
}

// The flag wording comes from the config's labels, so build it the same way.
function seenElsewhere({ missing, channel }: { missing: string; channel: string }): string {
  return `${missing} on this ${FLOW.labels.channel} (seen on ${channel})`;
}

beforeEach(() => {
  setDashboard({ config, model });
});

describe('an actor in focus', () => {
  const basket = () => actorFlow({ focusId: 'basket', index: indexFor(), config, model });

  // Catches an emitted message drawn on the inbound side, or a direct call left out.
  it('puts what arrives on one side and what leaves on the other', () => {
    const flow = basket();
    expect(labels(flow.inbound.groups)).deep.equal([
      '/x',
      '/y',
      'payment-taken',
      'stock-low',
      'unnamed'
    ]);
    expect(labels(flow.outbound.groups)).deep.equal(['order-placed', 'unnamed']);
    expect([...flow.inbound.actors].sort()).deep.equal(['checkout', 'courier', 'depot']);
    expect([...flow.outbound.actors].sort()).deep.equal(['checkout', 'courier', 'depot']);
    expect([...flow.twins].sort()).deep.equal(['checkout', 'courier', 'depot']);
  });

  // Catches an actor's own traffic drawn as a row linking it to itself.
  it('folds what the actor sends to itself into the inside list', () => {
    const flow = basket();
    expect(flow.inside).deep.equal([{ message: 'receipt-ready', channel: 'tasks-main' }]);
    expect(labels([...flow.inbound.groups, ...flow.outbound.groups])).not.include('receipt-ready');
  });

  // Catches a message with no sender or no receiver silently dropped instead of flagged.
  it('flags what arrives from no one and what reaches no one', () => {
    const stockLow = rows(basket().inbound.groups).find((r) => r.label === 'stock-low');
    expect(stockLow?.flag).equal(
      seenElsewhere({ missing: FLOW.labels.noSender, channel: 'tasks-main' })
    );
    const depot = actorFlow({ focusId: 'depot', index: indexFor(), config, model });
    const refund = rows(depot.outbound.groups).find((r) => r.label === 'refund-asked');
    expect(refund?.flag).equal(FLOW.labels.noReceiver);
  });

  // Catches group headings not taken from the config's own words for subtype and channel.
  it("groups rows under the config's words for the direct kind, the subtype and the channel", () => {
    const direct = FLOW.direct?.[0];
    const task = FLOW.messageStyles?.['task'];
    if (!direct || !task) throw new Error('fixture flow lacks a direct kind or a task style');
    expect(basket().inbound.groups.map((g) => g.heading)).deep.equal([
      direct.received,
      `${task.received} · ${FLOW.labels.channel} tasks-main`,
      `${task.received} · ${FLOW.labels.channel} tasks-side`
    ]);
  });

  // Catches a link filter making the far side look missing from the data.
  it('drops a filtered link without flagging its row as having no one', () => {
    const noGuess = indexFor((edge) => edge.facets?.['sure'] !== 'guess');
    const flow = actorFlow({ focusId: 'basket', index: noGuess, config, model });
    expect(flow.outbound.actors).not.include('courier');
    expect(rows(flow.outbound.groups).find((r) => r.label === 'order-placed')?.flag).equal(
      undefined
    );
    expect(labels(flow.inbound.groups)).not.include('/x');
  });
});

describe('a message or a channel in focus', () => {
  // Catches emitters and receivers swapped between the two lanes.
  it('puts the emitters of a message on the left and its receivers on the right', () => {
    const lanes = messageLanes({
      index: indexFor(),
      config,
      model,
      include: (f) => f.message === 'order-placed'
    });
    expect(lanes.left.actors).deep.equal(['basket']);
    expect([...lanes.right.actors].sort()).deep.equal(['checkout', 'courier']);
    expect(lanes.groups.map((g) => g.heading)).deep.equal([`${FLOW.labels.channel} tasks-main`]);
  });

  // Catches a message seen on two channels merged into one row, hiding the mismatch.
  it('gives a message on two channels a row per channel, each flagged on its empty side', () => {
    const lanes = messageLanes({
      index: indexFor(),
      config,
      model,
      include: (f) => f.message === 'stock-low'
    });
    expect(lanes.groups.map((g) => [g.heading, g.rows[0]?.flag])).deep.equal([
      [
        `${FLOW.labels.channel} tasks-main`,
        seenElsewhere({ missing: FLOW.labels.noReceiver, channel: 'tasks-side' })
      ],
      [
        `${FLOW.labels.channel} tasks-side`,
        seenElsewhere({ missing: FLOW.labels.noSender, channel: 'tasks-main' })
      ]
    ]);
  });

  // Catches a channel focus leaking traffic from another channel.
  it('shows only the traffic on a channel in focus', () => {
    const lanes = messageLanes({
      index: indexFor(),
      config,
      model,
      include: (f) => f.channel === 'tasks-side'
    });
    expect(labels(lanes.groups)).deep.equal(['stock-low']);
    expect(lanes.left.actors).deep.equal([]);
    expect(lanes.right.actors).deep.equal(['basket']);
  });

  // Catches an entity opening the wrong flow view, or a flow view for a kind it has no role for.
  it('opens an actor, a message and a channel, and nothing else', () => {
    const byId = new Map(model.entities.map((e) => [e.id, e]));
    expect(flowTargetOf({ entity: byId.get('checkout'), flow: FLOW })).deep.equal({
      type: 'actor',
      id: 'checkout'
    });
    expect(flowTargetOf({ entity: byId.get('payment-taken'), flow: FLOW })).deep.equal({
      type: 'message',
      id: 'payment-taken'
    });
    expect(flowTargetOf({ entity: byId.get('tasks-side'), flow: FLOW })).deep.equal({
      type: 'channel',
      id: 'tasks-side'
    });
    expect(flowTargetOf({ entity: byId.get('till-db'), flow: FLOW })).equal(null);
    expect(flowTargetOf({ entity: byId.get('checkout'), flow: undefined })).equal(null);
  });
});

describe('the matrix', () => {
  const matrix = (overrides: Partial<Parameters<typeof buildMatrix>[0]> = {}) =>
    buildMatrix({
      index: indexFor(),
      config,
      model,
      focusChannel: null,
      toggled: new Set(),
      actorAdmitted: everyone,
      ...overrides
    });

  // Catches a small channel opened (or a hub collapsed) against the config's threshold.
  it('opens a channel at the threshold and collapses a smaller one', () => {
    expect(channelActorCount({ index: indexFor(), channel: 'tasks-side' })).below(
      FLOW.matrixThreshold ?? 0
    );
    expect(matrix().groups.map((g) => [g.channel, g.open])).deep.equal([
      ['tasks-main', true],
      ['tasks-side', false]
    ]);
    expect(matrix({ toggled: new Set(['tasks-side']) }).groups.map((g) => g.open)).deep.equal([
      true,
      true
    ]);
    expect(
      matrix({ focusChannel: 'tasks-side' }).groups.map((g) => [g.channel, g.open])
    ).deep.equal([['tasks-side', true]]);
  });

  // Catches a cell marking the wrong role, or an actor's own traffic shown as one role only.
  it('marks a cell for emitting, for receiving and for both', () => {
    const main = matrix().groups.find((g) => g.channel === 'tasks-main');
    const cell = ({ message, actor }: { message: string; actor: string }) =>
      main?.rows.find((r) => r.message === message)?.cells.get(actor);
    expect(cell({ message: 'payment-taken', actor: 'checkout' })).keys(['emit']);
    expect(cell({ message: 'payment-taken', actor: 'basket' })).keys(['receive']);
    expect(cell({ message: 'receipt-ready', actor: 'basket' })).keys(['emit', 'receive']);
    expect(cell({ message: 'payment-taken', actor: 'emailer' })).equal(undefined);
  });

  // Catches per-row counts that miscount, and a one-sided row left unflagged.
  it('counts emitters and receivers per row and flags a row with none on one side', () => {
    const main = matrix().groups.find((g) => g.channel === 'tasks-main');
    const summary = (main?.rows ?? []).map((r) => [r.message, r.emitters, r.receivers, r.flag]);
    expect(summary).deep.include(['order-placed', 1, 2, undefined]);
    expect(summary).deep.include(['refund-asked', 1, 0, FLOW.labels.noReceiver]);
  });

  // Catches a binding nothing uses going unmarked on its actor's column.
  it("marks the column of an actor with an unused binding in the config's words", () => {
    expect(
      matrix()
        .columns.filter((c) => c.unused !== undefined)
        .map((c) => [c.actor, c.unused])
    ).deep.equal([['emailer', FLOW.unusedBindings?.label]]);
  });

  // Catches a legend sample cell that shows another letter than the cells it explains.
  it("writes the config's letters in every legend cell", () => {
    setDashboard({
      config: {
        ...config,
        flow: { ...FLOW, labels: { ...FLOW.labels, cellLetters: { emit: 'X', receive: 'Z' } } }
      },
      model
    });
    const html = legendHTML({ matrix: true, direct: false });
    const letters = (role: string): string[] =>
      [...html.matchAll(new RegExp(`fm-cell--${role}[^"]*">([^<])`, 'g'))].map((m) => m[1] ?? '');
    expect(letters('receive').length).above(1);
    expect(new Set(letters('receive'))).deep.equal(new Set(['Z']));
    expect(new Set(letters('emit'))).deep.equal(new Set(['X']));
  });

  // Catches the scope's actor filter not narrowing the columns.
  it('narrows the columns to the actors the scope admits', () => {
    const only = matrix({ focusChannel: 'tasks-main', actorAdmitted: (id) => id === 'depot' });
    expect(only.columns.map((c) => c.actor)).deep.equal(['depot']);
  });
});
