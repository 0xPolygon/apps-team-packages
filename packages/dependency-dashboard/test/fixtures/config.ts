// The example estate's DashboardConfig, in three steps so a test can take the
// dashboard with exactly the features it is about: plainConfig (no optional
// feature), noFlowConfig (everything but the flow renderer) and exampleConfig
// (everything). The parts are exported
// so a test can break one rule at a time.

import type { DashboardConfig } from '../../src/config.ts';

const VISUAL = {
  lineStyle: 'solid',
  width: 1.5,
  opacity: 0.6,
  legendWidth: 2,
  legendOpacity: 1
} as const;

function kind(key: string): DashboardConfig['kinds'][number] {
  return {
    key,
    label: key,
    section: 'all',
    rail: [{ shape: 'ellipse', color: '#888888' }],
    glyph: { shape: 'ellipse' },
    defaultVisible: true,
    typeLabel: key,
    color: '#888888',
    border: 'none',
    ...(key === 'job'
      ? { subtypes: { task: { color: '#00aaaa' }, notice: { color: '#aa00aa' } } }
      : {}),
    canvas: { type: key, shape: 'ellipse' }
  };
}

type EdgeKind = DashboardConfig['edgeKinds'][number];

function edgeKind(key: string): EdgeKind {
  return { key, label: key, defaultOn: true, blastRadius: false, countNoun: key, visual: VISUAL };
}

const EDGE_KIND_KEYS = ['calls', 'needs', 'emits', 'receives', 'stores', 'unused'];

// The estate with none of the optional features: the shape every dashboard had
// before them, so each test can add exactly the feature it is about.
export const plainConfig: DashboardConfig = {
  branding: {
    documentTitle: 'Workers',
    faviconHref: '',
    logoPath: '',
    logoFill: '#fff',
    title: 'WORKERS',
    subtitle: 'flow',
    searchPlaceholder: 'Search'
  },
  launchpad: { subtitle: 'Workers, jobs and queues', cards: [] },
  kinds: ['worker', 'job', 'queue', 'store'].map(kind),
  sections: [{ key: 'all', title: 'All', browse: [['worker'], ['job'], ['queue'], ['store']] }],
  edgeKinds: EDGE_KIND_KEYS.map((key) => ({ ...edgeKind(key), default: key === 'calls' })),
  lenses: {
    all: { label: 'All', description: 'Everything', types: ['worker', 'job', 'queue', 'store'] }
  },
  lensOrder: ['all'],
  iconPaths: {},
  canvas: { nodeStyles: [] },
  table: { scope: [], blast: [] }
};

export const SURE_RAIL = { title: 'Certainty', attr: 'sure', urlParam: 'k' };
export const SURE_FACET: NonNullable<DashboardConfig['edgeFacets']>[number] = {
  id: 'sure',
  label: 'Certainty',
  reviewNoun: 'unchecked',
  values: [
    { key: 'yes', label: 'yes', line: { pattern: 'solid' } },
    { key: 'maybe', label: 'maybe', line: { pattern: 'light' } },
    {
      key: 'guess',
      label: 'guess · unchecked',
      line: { pattern: 'dashed', mark: { text: '?', color: '#ffbb00' } },
      needsReview: true
    }
  ],
  rail: SURE_RAIL
};

export const MERGE = {
  kinds: ['calls', 'needs'],
  label: '↻ mutual',
  color: '#ff6688',
  railTitle: 'Loops'
};

export const FLOW: NonNullable<DashboardConfig['flow']> = {
  actors: ['worker'],
  messages: ['job'],
  channels: ['queue'],
  emits: ['emits'],
  receives: ['receives'],
  direct: [
    { kind: 'calls', color: '#3366ff', received: 'Calls in', made: 'Calls out', unnamed: 'unnamed' }
  ],
  unusedBindings: { kinds: ['unused'], label: 'bound, unused' },
  matrixThreshold: 2,
  messageStyles: {
    task: {
      color: '#00aaaa',
      glyph: 'diamond',
      emitted: 'Tasks sent',
      received: 'Tasks taken',
      emitVerb: 'sends',
      receiveVerb: 'takes'
    }
  },
  labels: {
    channel: 'queue',
    actor: 'worker',
    message: 'job',
    noSender: 'no sender',
    noReceiver: 'no taker',
    inside: { one: 'loops back', many: 'loop back' }
  }
};

// Everything on except the flow renderer.
export const noFlowConfig: DashboardConfig = {
  ...plainConfig,
  edgeKinds: plainConfig.edgeKinds.map((k) =>
    k.key === 'calls'
      ? { ...k, color: '#3366ff' }
      : k.key === 'needs'
        ? { ...k, color: '#00aaaa', badge: '◆' }
        : k
  ),
  edgeFacets: [SURE_FACET],
  canvas: { ...plainConfig.canvas, mergeMutual: MERGE }
};

export const FLOW_CARD = {
  id: 'flow',
  title: 'Flow',
  subtitle: 'Jobs',
  action: 'lens',
  lens: 'all',
  renderer: 'flow'
} as const;

export const exampleConfig: DashboardConfig = {
  ...noFlowConfig,
  launchpad: { ...plainConfig.launchpad, cards: [FLOW_CARD] },
  flow: FLOW
};
