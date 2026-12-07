// Table renderer — the inventory sibling of the graph canvas. A scoped set of
// entities renders as a sortable, filterable table: recognition and
// completeness at any N, where the canvas answers topology and is guarded
// above GUARDRAIL_LIMIT. The orchestrator decides what is visible (state.ts
// computeView) and passes the resulting ID set in, exactly as it does for the
// canvas — the scope rail drives both renderers identically.
//
// The columns come from the config (config.table): the core supplies the
// generic ones (name, category, summary, connections, blast) as builders below,
// and an estate adds its own — tier chips, hosting, status — as plain column
// definitions, so a config without those features simply has no such columns.
// The kind glyphs reuse the same classes and colours as the rail and canvas,
// so the table teaches the visual encoding rather than inventing a second one.

import type { TableColumnConfig, TableRow } from '../config.ts';

import { dashboardConfig } from '../config.ts';
import { entityById, entityFill, glyphHTML, kindOfEntity } from './data.ts';
import { escapeHtml } from './dom.ts';
import { runtimeConnections, transitiveRuntimeDependents } from './state.ts';

export interface TableSort {
  key: string;
  dir: 'asc' | 'desc';
}

// Build the row model for one entity. Category for infra is its subtype — sorting the
// Category column therefore groups the infrastructure surface by resource kind,
// which is what an ops entry point wants.
function rowData(id: string): TableRow | null {
  const entity = entityById(id);
  if (!entity) return null;
  const conns = runtimeConnections(id);
  const kind = kindOfEntity(entity);
  return {
    entity,
    name: entity.label,
    glyph: glyphHTML({ ...kind.glyph, color: entityFill(entity) }),
    category: entity.category ?? '',
    summary: entity.summary ?? '',
    dependents: conns.dependents,
    dependencies: conns.dependencies,
    blast: transitiveRuntimeDependents(id)
  };
}

// ── Generic column builders ──────────────────────────────────────────────────

export function nameColumn(): TableColumnConfig {
  return {
    key: 'name',
    label: 'Name',
    compare: (a, b) => a.name.localeCompare(b.name),
    cell: (r) => {
      const name = escapeHtml(r.name);
      const id = escapeHtml(r.entity.id);
      return `<td class="col-name">
            <button type="button" class="tbl-name-btn" data-entity-id="${id}" data-entity-label="${name}">
              <span class="tbl-glyph">${r.glyph}</span><span class="tbl-name-text">${name}</span>
            </button>
          </td>`;
    }
  };
}

export function categoryColumn(): TableColumnConfig {
  return {
    key: 'category',
    label: 'Category',
    compare: (a, b) => a.category.localeCompare(b.category),
    cell: (r) => `<td class="col-category">${escapeHtml(r.category)}</td>`
  };
}

export function summaryColumn(): TableColumnConfig {
  return {
    key: 'summary',
    label: 'Summary',
    // Summary is clamped to one line via an inner fixed-max-width wrapper
    // (table-layout:auto ignores max-width on the td itself, so the clamp lives
    // on the inner div). The full text rides on a title tooltip so nothing is
    // lost — this keeps row heights uniform across an 80-row inventory.
    cell: (r) =>
      `<td class="col-summary"><div class="tbl-clamp tbl-clamp-summary" title="${escapeHtml(r.summary)}">${escapeHtml(r.summary)}</div></td>`
  };
}

// Direct connections, shown in the scope variant (graph-view sibling).
export function connectionsColumn(): TableColumnConfig {
  return {
    key: 'dependents',
    label: 'Connections',
    numeric: true,
    compare: (a, b) => a.dependents - b.dependents,
    cell: (r) => {
      const name = escapeHtml(r.name);
      return `<td class="col-num tbl-conn">
                 <span title="${r.dependents} direct runtime dependents (things that use ${name})">${r.dependents} in</span>
                 <span class="tbl-conn-sep" aria-hidden="true">·</span>
                 <span title="${r.dependencies} direct runtime dependencies (things ${name} uses)">${r.dependencies} out</span>
               </td>`;
    }
  };
}

// The transitive blast-radius column of the leaderboard variant.
export function blastColumn(): TableColumnConfig {
  return {
    key: 'blast',
    label: 'Blast radius',
    numeric: true,
    compare: (a, b) => a.blast - b.blast,
    cell: (r) =>
      `<td class="col-num"><span class="tbl-blast" title="${r.blast} entities break (directly or transitively) if ${escapeHtml(r.name)} breaks">${r.blast}</span></td>`
  };
}

