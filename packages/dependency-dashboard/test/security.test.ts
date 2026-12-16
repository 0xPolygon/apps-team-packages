// Model and config strings reach innerHTML through the renderers' string
// builders, so a name carrying markup must come out as text, and a config key
// naming Object.prototype's slots must be refused before any scope write could
// reach the prototype every object shares.

import { afterEach, describe, expect, it } from 'vitest';

import type { DashboardConfig, TableRow } from '../src/config.ts';
import type { Scope } from '../src/scripts/state.ts';

import { setDashboard } from '../src/config.ts';
import { cssAttrValue } from '../src/scripts/dom.ts';
import { parseRoute } from '../src/scripts/route.ts';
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

describe('setDashboard', () => {
  afterEach(() => {
    Reflect.deleteProperty(Object.prototype, 'polluted');
  });

  it('refuses a facet keyed "__proto__" before anything is written', () => {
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
    expect(() => setDashboard({ config, model: buildExampleModel() })).throw(
      'facets: "__proto__" is reserved'
    );
    expect(Reflect.get({}, 'polluted')).equal(undefined);
  });
  // Catches the run-time facet-id guard going: a site that edits its config after
  // setDashboard validated it (the config is held by reference) must still not
  // reach Object.prototype through a pasted link or a lens.
  it('keeps a facet renamed "__proto__" after validation off Object.prototype', () => {
    const facet: NonNullable<DashboardConfig['facets']>[number] = {
      id: 'later',
      label: 'Later',
      values: [{ key: 'polluted', label: 'polluted', color: '#000000' }],
      rail: {
        title: 'Later',
        attr: 'later',
        urlParam: 'p',
        rowLabel: 'label',
        swatchClass: 'swatch',
        countNoun: 'entities',
        countSubject: 'label'
      }
    };
    const config: DashboardConfig = { ...exampleConfig, facets: [facet] };
    setDashboard({ config, model: buildExampleModel() });
    facet.id = '__proto__';
    parseRoute('#/g?p=polluted');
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
