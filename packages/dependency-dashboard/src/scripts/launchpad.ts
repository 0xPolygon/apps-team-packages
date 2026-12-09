// Launchpad (state 0) wiring. The markup comes from Dashboard.astro — this
// module only fills the live domain counts and connects the question cards
// and domain tiles to their transitions. The launchpad is a router, not a
// dashboard: every control leads somewhere with intent.

import type { LaunchpadCardConfig } from '../config.ts';

import { dashboardConfig, domainKeys, scopeFacets } from '../config.ts';
import { cssAttrValue } from './dom.ts';
import { defaultScope, domainCounts, facetCounts } from './state.ts';

export interface LaunchpadActions {
  // Cards that need an X prime the hero search with a pending lens instead
  // of navigating immediately.
  onPrimeSearch: (lens: string) => void;
  onLensView: (lens: string) => void;
  // A card that names its own renderer (config.launchpad.cards[].renderer).
  // Optional because a config whose cards name none never calls it.
  onCardView?: (card: LaunchpadCardConfig) => void;
  onDomainView: (domain: string) => void;
  onFacetView: (params: { facet: string; value: string }) => void;
}

export function initLaunchpad({
  root,
  actions
}: {
  root: HTMLElement;
  actions: LaunchpadActions;
}): void {
  const config = dashboardConfig();

  // Live entity counts on the domain tiles
  const counts = domainCounts();
  for (const d of domainKeys()) {
    const el = root.querySelector(`[data-count-for=${cssAttrValue(d)}]`);
    if (el) el.textContent = `${counts[d]} entities`;
  }

  // Facet tiles: same model-wide count source the rail's facet sections read
  // (default scope, inventory mode = nothing filtered), and the shared colours
  // and labels — never a second copy of either. Setting the swatch from the
  // facet config here keeps the encoding in one place, exactly as the rail
  // does, rather than hardcoding hex in the page markup.
  for (const tile of config.launchpad.facetTiles ?? []) {
    const facet = scopeFacets().find((f) => f.id === tile.facet);
    if (!facet) continue;
    const tileCounts = facetCounts({
      scope: defaultScope(),
      hideIsolated: false,
      facet: facet.id
    });
    for (const v of facet.values) {
      const tileEl = root.querySelector(`[data-${tile.attr}-tile=${cssAttrValue(v.key)}]`);
      if (!tileEl) continue;
      const countEl = tileEl.querySelector(
        `[data-${facet.rail.attr}-count-for=${cssAttrValue(v.key)}]`
      );
      if (countEl) countEl.textContent = `${tileCounts[v.key] ?? 0} entities`;
      const swatchEl = tileEl.querySelector(`[data-swatch-for=${cssAttrValue(v.key)}]`);
      if (swatchEl instanceof HTMLElement) swatchEl.style.background = v.color;
      tileEl.setAttribute('aria-label', v.label);
    }
  }

  root.querySelectorAll<HTMLButtonElement>('[data-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const card = config.launchpad.cards.find((c) => c.id === btn.dataset.card);
      if (!card) return;
      if (card.action === 'prime-search') actions.onPrimeSearch(card.lens);
      else if (card.renderer !== undefined && actions.onCardView) actions.onCardView(card);
      else actions.onLensView(card.lens);
    });
  });

  root.querySelectorAll<HTMLButtonElement>('[data-domain-tile]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const domain = domainKeys().find((d) => d === btn.dataset.domainTile);
      if (domain) actions.onDomainView(domain);
    });
  });

  for (const tile of config.launchpad.facetTiles ?? []) {
    const facet = scopeFacets().find((f) => f.id === tile.facet);
    if (!facet) continue;
    root.querySelectorAll<HTMLButtonElement>(`[data-${tile.attr}-tile]`).forEach((btn) => {
      btn.addEventListener('click', () => {
        const value = facet.values.find(
          (v) => v.key === btn.getAttribute(`data-${tile.attr}-tile`)
        );
        if (value) actions.onFacetView({ facet: facet.id, value: value.key });
      });
    });
  }
}