export function directColumn(): TableColumnConfig {
  return {
    key: 'dependents',
    label: 'Direct',
    numeric: true,
    compare: (a, b) => a.dependents - b.dependents,
    cell: (r) =>
      `<td class="col-num"><span title="${r.dependents} direct runtime dependents">${r.dependents}</span></td>`
  };
}

// Chains the user's sort levels in order (primary, secondary, tertiary, …) —
// each level's own direction applies independently, so "Tier ascending, then
// Maintenance descending" is exactly as easy to state as the reverse. Once every
// explicit level ties, two implicit tiebreaks keep the order both meaningful
// and fully deterministic: widest blast radius first (the leaderboard's
// long-standing "hottest, and within it the widest blast" reading), then name.
function compareRows({
  a,
  b,
  sorts,
  columns
}: {
  a: TableRow;
  b: TableRow;
  sorts: readonly TableSort[];
  columns: readonly TableColumnConfig[];
}): number {
  for (const s of sorts) {
    const raw = columns.find((c) => c.key === s.key)?.compare?.(a, b) ?? 0;
    if (raw !== 0) return s.dir === 'asc' ? raw : -raw;
  }
  return b.blast - a.blast || a.name.localeCompare(b.name);
}

export interface TableView {
  render: (params: { entityIds: ReadonlySet<string> }) => void;
  // Reset sort + filter for a fresh entry point (lens card, domain tile) so a
  // previous session's controls can't silently reorder the new view.
  reset: (params?: { sort?: TableSort }) => void;
}

