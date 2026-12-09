// The scope rail — the ONLY scope surface. Each row is simultaneously:
//   - the legend entry for its class (glyph + colour = how it draws on canvas)
//   - the toggle that shows/hides that class
//   - a live count of what the current domain selection admits
// Section headers expand to browsable entity lists; clicking an entity
// FOCUSes it. Lens macro buttons at the top are labelled shortcuts into rail
// state — clicking one visibly checks/unchecks rows, nothing more.
//
// Every section beyond the type rows (facets, flags, domains) renders only when
// the config defines it, so a config without facets or flags gets a rail
// without those sections.

import type {
  EdgeFacetConfig,
  EdgeFacetRailConfig,
  FacetConfig,
  FacetRailConfig,
  SectionConfig
} from '../config.ts';
import type { Scope, ScopeLoops } from './state.ts';

import {
  dashboardConfig,
  dashboardModel,
  domainColorOf,
  domainKeys,
  domainLabelOf,
  railEdgeFacets,
  scopeFacets,
  toggleEdgeKinds
} from '../config.ts';
import { GROUP_FOCUS_PREFIX, loopFocusId, loopMembersOf, modelIndex } from '../model.ts';
import {
  domainColor,
  edgeLegendGlyph,
  entityFill,
  glyphHTML,
  groupLabel,
  kindOfEntity
} from './data.ts';
import { cssAttrValue, escapeHtml } from './dom.ts';
import {
  activeLens,
  domainCounts,
  edgeFacetCounts,
  edgeKindCounts,
  eligibleEntityIds,
  facetCounts,
  flagCounts,
  loopsInScope,
  rowCounts
} from './state.ts';

export interface RailState {
  scope: Scope;
  hideIsolated: boolean;
  railCollapsed: boolean;
  openSections: string[];
}

export interface RailActions {
  onLens: (lens: string) => void;
  onToggleType: (params: { row: string; checked: boolean }) => void;
  onToggleEdge: (params: { kind: string; checked: boolean }) => void;
  onToggleDomain: (params: { domain: string; checked: boolean }) => void;
  onToggleFacet: (params: { facet: string; value: string; checked: boolean }) => void;
  onToggleFlag: (params: { flag: string; checked: boolean }) => void;
  // Optional because only a config with a rail edge facet ever calls it.
  onToggleEdgeFacet?: (params: { facet: string; value: string; checked: boolean }) => void;
  // The browse lists' "show all" escape when a domain restriction filters them.
  onEnableAllDomains: () => void;
  onFocusEntity: (params: { id: string; label: string }) => void;
  // Optional because only a config that merges mutual pairs lists loops.
  onFocusLoop?: (params: { members: string[] }) => void;
  onToggleSection: (section: string) => void;
  onToggleCollapse: () => void;
}

// ── Row definitions (glyph = the same visual encoding the canvas uses) ──────
interface TypeRowDef {
  key: string;
  section: string;
  label: string;
  glyph: string;
}

function typeRowDefs(): TypeRowDef[] {
  return dashboardConfig().kinds.map((k) => ({
    key: k.key,
    section: k.section,
    label: k.label,
    glyph: k.rail.map((spec) => glyphHTML(spec)).join('')
  }));
}

// ── Browsable entity lists per section ───────────────────────────────────────
function entityButton({ id, label, glyph }: { id: string; label: string; glyph: string }): string {
  const safeId = escapeHtml(id);
  const safeLabel = escapeHtml(label);
  return `<li><button type="button" class="rail-entity" data-entity-id="${safeId}" data-entity-label="${safeLabel}">${glyph}<span class="rail-entity-name">${safeLabel}</span></button></li>`;
}

