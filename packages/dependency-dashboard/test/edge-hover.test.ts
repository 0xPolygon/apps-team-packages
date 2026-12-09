// The canvas hover sentence names an edge's kind only when it is not the
// config's default kind: every unmarked edge has the default, so naming it adds
// nothing, and whichever key a config makes the default must be the one left out.

import { beforeAll, describe, expect, it } from 'vitest';

import { setDashboard } from '../src/config.ts';
import { edgeHoverText } from '../src/scripts/data.ts';
import { exampleConfig } from './fixtures/config.ts';
import { buildExampleModel } from './fixtures/model.ts';

describe('edgeHoverText', () => {
  beforeAll(() => {
    setDashboard({ config: exampleConfig, model: buildExampleModel() });
  });

  it("leaves out the config's default edge kind", () => {
    expect(edgeHoverText({ role: 'reads jobs', kind: 'calls', via: '' })).equal('reads jobs');
  });

  it('names any other kind, then what the edge routes through', () => {
    expect(edgeHoverText({ role: 'reads jobs', kind: 'needs', via: 'queue-a' })).equal(
      'reads jobs · needs · via queue-a'
    );
  });
});
