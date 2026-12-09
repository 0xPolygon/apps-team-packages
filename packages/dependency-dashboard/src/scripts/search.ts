// Accessible search combobox shared by the launchpad hero search and the
// header search. Selecting a result always means the same thing — FOCUS that
// entity — so both surfaces delegate to a single onSelect callback.

import type { SearchItem } from './data.ts';

import { dashboardConfig } from '../config.ts';
import { buildSearchIndex, searchHits } from './data.ts';
import { escapeHtml } from './dom.ts';

// Built on first use, not at import: the config and model are injected by the
// entrypoint, and import order must not decide which estate the index covers.
let searchIndex: SearchItem[] | null = null;

function resultIconHTML(item: SearchItem): string {
  const icon = item.icon;
  if (icon) {
    const path = dashboardConfig().iconPaths[icon.key] ?? '';
    return (
      `<svg class="search-result-icon" viewBox="0 0 24 24" xmlns="http://www.w3.org/2000/svg" style="color:${escapeHtml(icon.color)}" aria-hidden="true">` +
      `<path fill="currentColor" d="${escapeHtml(path)}"/></svg>`
    );
  }
  // fallback: colored dot
  const shapeClass = item.glyphShape === 'diamond' ? 'shape-diamond' : '';
  return `<span class="search-result-dot ${shapeClass}" style="background:${escapeHtml(item.color)}"></span>`;
}

export interface SearchBox {
  close: () => void;
  focus: () => void;
}

// input: <input role="combobox">, listbox: <ul role="listbox">.
// onSelect fires when a result is chosen by click or Enter.
export function createSearchBox({
  input,
  listbox,
  onSelect,
  limit = 14
}: {
  input: HTMLInputElement;
  listbox: HTMLUListElement;
  onSelect: (params: { id: string; label: string }) => void;
  limit?: number;
}): SearchBox {
  let hits: SearchItem[] = [];
  let activeIndex = -1;

  function close(): void {
    listbox.hidden = true;
    listbox.innerHTML = '';
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    hits = [];
    activeIndex = -1;
  }

  function select(item: SearchItem): void {
    input.value = '';
    close();
    onSelect({ id: item.id, label: item.label });
  }

  function setActive(index: number): void {
    activeIndex = index;
    listbox.querySelectorAll('.search-result-item').forEach((el, i) => {
      el.classList.toggle('keyboard-active', i === activeIndex);
      el.setAttribute('aria-selected', String(i === activeIndex));
    });
    const active = listbox.querySelector<HTMLElement>('.keyboard-active');
    if (active) {
      input.setAttribute('aria-activedescendant', active.id);
      active.scrollIntoView({ block: 'nearest' });
    } else {
      input.removeAttribute('aria-activedescendant');
    }
  }

  function renderResults(): void {
    if (hits.length === 0) {
      listbox.innerHTML = '<li class="search-result-empty" role="presentation">No matches</li>';
    } else {
      listbox.innerHTML = hits
        .map((item, i) => {
          const typeLabel = item.subtype ?? item.typeLabel;
          const showId = item.label !== item.id;
          return `<li class="search-result-item" role="option" id="${escapeHtml(listbox.id)}-opt-${i}" aria-selected="false" data-index="${i}">
            ${resultIconHTML(item)}
            <span class="search-result-text">
              <span class="search-result-name">${escapeHtml(item.label)}</span>
              ${showId ? `<span class="search-result-id">${escapeHtml(item.id)}</span>` : ''}
            </span>
            <span class="search-result-type" style="background:${escapeHtml(item.color)}22;border-color:${escapeHtml(item.color)}44">${escapeHtml(typeLabel)}</span>
          </li>`;
        })
        .join('');

      listbox.querySelectorAll<HTMLElement>('.search-result-item').forEach((el) => {
        el.addEventListener('mousedown', (e) => {
          // mousedown fires before blur — use it to prevent blur closing the list first
          e.preventDefault();
          const item = hits[Number(el.dataset.index)];
          if (item) select(item);
        });
      });
    }
    listbox.hidden = false;
    input.setAttribute('aria-expanded', 'true');
  }

  input.addEventListener('input', () => {
    const q = input.value.trim().toLowerCase();
    if (!q) {
      close();
      return;
    }
    searchIndex ??= buildSearchIndex();
    hits = searchHits({ index: searchIndex, query: q, limit });
    activeIndex = -1;
    renderResults();
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      input.value = '';
      close();
      return;
    }
    if (listbox.hidden || hits.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((activeIndex + 1) % hits.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((activeIndex - 1 + hits.length) % hits.length);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const item = hits[activeIndex === -1 ? 0 : activeIndex];
      if (item) select(item);
    }
  });

  // Close dropdown when focus leaves the search area; small delay so a
  // mousedown on a result fires first.
  input.addEventListener('blur', () => {
    setTimeout(close, 150);
  });

  return {
    close,
    focus: () => {
      input.focus();
    }
  };
}
