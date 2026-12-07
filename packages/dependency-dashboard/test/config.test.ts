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
});
