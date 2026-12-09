// The link table: the worklist behind a view's review chip.
//
// Every other renderer lists ENTITIES. A reviewer checking weak links needs the
// LINKS themselves, each with what it rests on, so the chip that counts the
// links marked for review (config.edgeFacets[].values[].needsReview) opens this
// table of exactly those links. A site adds its own columns (for example the
// evidence behind each link) through config.linkTable.

import type { Edge } from '../model.ts';

import { dashboardConfig, dashboardModel, edgeKindConfig, edgeKindOf } from '../config.ts';
import { modelIndex } from '../model.ts';
import { escapeHtml } from './dom.ts';

export interface LinksView {
  show: (params: { edges: readonly Edge[]; title: string }) => void;
  hide: () => void;
}

function facetChipsHTML(edge: Edge): string {
  return (dashboardConfig().edgeFacets ?? [])
    .map((facet) => {
      const value = facet.values.find((v) => v.key === edge.facets?.[facet.id]);
      if (!value) return '';
      const cls = facet.badgeClass ?? 'facet';
      return `<span class="conn-badge conn-badge-${escapeHtml(cls)} conn-badge-${escapeHtml(cls)}-${escapeHtml(value.key)}"${value.title ? ` title="${escapeHtml(value.title)}"` : ''}>${escapeHtml(value.label)}</span>`;
    })
    .join(' ');
}

export function createLinksView({
  container,
  onFocusEntity,
  onClose
}: {
  container: HTMLElement;
  onFocusEntity: (params: { id: string; label: string }) => void;
  onClose: () => void;
}): LinksView {
  container.addEventListener('click', (evt) => {
    if (!(evt.target instanceof Element)) return;
    if (evt.target.closest('[data-links-close]')) {
      onClose();
      return;
    }
    const btn = evt.target.closest<HTMLElement>('[data-entity-id]');
    const id = btn?.dataset['entityId'];
    if (id !== undefined) onFocusEntity({ id, label: btn?.dataset['entityLabel'] ?? id });
  });

  return {
    show({ edges, title }): void {
      const { byId } = modelIndex(dashboardModel());
      const extra = dashboardConfig().linkTable?.columns ?? [];
      // The chip column holds every edge facet's value, so it is headed with the
      // facets' own labels rather than a word that assumes what they measure.
      const facetHeading = (dashboardConfig().edgeFacets ?? []).map((f) => f.label).join(' · ');
      const end = (id: string): string => {
        const label = byId.get(id)?.label ?? id;
        return `<button type="button" class="tbl-name-btn" data-entity-id="${escapeHtml(id)}" data-entity-label="${escapeHtml(label)}" title="${escapeHtml(id)}"><span class="tbl-name-text">${escapeHtml(label)}</span></button>`;
      };
      const sorted = [...edges].sort((a, b) =>
        `${byId.get(a.from)?.label ?? a.from} ${byId.get(a.to)?.label ?? a.to}`.localeCompare(
          `${byId.get(b.from)?.label ?? b.from} ${byId.get(b.to)?.label ?? b.to}`
        )
      );
      const rows = sorted
        .map((edge) => {
          const kind = edgeKindConfig(edgeKindOf(edge))?.label ?? edgeKindOf(edge);
          const via = (edge.via ?? []).map((v) => byId.get(v)?.label ?? v).join(', ');
          const carries = (edge.carries ?? []).map((c) => byId.get(c)?.label ?? c);
          return `<tr class="tbl-row">
            <td class="col-name">${end(edge.from)}</td>
            <td class="col-name">${end(edge.to)}</td>
            <td class="col-category">${escapeHtml(kind)}${via ? ` <span class="links-via">via ${escapeHtml(via)}</span>` : ''}</td>
            <td>${facetChipsHTML(edge)}</td>
            <td class="col-summary"><div class="tbl-clamp tbl-clamp-summary" title="${escapeHtml(carries.join('\n'))}">${escapeHtml(edge.role)}${carries.length > 0 ? ` (${carries.length})` : ''}${edge.caveat ? ` <span class="conn-badge conn-badge-caveat">⚠ ${escapeHtml(edge.caveat)}</span>` : ''}</div></td>
            ${extra.map((c) => c.cell(edge)).join('')}
          </tr>`;
        })
        .join('');
      container.innerHTML = `
        <div class="tbl-toolbar">
          <h2 class="links-title">${escapeHtml(title)}</h2>
          <span class="tbl-count" role="status">${edges.length} ${edges.length === 1 ? 'link' : 'links'}</span>
          <button type="button" class="focus-nav-btn" data-links-close>Back to the view</button>
        </div>
        <div class="tbl-scroll" tabindex="-1">
          <table class="entity-table links-table">
            <thead><tr>
              <th scope="col">From</th><th scope="col">To</th><th scope="col">Kind</th>
              <th scope="col">${escapeHtml(facetHeading)}</th><th scope="col">What</th>
              ${extra.map((c) => `<th scope="col">${escapeHtml(c.label)}</th>`).join('')}
            </tr></thead>
            <tbody>${rows || `<tr><td class="tbl-empty" colspan="${5 + extra.length}">No links to review in this view</td></tr>`}</tbody>
          </table>
        </div>`;
      container.hidden = false;
    },
    hide(): void {
      container.hidden = true;
    }
  };
}
