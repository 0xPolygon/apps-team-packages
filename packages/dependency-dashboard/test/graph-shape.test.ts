// A node's canvas shape comes from the config as a plain string; only a shape
// cytoscape can draw may reach the stylesheet.

import { describe, expect, it } from 'vitest';

import { canvasNodeShape } from '../src/scripts/graph.ts';

describe('canvasNodeShape', () => {
  // Catches an unknown shape string reaching cytoscape unchecked.
  it('falls back to the ellipse for a shape cytoscape does not draw', () => {
    expect(canvasNodeShape('not-a-shape')).equal('ellipse');
    expect(canvasNodeShape(undefined)).equal('ellipse');
  });

  it('keeps a shape cytoscape draws', () => {
    expect(canvasNodeShape('round-hexagon')).equal('round-hexagon');
  });
});
