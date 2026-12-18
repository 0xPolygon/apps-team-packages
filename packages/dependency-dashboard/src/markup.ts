// Config- and model-driven fragments of the page markup, returned as strings so
// Dashboard.astro can splice them in. They are strings, not Astro loops, so
// every config value passes through the escaping helpers below in one file. Each fragment is rooted at column 0
// with items joined by newlines; callers indent it to taste. A fragment whose
// feature the config or model omits is the empty string.

import type { DashboardConfig } from './config.ts';
import type { DashboardModel } from './model.ts';

// Config values are trusted fixed strings, but still escaped so a stray "<" or
// "&" in a title cannot break the page. Apostrophes are left alone: every value
// lands in text or a double-quoted attribute, where they are harmless.
function text(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function attr(value: string): string {
  return text(value).replace(/"/g, '&quot;');
}

// What the blast-radius leaderboard's subtitle says the chain runs through.
// Blast radius counts only the edge kinds flagged blastRadius, so by default the
// sentence names those. Mid-sentence, so in lower case: a label is written for a
// heading. A site that counts many kinds names them itself
// (config.launchpad.blastChainLabel), since a list of every kind runs on.
// Returned unescaped: Astro escapes it where the page interpolates it.
export function blastChainText({ config }: { config: DashboardConfig }): string {
  const label = config.launchpad.blastChainLabel;
  if (label !== undefined && label.trim() !== '') return label;
  const blastKindLabels = config.edgeKinds
    .filter((k) => k.blastRadius)
    .map((k) => k.label.toLowerCase())
    .join(' or ');
  return blastKindLabels === '' ? 'dependencies' : `${blastKindLabels} dependencies`;
}

export function launchpadCardsHTML({ config }: { config: DashboardConfig }): string {
  return config.launchpad.cards
    .map(
      (card) => `<button type="button" class="lp-card" data-card="${attr(card.id)}">
  <span class="lp-card-title">${text(card.title)}</span>
  <span class="lp-card-sub">${text(card.subtitle)}</span>
</button>`
    )
    .join('\n');
}

function domainTilesHTML({ model }: { model: DashboardModel }): string {
  return model.domains
    .map(
      (d) => `<button type="button" class="lp-domain" data-domain-tile="${attr(d.id)}">
  <span class="lp-domain-dot" style="background:${attr(d.color)}"></span>
  <span class="lp-domain-name">${text(d.label)}</span>
  <span class="lp-domain-count" data-count-for="${attr(d.id)}"></span>
</button>`
    )
    .join('\n');
}

// The swatch colour and count are filled at runtime by launchpad.ts, so each
// facet's colours stay defined once, in the config.
function facetTilesHTML({ config }: { config: DashboardConfig }): string[] {
  return (config.launchpad.facetTiles ?? []).flatMap((tile) => {
    const facet = (config.facets ?? []).find((f) => f.id === tile.facet);
    if (!facet?.rail) return [];
    const { attr: railAttr } = facet.rail;
    return [
      facet.values
        .map(
          (
            v
          ) => `<button type="button" class="lp-domain" data-${attr(tile.attr)}-tile="${attr(v.key)}">
  <span class="lp-domain-dot" data-swatch-for="${attr(v.key)}"></span>
  <span class="lp-domain-name">${text(v.key)}</span>
  <span class="lp-domain-count" data-${attr(railAttr)}-count-for="${attr(v.key)}"></span>
</button>`
        )
        .join('\n')
    ];
  });
}

// The launchpad's browse-by rows: the domain tiles, then one row per facet
// tile. Each is a heading plus a tile row, omitted when the model has no
// domains or the config no facet tiles.
export function launchpadBrowseHTML({
  config,
  model
}: {
  config: DashboardConfig;
  model: DashboardModel;
}): string {
  const blocks: string[] = [];
  if (model.domains.length > 0) {
    blocks.push(`<h2 class="lp-domains-title">Or browse a domain</h2>
<div class="lp-domains">
${indent({ block: domainTilesHTML({ model }), by: '  ' })}
</div>`);
  }
  const tiles = config.launchpad.facetTiles ?? [];
  facetTilesHTML({ config }).forEach((html, i) => {
    const tile = tiles[i];
    // text() turns ">" into "&gt;", so a note cannot close the comment early.
    const note = tile?.note ? `<!-- ${text(tile.note)} -->\n` : '';
    blocks.push(`${note}<h2 class="lp-domains-title">${text(tile?.title ?? '')}</h2>
<div class="lp-domains">
${indent({ block: html, by: '  ' })}
</div>`);
  });
  return blocks.join('\n\n');
}

export function guardrailDomainButtonsHTML({ model }: { model: DashboardModel }): string {
  return model.domains
    .map(
      (d) => `<button type="button" class="guardrail-domain" data-guardrail-domain="${attr(d.id)}">
  <span class="lp-domain-dot" style="background:${attr(d.color)}"></span>${text(d.label)}
</button>`
    )
    .join('\n');
}

function indent({ block, by }: { block: string; by: string }): string {
  return block
    .split('\n')
    .map((line) => by + line)
    .join('\n');
}

// A second header popover (config.notes) for what a reader must know about the
// data itself. Same shape and styling as the legend's, under its own ids, and
// empty when the config has none.
export function notesHTML({ notes }: { notes: DashboardConfig['notes'] }): string {
  if (!notes) return '';
  return `<div class="header-popover data-notes" id="data-notes">
  <button type="button" id="data-notes-btn" class="fit-btn data-notes-btn" aria-expanded="false" aria-controls="data-notes-popover" title="${attr(notes.title)}"><span class="info-icon" aria-hidden="true">!</span>
${text(notes.buttonLabel)}
</button>
  <div id="data-notes-popover" class="header-popover-panel data-notes-popover" role="dialog" aria-label="${attr(notes.dialogLabel)}" hidden></div>
</div>`;
}

// The header's legend popover trigger and (empty) popover, whose content
// dashboard.ts fills from config.legend.contentHTML. Empty when the config has
// no legend. The label sits on its own line so the button's text keeps the
// surrounding whitespace the stylesheet's spacing assumes.
export function legendHTML({ legend }: { legend: DashboardConfig['legend'] }): string {
  if (!legend) return '';
  return `<div class="header-popover" id="legend">
  <button type="button" id="legend-btn" class="fit-btn" aria-expanded="false" aria-controls="legend-popover" title="${attr(legend.title)}"><span class="info-icon" aria-hidden="true">ⓘ</span>
${text(legend.buttonLabel)}
</button>
  <div id="legend-popover" class="header-popover-panel" role="dialog" aria-label="${attr(legend.dialogLabel)}" hidden></div>
</div>`;
}