export function createTableView({
  container,
  variant = 'scope',
  defaultSort = { key: 'name', dir: 'asc' },
  onFocusEntity
}: {
  container: HTMLElement;
  variant?: 'scope' | 'blast';
  defaultSort?: TableSort;
  onFocusEntity: (params: { id: string; label: string }) => void;
}): TableView {
  const columns = dashboardConfig().table[variant];
  // A chain of sort levels — index 0 is primary, index 1 secondary, etc. The
  // public API (defaultSort/reset) still deals in one TableSort, matching
  // every existing caller; multi-level sorting is purely an in-table
  // interaction (shift-click), never something a caller needs to seed.
  let sorts: TableSort[] = [{ ...defaultSort }];
  let filter = '';
  let currentIds: ReadonlySet<string> = new Set();

  // The skeleton is built once; render() only replaces tbody + counters, so
  // keyboard focus in the filter box and on sort buttons survives re-renders.
  container.innerHTML = `
    <div class="tbl-toolbar">
      <div class="search-wrap tbl-filter-wrap">
        <svg class="search-icon" viewBox="0 0 16 16" fill="none" aria-hidden="true">
          <circle cx="6.5" cy="6.5" r="4.5" stroke="currentColor" stroke-width="1.5"></circle>
          <path d="M10 10L14 14" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"></path>
        </svg>
        <input type="search" class="search-box tbl-filter" placeholder="Filter by name or summary…"
          autocomplete="off" aria-label="Filter table rows by name or summary" />
      </div>
      <span class="tbl-count" role="status"></span>
    </div>
    <div class="tbl-scroll" tabindex="-1">
      <table class="entity-table">
        <thead>
          <tr>
            ${columns
              .map((col) => {
                const cls = col.numeric ? ' class="col-num"' : '';
                if (!col.compare) return `<th scope="col"${cls}>${escapeHtml(col.label)}</th>`;
                return `<th scope="col" aria-sort="none" data-sort-col="${col.key}"${cls}>
                  <button type="button" class="tbl-sort" data-sort="${col.key}" title="Click to sort; shift-click to add as a secondary/tertiary sort">
                    ${escapeHtml(col.label)}<span class="tbl-sort-rank" aria-hidden="true"></span><span class="tbl-sort-arrow" aria-hidden="true"></span>
                  </button>
                </th>`;
              })
              .join('')}
          </tr>
        </thead>
        <tbody></tbody>
      </table>
    </div>`;

  // Re-bind after the existence check so the narrowed types survive into the
  // closures below (TS doesn't propagate narrowing into nested functions).
  const filterEl = container.querySelector('.tbl-filter');
  const countMaybe = container.querySelector('.tbl-count');
  const tbodyMaybe = container.querySelector('tbody');
  if (!(filterEl instanceof HTMLInputElement) || !countMaybe || !tbodyMaybe) {
    throw new Error('table skeleton failed to build');
  }
  const filterInput: HTMLInputElement = filterEl;
  const countEl: Element = countMaybe;
  const tbody: Element = tbodyMaybe;

  function syncSortHeaders(): void {
    container.querySelectorAll<HTMLTableCellElement>('th[data-sort-col]').forEach((th) => {
      const key = th.dataset.sortCol;
      const level = sorts.findIndex((s) => s.key === key);
      const active = level !== -1;
      const levelSort = sorts[level];
      const primary = sorts[0];
      // aria-sort only speaks to a single column (no "secondary" value in the
      // spec) — reserved for the primary level; additional levels are still
      // visually indicated (rank badge + arrow) but don't claim aria-sort.
      th.setAttribute(
        'aria-sort',
        active && level === 0 && primary
          ? primary.dir === 'asc'
            ? 'ascending'
            : 'descending'
          : 'none'
      );
      const arrow = th.querySelector('.tbl-sort-arrow');
      if (arrow)
        arrow.textContent = active && levelSort ? (levelSort.dir === 'asc' ? '▲' : '▼') : '';
      const rank = th.querySelector('.tbl-sort-rank');
      if (rank) rank.textContent = active && level > 0 ? String(level + 1) : '';
    });
  }

  function renderBody(): void {
    const rows: TableRow[] = [];
    for (const id of currentIds) {
      const row = rowData(id);
      if (row) rows.push(row);
    }
    const q = filter.trim().toLowerCase();
    const visible = q
      ? rows.filter((r) => `${r.name} ${r.summary}`.toLowerCase().includes(q))
      : rows;
    visible.sort((a, b) => compareRows({ a, b, sorts, columns }));

    countEl.textContent =
      visible.length === rows.length
        ? `${rows.length} ${rows.length === 1 ? 'entity' : 'entities'}`
        : `${visible.length} of ${rows.length} entities`;

    if (visible.length === 0) {
      const colSpan = columns.length;
      tbody.innerHTML = `<tr><td class="tbl-empty" colspan="${colSpan}">No entities match “${escapeHtml(filter.trim())}”</td></tr>`;
      return;
    }

    // Header and body are two renderings of one column list, so they cannot drift.
    tbody.innerHTML = visible
      .map((r) => {
        const name = escapeHtml(r.name);
        const id = escapeHtml(r.entity.id);
        const cells = columns.map((c) => c.cell(r));
        return `<tr class="tbl-row" data-entity-id="${id}" data-entity-label="${name}">${cells.join('')}</tr>`;
      })
      .join('');
  }

  // Sort header clicks — a plain click on a column uses its natural direction
  // (text ascending, numbers descending) and replaces the whole sort with just
  // that column; a second plain click on the same (sole) column flips it.
  // Shift-click adds the column as an additional sort level instead of
  // replacing — Sheets/Excel-style multi-key sort, so "lowest tier with the
  // highest maintenance effort" is a primary + shift-click-secondary away
  // rather than unavailable. Shift-clicking a column already in the chain
  // just flips that level's direction in place.
  container.querySelectorAll<HTMLButtonElement>('.tbl-sort').forEach((btn) => {
    btn.addEventListener('click', (evt) => {
      const column = columns.find((c) => c.key === btn.dataset.sort);
      if (!column) return;
      const key = column.key;
      const naturalDir: 'asc' | 'desc' = column.numeric ? 'desc' : 'asc';
      const existingIndex = sorts.findIndex((s) => s.key === key);
      const primary = sorts[0];
      if (evt.shiftKey) {
        if (existingIndex === -1) {
          sorts = [...sorts, { key, dir: naturalDir }];
        } else {
          sorts = sorts.map((s, i) =>
            i === existingIndex ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : s
          );
        }
      } else if (existingIndex === 0 && sorts.length === 1 && primary) {
        sorts = [{ key, dir: primary.dir === 'asc' ? 'desc' : 'asc' }];
      } else {
        sorts = [{ key, dir: naturalDir }];
      }
      syncSortHeaders();
      renderBody();
    });
  });

  filterInput.addEventListener('input', () => {
    filter = filterInput.value;
    renderBody();
  });

  // Row activation: the name button is the accessible (keyboard) path; the
  // full-row click is a pointer-target enlargement of the same action.
  tbody.addEventListener('click', (evt) => {
    if (!(evt.target instanceof Element)) return;
    const row = evt.target.closest<HTMLElement>('[data-entity-id]');
    if (!row?.dataset.entityId) return;
    onFocusEntity({
      id: row.dataset.entityId,
      label: row.dataset.entityLabel ?? row.dataset.entityId
    });
  });

  syncSortHeaders();

  return {
    render({ entityIds }: { entityIds: ReadonlySet<string> }): void {
      currentIds = entityIds;
      renderBody();
    },
    reset({ sort: nextSort }: { sort?: TableSort } = {}): void {
      sorts = [{ ...(nextSort ?? defaultSort) }];
      filter = '';
      filterInput.value = '';
      syncSortHeaders();
      renderBody();
    }
  };
}
