// Model and config strings reach innerHTML through the renderers' string
// builders, so a name carrying markup must come out as text, and a config key
// naming Object.prototype's slots must not let a scope write reach the
// prototype every object shares.

import { afterEach, describe, expect, it } from 'vitest';

import type { DashboardConfig, TableRow } from '../src/config.ts';
import type { Scope } from '../src/scripts/state.ts';

import { setDashboard } from '../src/config.ts';
import { cssAttrValue } from '../src/scripts/dom.ts';
import { applyLens } from '../src/scripts/state.ts';
import { nameColumn, summaryColumn } from '../src/scripts/table.ts';
import { exampleConfig } from './fixtures/config.ts';
import { buildExampleModel, entity } from './fixtures/model.ts';

const MARKUP = '<img src=x onerror=alert(1)>';
const ESCAPED = '&lt;img src=x onerror=alert(1)&gt;';

describe('table cells', () => {
  it('render an entity named with markup as text, not as an element', () => {
    const row: TableRow = {
      entity: { ...entity({ id: MARKUP, kind: 'worker' }), summary: MARKUP },
      name: MARKUP,
      glyph: '',
      category: '',
      summary: MARKUP,
      dependents: 0,
      dependencies: 0,
      blast: 0
    };
    const html = nameColumn().cell(row) + summaryColumn().cell(row);
    expect(html).not.include('<img');
    expect(html).include(`<span class="tbl-name-text">${ESCAPED}</span>`);
  });
});

describe('cssAttrValue', () => {
  it('keeps a quote or backslash in a key inside the selector string', () => {
    expect(cssAttrValue('a"] , *[x="b\\')).equal('"a\\"] , *[x=\\"b\\\\"');
  });
});

describe('applyLens', () => {
  afterEach(() => {
    Reflect.deleteProperty(Object.prototype, 'polluted');
  });

  it('does not write a facet keyed "__proto__" onto Object.prototype', () => {
    const config: DashboardConfig = {
      ...exampleConfig,
      facets: [
        {
          id: '__proto__',
          label: 'Proto',
          values: [{ key: 'polluted', label: 'polluted', color: '#000000' }],
          rail: {
            title: 'Proto',
            attr: 'proto',
            urlParam: 'p',
            rowLabel: 'label',
            swatchClass: 'swatch',
            countNoun: 'entities',
            countSubject: 'label'
          }
        }
      ]
    };
    setDashboard({ config, model: buildExampleModel() });
    const scope: Scope = {
      types: {},
      edges: {},
      domains: {},
      facets: {},
      flags: {},
      edgeFacets: {}
    };
    const [lens] = config.lensOrder;
    if (lens === undefined) throw new Error('fixture config has no lens');
    applyLens({ scope, lens });
    expect(Reflect.get({}, 'polluted')).equal(undefined);
  });
});