// Browse lists honour the active domain selection (via the same eligibility
// the counts use) so browsing a section under a domain restriction lists
// that domain's entities, not the whole model. The note row is the escape hatch.
function browseListHTML({
  section,
  eligible,
  domainFiltered
}: {
  section: SectionConfig;
  eligible: ReadonlySet<string>;
  domainFiltered: boolean;
}): string {
  const items: string[] = [];
  const entities = dashboardModel().entities;
  if (section.groups) {
    // Groups first — clicking one focuses the whole group. A group is listed
    // when any eligible member carries it.
    const groups = new Map<string, string>();
    for (const entity of entities) {
      if (!eligible.has(entity.id)) continue;
      if (entity.group && !groups.has(entity.group)) {
        groups.set(entity.group, domainColor(entity.domains));
      }
    }
    for (const [groupId, color] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
      items.push(
        entityButton({
          id: `${GROUP_FOCUS_PREFIX}${groupId}`,
          label: groupLabel(groupId),
          glyph: `<span class="glyph glyph-group" style="border-color:${escapeHtml(color)}"></span>`
        })
      );
    }
  }
  for (const kinds of section.browse) {
    const listed = entities
      .filter((e) => kinds.includes(e.kind) && eligible.has(e.id))
      .sort((a, b) => a.label.localeCompare(b.label));
    for (const entity of listed) {
      const kind = kindOfEntity(entity);
      items.push(
        entityButton({
          id: entity.id,
          label: entity.label,
          glyph: glyphHTML({ ...(kind.browseGlyph ?? kind.glyph), color: entityFill(entity) })
        })
      );
    }
  }
  const note = domainFiltered
    ? `<div class="rail-browse-note">Filtered to selected domains
        <button type="button" class="rail-show-all" data-focus-key="show-all-${escapeHtml(section.key)}">show all</button>
      </div>`
    : '';
  return `${note}<ul class="rail-entity-list">${items.join('')}</ul>`;
}

// A facet's rail section — rendered exactly like the type rows (checkbox +
// swatch + live count) so the dimension composes with the rest of the rail.
// Counts shift with the active scope, so they use the live count style, not
// the Σ-total style the model-wide rows use.
function facetSectionHTML({
  facet,
  rail,
  scope,
  counts
}: {
  facet: FacetConfig;
  rail: FacetRailConfig;
  scope: Scope;
  counts: Record<string, number>;
}): string {
  const heading = rail.info
    ? `${escapeHtml(rail.title)}
        <span class="info-icon" tabindex="0" role="img" aria-label="${escapeHtml(rail.info.ariaLabel)}" title="${escapeHtml(rail.info.text)}">ⓘ</span>
      `
    : escapeHtml(rail.title);
  const rows = facet.values
    .map((v) => {
      const safeKey = escapeHtml(v.key);
      const safeLabel = escapeHtml(v.label);
      const rowText = rail.rowLabel === 'key' ? safeKey : safeLabel;
      const subject = rail.countSubject === 'key' ? safeKey : safeLabel;
      const titleAttr = rail.labelTitle ? ` title="${safeLabel}"` : '';
      const n = counts[v.key] ?? 0;
      return `
        <label class="rail-row">
          <input type="checkbox" data-${escapeHtml(rail.attr)}="${safeKey}" data-focus-key="${escapeHtml(rail.attr)}-${safeKey}" ${scope.facets[facet.id]?.[v.key] ? 'checked' : ''} aria-label="${safeLabel}" />
          <span class="rail-glyphs"><span class="glyph glyph-swatch ${escapeHtml(rail.swatchClass)}" style="background:${escapeHtml(v.color)}"></span></span>
          <span class="rail-row-label"${titleAttr}>${rowText}</span>
          <span class="rail-count" title="${n} ${subject} ${escapeHtml(rail.countNoun)} eligible under current scope">${n}</span>
        </label>`;
    })
    .join('');
  return `
    <section class="rail-section">
      <h3 class="rail-sec-fixed-title">${heading}</h3>
      ${rows}
    </section>`;
}

