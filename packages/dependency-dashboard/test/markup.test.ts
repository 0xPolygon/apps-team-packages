// The blast-radius leaderboard's subtitle. A site relies on the default naming
// exactly the edge kinds it counts, and on its own words replacing that list
// when it sets them.

import { describe, expect, it } from 'vitest';

import { blastChainText } from '../src/markup.ts';
import { plainConfig } from './fixtures/config.ts';

const counting = {
  ...plainConfig,
  edgeKinds: plainConfig.edgeKinds.map((k) =>
    k.key === 'calls' || k.key === 'needs'
      ? { ...k, label: k.key === 'calls' ? 'Calls' : 'Needs', blastRadius: true }
      : k
  )
};

describe('the leaderboard subtitle', () => {
  // Catches a change to the wording a site gets without setting anything.
  it('names the counting edge kinds, in lower case, when the site sets no words', () => {
    expect(blastChainText({ config: counting })).equal('calls or needs dependencies');
    expect(blastChainText({ config: plainConfig })).equal('dependencies');
  });

  // Catches the site's words being ignored, or the kinds list added to them.
  it("uses the site's own words in place of the list when it sets them", () => {
    const config = {
      ...counting,
      launchpad: { ...counting.launchpad, blastChainLabel: 'runtime dependencies' }
    };
    expect(blastChainText({ config })).equal('runtime dependencies');
  });

  // Catches an empty setting leaving a gap in the sentence.
  it('treats empty or blank words as unset', () => {
    for (const blastChainLabel of ['', '   ']) {
      const config = { ...counting, launchpad: { ...counting.launchpad, blastChainLabel } };
      expect(blastChainText({ config }), JSON.stringify(blastChainLabel)).equal(
        'calls or needs dependencies'
      );
    }
  });
});
