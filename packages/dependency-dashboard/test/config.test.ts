// The config validator is the seam between the core and an estate: a config
// that names something the estate does not define must fail the site's build
// instead of rendering a half-working page.

import { describe, expect, it } from 'vitest';

import type { DashboardConfig } from '../src/config.ts';

import { validateDashboard } from '../src/config.ts';
import { exampleConfig } from './fixtures/config.ts';
import { buildExampleModel } from './fixtures/model.ts';

describe('validateDashboard', () => {
  it('accepts a config and model that agree', () => {
    expect(() =>
      validateDashboard({ config: exampleConfig, model: buildExampleModel() })
    ).not.throw();
  });

  it('rejects a lens that names an unknown kind', () => {
    const [key] = exampleConfig.lensOrder;
    const lens = key ? exampleConfig.lenses[key] : undefined;
    if (!key || !lens) throw new Error('fixture config has no lens to break');
    const broken: DashboardConfig = {
      ...exampleConfig,
      lenses: {
        ...exampleConfig.lenses,
        [key]: { ...lens, types: [...lens.types, 'no-such-kind'] }
      }
    };
    expect(() => validateDashboard({ config: broken, model: buildExampleModel() })).throw(
      `lenses.${key}: unknown kind "no-such-kind"`
    );
  });

  // Catches a value named like an Object.prototype member passing the build and
  // then being skipped or misread at run time.
  it('rejects an edge facet value named "prototype"', () => {
    const [facet, ...rest] = exampleConfig.edgeFacets ?? [];
    if (!facet) throw new Error('fixture config has no edge facet to break');
    const broken: DashboardConfig = {
      ...exampleConfig,
      edgeFacets: [
        { ...facet, values: [...facet.values, { key: 'prototype', label: 'p' }] },
        ...rest
      ]
    };
    expect(() => validateDashboard({ config: broken, model: buildExampleModel() })).throw(
      `edgeFacets.${facet.id}.values: "prototype" is reserved`
    );
  });

  // Catches an entity whose id a focus reading or a canvas element would shadow.
  it('rejects every reserved entity id form the README lists', () => {
    const model = buildExampleModel();
    const [first] = model.entities;
    if (!first) throw new Error('fixture model has no entity');
    const withId = (id: string) => ({ ...model, entities: [...model.entities, { ...first, id }] });
    for (const prefix of ['group:', 'mutual:', 'secondary:']) {
      expect(() => validateDashboard({ config: exampleConfig, model: withId(`${prefix}x`) })).throw(
        `entities: "${prefix}x" starts with the reserved prefix "${prefix}"`
      );
    }
    expect(() => validateDashboard({ config: exampleConfig, model: withId('e3') })).throw(
      'entities: "e3" has the reserved form'
    );
    expect(() => validateDashboard({ config: exampleConfig, model: withId('e3x') })).not.throw();
  });
});