// Flags are independent has-marker/hasn't booleans (like the Edges toggles, NOT
// a value enum like a facet), rendered with the same checkbox + swatch +
// live-count row shape so the dimension composes with the rest of the rail.
// Unchecking hides the marked entities.
function flagsSectionHTML({
  scope,
  counts
}: {
  scope: Scope;
  counts: Record<string, number>;
}): string {
  const flags = dashboardConfig().flags;
  if (!flags) return '';
  const rows = flags.items
    .map((r) => {
      const n = counts[r.key] ?? 0;
      return `
        <label class="rail-row">
          <input type="checkbox" data-${escapeHtml(flags.attr)}="${escapeHtml(r.key)}" data-focus-key="${escapeHtml(flags.attr)}-${escapeHtml(r.key)}" ${scope.flags[r.key] ? 'checked' : ''} aria-label="${escapeHtml(r.label)}" />
          <span class="rail-glyphs"><span class="glyph glyph-swatch" style="background:${escapeHtml(r.color)}"></span></span>
          <span class="rail-row-label">${escapeHtml(r.label)}</span>
          <span class="rail-count" title="${n} ${escapeHtml(r.label.toLowerCase())} entities eligible under current scope">${n}</span>
        </label>`;
    })
    .join('');
  return `
    <section class="rail-section">
      <h3 class="rail-sec-fixed-title">${escapeHtml(flags.title)}</h3>
      ${rows}
    </section>`;
}

// A rail edge facet filters LINKS, so its counts are link totals (the Σ style the
// edge-kind rows use), and each row's chip is the same chip the inspect panel
// puts on a connection, so the rail is the legend for it.
function edgeFacetSectionHTML({
  facet,
  rail,
  scope
}: {
  facet: EdgeFacetConfig;
  rail: EdgeFacetRailConfig;
  scope: Scope;
}): string {
  const counts = edgeFacetCounts(facet.id);
  const heading = rail.info
    ? `${escapeHtml(rail.title)}
        <span class="info-icon" tabindex="0" role="img" aria-label="${escapeHtml(rail.info.ariaLabel)}" title="${escapeHtml(rail.info.text)}">ⓘ</span>
      `
    : escapeHtml(rail.title);
  const cls = facet.badgeClass ?? 'facet';
  const rows = facet.values
    .map((v) => {
      const key = escapeHtml(v.key);
      const n = counts[v.key] ?? 0;
      return `
        <label class="rail-row"${v.title ? ` title="${escapeHtml(v.title)}"` : ''}>
          <input type="checkbox" data-${escapeHtml(rail.attr)}="${key}" data-focus-key="${escapeHtml(rail.attr)}-${key}" ${scope.edgeFacets[facet.id]?.[v.key] ? 'checked' : ''} aria-label="${escapeHtml(v.label)}" />
          <span class="rail-row-label"><span class="conn-badge conn-badge-${escapeHtml(cls)} conn-badge-${escapeHtml(cls)}-${key}">${escapeHtml(v.label)}</span></span>
          <span class="rail-count rail-count-total" title="${n} links in the whole model carry this value">Σ ${n}</span>
        </label>`;
    })
    .join('');
  return `
    <section class="rail-section">
      <h3 class="rail-sec-fixed-title">${heading}</h3>
      ${rows}
    </section>`;
}

// Every mutual pair and longer ring, by name: the loops no layout is asked to
// break. A row is one button that focuses the whole loop, because a loop is a
// fact about its members together; what each side needs is in the panel that
// opens with it. One member per line, so a row reads the same whatever the
// lengths of the names.
function loopsSectionHTML({ title, loops }: { title: string; loops: ScopeLoops }): string {
  const { byId } = modelIndex(dashboardModel());
  const label = (id: string): string => byId.get(id)?.label ?? id;
  const row = ({ members, lines, hint }: { members: string[]; lines: string; hint: string }) => {
    const id = loopFocusId(members);
    return `
        <li class="rail-loop">
          <button type="button" class="rail-loop-btn" data-loop-id="${escapeHtml(id)}" data-focus-key="loop-${escapeHtml(id)}" title="${escapeHtml(hint)}">${lines}</button>
        </li>`;
  };
  const pairs = loops.pairs
    .map((p) =>
      row({
        members: [p.a, p.b],
        lines: `<span class="rail-loop-end">${escapeHtml(label(p.a))}</span><span class="rail-loop-end"><span class="rail-loop-mark" aria-label="and, each depending on the other,">↻</span> ${escapeHtml(label(p.b))}</span>`,
        hint: `Show ${label(p.a)} and ${label(p.b)}, and what each needs from the other`
      })
    )
    .join('');
  // A long ring names its first members and counts the rest: the row is a way
  // in, and the focus it opens lists every member.
  const RING_NAMES = 3;
  const ringItems = loops.rings
    .map((ring) =>
      row({
        members: ring,
        lines: `<span class="rail-loop-end"><span class="rail-loop-ring">↻ ring of ${ring.length}</span></span><span class="rail-loop-end">${escapeHtml(ring.slice(0, RING_NAMES).map(label).join(', '))}${ring.length > RING_NAMES ? `, + ${ring.length - RING_NAMES} more` : ''}</span>`,
        hint: `Show the ${ring.length} members of this ring and what each needs from the others`
      })
    )
    .join('');
  const none =
    loops.pairs.length + loops.rings.length === 0
      ? '<li class="rail-loop-none">none under the current filters</li>'
      : '';
  return `
    <section class="rail-section">
      <h3 class="rail-sec-fixed-title">${escapeHtml(title)} (${loops.pairs.length + loops.rings.length})</h3>
      <ul class="rail-loops">${pairs}${ringItems}${none}</ul>
    </section>`;
}

// ── Render ───────────────────────────────────────────────────────────────────
// Full re-render on every state change (the rail is small); keyboard focus is
// restored afterwards via data-focus-key so toggling with Space never drops
// the user's position.
export function renderRail({
  container,
  state,
  actions
}: {
  container: HTMLElement;
  state: RailState;
  actions: RailActions;
}): void {
  const config = dashboardConfig();
  const lens = activeLens(state.scope);
  const edgeCounts = edgeKindCounts();
  const domainTotals = domainCounts();
  const counts = rowCounts({ scope: state.scope, hideIsolated: state.hideIsolated });
  // Browse lists are navigation, not scope — they ignore hide-isolated so an
  // isolated entity stays findable, but they do respect the domain selection.
  const browseEligible = eligibleEntityIds({ scope: state.scope, hideIsolated: false });
  const domainFiltered = !domainKeys().every((d) => state.scope.domains[d]);

  if (state.railCollapsed) {
    container.classList.add('collapsed');
    container.innerHTML = `
      <button type="button" class="rail-expand" data-focus-key="rail-collapse" aria-label="Expand scope rail" title="Expand scope rail">
        <span aria-hidden="true">»</span>
      </button>`;
    container.querySelector('.rail-expand')?.addEventListener('click', actions.onToggleCollapse);
    return;
  }
  container.classList.remove('collapsed');

  const lensButtons = config.lensOrder
    .map((key) => {
      const def = config.lenses[key];
      if (!def) return '';
      const active = lens === key;
      return `<button type="button" class="lens-btn${active ? ' is-active' : ''}" data-lens="${escapeHtml(key)}" data-focus-key="lens-${escapeHtml(key)}" aria-pressed="${active}" title="${escapeHtml(def.description)}">${escapeHtml(def.label)}</button>`;
    })
    .join('');

  const sectionHTML = config.sections
    .map((section) => {
      const { key, title } = section;
      const open = state.openSections.includes(key);
      const rows = typeRowDefs()
        .filter((r) => r.section === key)
        .map(
          (r) => `
        <label class="rail-row">
          <input type="checkbox" data-row="${escapeHtml(r.key)}" data-focus-key="row-${escapeHtml(r.key)}" ${state.scope.types[r.key] ? 'checked' : ''} />
          <span class="rail-glyphs">${r.glyph}</span>
          <span class="rail-row-label">${escapeHtml(r.label)}</span>
          <span class="rail-count" title="${counts[r.key]} entities eligible under current domain selection">${counts[r.key]}</span>
        </label>`
        )
        .join('');
      return `
      <section class="rail-section">
        <button type="button" class="rail-sec-head" data-section="${escapeHtml(key)}" data-focus-key="sec-${escapeHtml(key)}" aria-expanded="${open}" aria-controls="rail-list-${escapeHtml(key)}">
          <span class="rail-sec-title">${escapeHtml(title)}</span>
          <span class="rail-sec-hint">${open ? 'collapse' : 'browse'}</span>
          <span class="rail-sec-chevron" aria-hidden="true">${open ? '▾' : '▸'}</span>
        </button>
        ${rows}
        <div class="rail-browse" id="rail-list-${escapeHtml(key)}" ${open ? '' : 'hidden'}>
          ${open ? browseListHTML({ section, eligible: browseEligible, domainFiltered }) : ''}
        </div>
      </section>`;
    })
    .join('');

  const facetHTML = scopeFacets().map((facet) =>
    facetSectionHTML({
      facet,
      rail: facet.rail,
      scope: state.scope,
      counts: facetCounts({ scope: state.scope, hideIsolated: state.hideIsolated, facet: facet.id })
    })
  );
  const flagsHTML = config.flags
    ? flagsSectionHTML({
        scope: state.scope,
        counts: flagCounts({ scope: state.scope, hideIsolated: state.hideIsolated })
      })
    : '';

  // Edge-kind and domain counts are model-wide constants — they never shift
  // with rail state, unlike the per-class counts above. The Σ prefix + distinct
  // styling + tooltip mark them as totals so the two count kinds can't be
  // mistaken for one another: a total read as a scoped count looks wrong.
  const totalCount = (n: number, what: string) =>
    `<span class="rail-count rail-count-total" title="${n} ${escapeHtml(what)} in the whole model — a constant total, unaffected by scope">Σ ${n}</span>`;

  const edgeRows = config.edgeKinds.map((k) =>
    k.always
      ? `      <div class="rail-row rail-row-fixed">
        <span class="rail-glyphs">${edgeLegendGlyph(k.key)}</span>
        <span class="rail-row-label">${escapeHtml(k.label)} <span class="rail-always">always on</span></span>
        ${totalCount(edgeCounts[k.key] ?? 0, k.countNoun)}
      </div>`
      : `      <label class="rail-row">
        <input type="checkbox" data-edge="${escapeHtml(k.key)}" data-focus-key="edge-${escapeHtml(k.key)}" ${state.scope.edges[k.key] ? 'checked' : ''} />
        <span class="rail-glyphs">${edgeLegendGlyph(k.key)}</span>
        <span class="rail-row-label">${escapeHtml(k.label)}</span>
        ${totalCount(edgeCounts[k.key] ?? 0, k.countNoun)}
      </label>`
  );
  const edgesHTML = `
    <section class="rail-section">
      <h3 class="rail-sec-fixed-title">Edges</h3>
${edgeRows.join('\n')}
    </section>`;

  const domainsHTML =
    domainKeys().length === 0
      ? ''
      : `
    <section class="rail-section">
      <h3 class="rail-sec-fixed-title">Domains</h3>
      ${domainKeys()
        .map((d) => {
          const safeDomain = escapeHtml(d);
          const safeLabel = escapeHtml(domainLabelOf(d));
          return `
        <label class="rail-row">
          <input type="checkbox" data-domain="${safeDomain}" data-focus-key="domain-${safeDomain}" ${state.scope.domains[d] ? 'checked' : ''} />
          <span class="rail-glyphs"><span class="glyph glyph-swatch" style="background:${escapeHtml(String(domainColorOf(d)))}"></span></span>
          <span class="rail-row-label">${safeLabel}</span>
          ${totalCount(domainTotals[d] ?? 0, `entities tagged ${domainLabelOf(d)}`)}
        </label>`;
        })
        .join('')}
    </section>`;

  const edgeFacetHTML = railEdgeFacets().map((facet) =>
    edgeFacetSectionHTML({ facet, rail: facet.rail, scope: state.scope })
  );
  const mutual = config.canvas.mergeMutual;
  const loopsHTML = mutual
    ? loopsSectionHTML({ title: mutual.railTitle, loops: loopsInScope(state.scope) })
    : '';

  const body = [
    sectionHTML,
    ...facetHTML,
    flagsHTML,
    edgesHTML,
    ...edgeFacetHTML,
    domainsHTML,
    loopsHTML
  ]
    .filter((s) => s !== '')
    .map((s) => `\n    ${s}`)
    .join('');
  container.innerHTML = `
    <div class="rail-head">
      <span class="rail-title">Scope</span>
      <button type="button" class="rail-collapse" data-focus-key="rail-collapse" aria-label="Collapse scope rail" title="Collapse scope rail"><span aria-hidden="true">«</span></button>
    </div>
    <div class="rail-lenses" role="group" aria-label="Lens presets">${lensButtons}</div>${body}`;

  // ── Wire up ────────────────────────────────────────────────────────────
  container.querySelectorAll<HTMLButtonElement>('.lens-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const lensKey = config.lensOrder.find((k) => k === btn.dataset.lens);
      if (lensKey) actions.onLens(lensKey);
    });
  });
  container.querySelectorAll<HTMLInputElement>('input[data-row]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const row = typeRowDefs().find((r) => r.key === cb.dataset.row);
      if (row) actions.onToggleType({ row: row.key, checked: cb.checked });
    });
  });
  container.querySelectorAll<HTMLInputElement>('input[data-edge]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const kind = toggleEdgeKinds().find((k) => k.key === cb.dataset.edge);
      if (kind) actions.onToggleEdge({ kind: kind.key, checked: cb.checked });
    });
  });
  container.querySelectorAll<HTMLInputElement>('input[data-domain]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const domain = domainKeys().find((d) => d === cb.dataset.domain);
      if (domain) actions.onToggleDomain({ domain, checked: cb.checked });
    });
  });
  for (const facet of scopeFacets()) {
    container.querySelectorAll<HTMLInputElement>(`input[data-${facet.rail.attr}]`).forEach((cb) => {
      cb.addEventListener('change', () => {
        const value = facet.values.find(
          (v) => v.key === cb.getAttribute(`data-${facet.rail.attr}`)
        );
        if (value)
          actions.onToggleFacet({ facet: facet.id, value: value.key, checked: cb.checked });
      });
    });
  }
  if (config.flags) {
    const { attr, items } = config.flags;
    container.querySelectorAll<HTMLInputElement>(`input[data-${attr}]`).forEach((cb) => {
      cb.addEventListener('change', () => {
        const item = items.find((i) => i.key === cb.getAttribute(`data-${attr}`));
        if (item) actions.onToggleFlag({ flag: item.key, checked: cb.checked });
      });
    });
  }
  for (const facet of railEdgeFacets()) {
    container.querySelectorAll<HTMLInputElement>(`input[data-${facet.rail.attr}]`).forEach((cb) => {
      cb.addEventListener('change', () => {
        const value = facet.values.find(
          (v) => v.key === cb.getAttribute(`data-${facet.rail.attr}`)
        );
        if (value)
          actions.onToggleEdgeFacet?.({ facet: facet.id, value: value.key, checked: cb.checked });
      });
    });
  }
  container.querySelectorAll<HTMLButtonElement>('.rail-loop-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const members = loopMembersOf(btn.dataset.loopId ?? '');
      if (members) actions.onFocusLoop?.({ members });
    });
  });
  container.querySelectorAll<HTMLButtonElement>('.rail-sec-head').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (btn.dataset.section) actions.onToggleSection(btn.dataset.section);
    });
  });
  container.querySelectorAll<HTMLButtonElement>('.rail-show-all').forEach((btn) => {
    btn.addEventListener('click', actions.onEnableAllDomains);
  });
  container.querySelectorAll<HTMLButtonElement>('.rail-entity').forEach((btn) => {
    btn.addEventListener('click', () => {
      actions.onFocusEntity({
        id: btn.dataset.entityId ?? '',
        label: btn.dataset.entityLabel ?? ''
      });
    });
  });
  container.querySelector('.rail-collapse')?.addEventListener('click', actions.onToggleCollapse);
}

// Restore keyboard focus to the control the user was on before a re-render.
export function restoreRailFocus({
  container,
  focusKey
}: {
  container: HTMLElement;
  focusKey: string | null;
}): void {
  if (!focusKey) return;
  const el = container.querySelector<HTMLElement>(`[data-focus-key=${cssAttrValue(focusKey)}]`);
  if (el) el.focus();
}
