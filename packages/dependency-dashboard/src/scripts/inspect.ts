// The inspect panel — read-only truth about the selection, plus navigation.
// Everything here is built from the FULL model, never from the rendered
// graph: canvas scope must not be able to hide a relationship from the panel.
// Clicking a related entity navigates (FOCUS); the panel never filters the
// canvas.
//
// Full-model truth beside a scoped canvas can disagree — "Depends on (7)"
// next to 6 drawn nodes. When that happens each section says how many of its
// items the current scope hides and offers a Show action that enables the
// rail rows responsible (via onRevealHidden) — reconciling the two surfaces
// instead of asking the user to take the mismatch on faith.
//
// What the panel says about the entity itself — tier chips, deprecation
// banners, deployment detail — comes from the config's inspect sections, so an
// estate without those features renders none of them. The connection lists are
// the core's.

import type { Edge } from '../model.ts';

import {
  dashboardConfig,
  dashboardModel,
  defaultEdgeKind,
  edgeKindConfig,
  edgeKindOf
} from '../config.ts';
import { groupIdOf, loopFocusId, loopMembersOf, modelIndex } from '../model.ts';
import {
  domainChipsHTML,
  entityInfo,
  groupLabel,
  inlineIcon,
  kindOfEntity,
  loopLabel
} from './data.ts';
import { escapeHtml } from './dom.ts';

interface ConnEdgeData {
  role: string;
  kind: string;
  facets: Readonly<Record<string, string>>;
  // Entity id(s) of the mediating datastore for an INDIRECT (data-plane) edge —
  // the consumer reads data the provider writes into these, never calls it
  // directly. Empty = a direct edge.
  via: readonly string[];
  caveat: string | undefined;
  details: string[];
}

function toEdgeData(e: Edge): ConnEdgeData {
  return {
    role: e.role,
    kind: edgeKindOf(e),
    facets: e.facets ?? {},
    via: e.via ?? [],
    caveat: e.caveat,
    details: dashboardConfig().inspect?.connectionDetails?.(e) ?? []
  };
}

// Chips for the edge's facet values (failure mode, provenance, …). Absent means
// UNASSESSED, never defaulted, so only edges carrying a value get a chip.
function edgeFacetBadgesHTML(facets: Readonly<Record<string, string>>): string {
  return (dashboardConfig().edgeFacets ?? [])
    .map((facet) => {
      const value = facet.values.find((v) => v.key === facets[facet.id]);
      if (!value) return '';
      const cls = facet.badgeClass ?? 'facet';
      const title = value.title ? ` title="${escapeHtml(value.title)}"` : '';
      return ` <span class="conn-badge conn-badge-${cls} conn-badge-${cls}-${escapeHtml(value.key)}"${title}>${escapeHtml(value.label)}</span>`;
    })
    .join('');
}

function connItemHTML({ nodeId, edgeData }: { nodeId: string; edgeData: ConnEdgeData }): string {
  const target = entityInfo(nodeId) ?? { label: nodeId, icon: null };

  // Icon for the connection target based on its kind
  const targetIconHTML = target.icon
    ? inlineIcon({ iconKey: target.icon.key, color: target.icon.color, cssClass: 'conn-node-icon' })
    : '';

  // Non-default kinds get a badge so a dev-only dep (e.g. shared lint
  // config) is never mistaken for runtime blast radius. A kind that names its
  // own chip (config.edgeKinds[].chip) shows those words, default kind included.
  const chip = edgeKindConfig(edgeData.kind)?.chip;
  const kindBadge =
    chip !== undefined || edgeData.kind !== defaultEdgeKind().key
      ? ` <span class="conn-badge conn-badge-kind">${escapeHtml(chip ?? edgeData.kind)}</span>`
      : '';

  // Indirect-edge marker — when the edge routes through a shared datastore the
  // consumer reads (via), an INDIRECT chip beside the target makes the
  // data-plane relationship explicit (mirrors the teal canvas line), and a row
  // below names each mediating datastore. The names are plain text, not nav
  // buttons: this button already navigates to the dependency, and nesting a
  // button inside it would be invalid markup — the mediator is identification,
  // the row below the connection list is where datastores are themselves
  // focusable.
  const isIndirect = edgeData.via.length > 0;
  const badge = dashboardConfig().inspect?.indirectBadge ?? {
    label: 'INDIRECT',
    title: 'Indirect dependency — mediated by a shared datastore, not a direct call'
  };
  const indirectBadge = isIndirect
    ? ` <span class="conn-badge conn-badge-indirect" title="${escapeHtml(badge.title)}">${escapeHtml(badge.label)}</span>`
    : '';
  const viaRow = isIndirect
    ? `<span class="conn-via">via ${edgeData.via
        .map((vid) => {
          const label = entityInfo(vid)?.label ?? vid;
          return `<span class="conn-via-node">${escapeHtml(label)}</span>`;
        })
        .join('')}</span>`
    : '';

  // A link with a caveat says so in words beside the target, never only as a mark.
  const caveatBadge =
    edgeData.caveat !== undefined
      ? ` <span class="conn-badge conn-badge-caveat">⚠ ${escapeHtml(edgeData.caveat)}</span>`
      : '';

  const lines = [viaRow, ...edgeData.details].map((line) => `        ${line}`).join('\n');
  return `<li>
      <button type="button" class="conn-item" data-node-id="${escapeHtml(nodeId)}" data-node-label="${escapeHtml(target.label)}">
        <span class="conn-target">${targetIconHTML}${escapeHtml(target.label)}${kindBadge}${edgeFacetBadgesHTML(edgeData.facets)}${indirectBadge}${caveatBadge}</span>
        <span class="conn-role">${escapeHtml(edgeData.role)}</span>
${lines}
      </button>
    </li>`;
}

// One panel item the current scope hides: the entity plus the kind of the
// edge that listed it, so the reveal handler can enable the exact rail rows
// (type, domain, edge-kind) responsible.
export interface HiddenConnection {
  id: string;
  kind: string;
}

export interface ShowParams {
  id: string;
  // Whether the current canvas scope hides this entity (i.e. it is absent
  // from the computed view). Sections use it to surface the reconciliation
  // notice; omitted means nothing is hidden (e.g. defensive callers).
  isHidden?: (entityId: string) => boolean;
}

export interface Inspector {
  show: (params: ShowParams) => boolean;
  hide: () => void;
  isVisible: () => boolean;
}

export function createInspector({
  panel,
  content,
  closeBtn,
  onNavigate,
  onClose,
  onRevealHidden
}: {
  panel: HTMLElement;
  content: HTMLElement;
  closeBtn: HTMLButtonElement;
  onNavigate: (params: { id: string; label: string }) => void;
  onClose: () => void;
  onRevealHidden: (hidden: HiddenConnection[]) => void;
}): Inspector {
  closeBtn.addEventListener('click', onClose);

  // The hidden items behind each section's Show button, captured at the last
  // show() so the click handler can hand them to the reveal callback.
  const lastHidden: Record<'out' | 'in', HiddenConnection[]> = { out: [], in: [] };

  content.addEventListener('click', (evt) => {
    if (!(evt.target instanceof Element)) return;
    const reveal = evt.target.closest<HTMLElement>('[data-reveal]');
    if (reveal) {
      const section = reveal.dataset.reveal === 'in' ? 'in' : 'out';
      onRevealHidden(lastHidden[section]);
      return;
    }
    const btn = evt.target.closest<HTMLElement>('[data-node-id]');
    if (!btn) return;
    onNavigate({
      id: btn.dataset.nodeId ?? '',
      label: btn.dataset.nodeLabel ?? btn.dataset.nodeId ?? ''
    });
  });

  function scopeNoteHTML({
    section,
    hidden
  }: {
    section: 'out' | 'in';
    hidden: HiddenConnection[];
  }): string {
    if (hidden.length === 0) return '';
    const noun = section === 'out' ? 'dependencies' : 'dependents';
    const what = hidden.length === 1 ? `1 hidden` : `${hidden.length} hidden`;
    return `<p class="conn-scope-note">${what} by current filters
      <button type="button" class="conn-show-hidden" data-reveal="${section}"
        title="Enable the scope rows that hide ${hidden.length === 1 ? 'it' : 'them'}"
        aria-label="Show ${hidden.length} hidden ${noun} by enabling the scope rows that hide them">show</button>
    </p>`;
  }

  // Group focus: the group's members and shared domains. Single entities get
  // their detail from the config's inspect sections instead.
  function groupHeaderFor(
    groupId: string
  ): { typeLabel: string; name: string; html: string } | null {
    const members = modelIndex(dashboardModel()).groups.get(groupId) ?? [];
    if (members.length === 0) return null;
    const memberLinks = members
      .map(
        (m) =>
          `<li><button type="button" class="conn-item" data-node-id="${escapeHtml(m.id)}" data-node-label="${escapeHtml(m.label)}"><span class="conn-target">${escapeHtml(m.label)}</span></button></li>`
      )
      .join('');
    const domains = members[0]?.domains ?? [];
    return {
      typeLabel: 'service group',
      name: groupLabel(groupId),
      html: `
    <div class="detail-info"><strong>Group ID:</strong> <code>${escapeHtml(groupId)}</code></div>
    <div class="detail-domains domain-chips">${domainChipsHTML({ domains, chipClass: 'domain-tag' })}</div>
    <div class="detail-section">
      <h4>Services in this group (${members.length})</h4>
      <ul class="conn-list">${memberLinks}</ul>
    </div>`
    };
  }

  // Loop focus: what each member needs from the others, as a small table, so
  // the two directions of a mutual dependency can be read side by side. For a
  // pair the full connection items follow, with their evidence.
  function loopPanelHTML(members: readonly string[]): string | null {
    const name = loopLabel(loopFocusId(members));
    if (name === null) return null;
    const kinds = dashboardConfig().canvas.mergeMutual?.kinds;
    const inLoop = new Set(members);
    const links = dashboardModel().edges.filter(
      (e) =>
        e.from !== e.to &&
        inLoop.has(e.from) &&
        inLoop.has(e.to) &&
        (kinds === undefined || kinds.includes(edgeKindOf(e)))
    );
    const { byId } = modelIndex(dashboardModel());
    const label = (id: string): string => byId.get(id)?.label ?? id;
    const nav = (id: string): string =>
      `<button type="button" class="loop-member" data-node-id="${escapeHtml(id)}" data-node-label="${escapeHtml(label(id))}">${escapeHtml(label(id))}</button>`;
    const kindChip = (e: Edge): string => {
      const kind = edgeKindConfig(edgeKindOf(e));
      return `<span class="conn-badge conn-badge-kind">${escapeHtml(kind?.chip ?? kind?.label ?? edgeKindOf(e))}</span>`;
    };
    // What one link is for: the things it carries by name, or its own sentence.
    const need = (e: Edge): string =>
      `<li>${kindChip(e)}${edgeFacetBadgesHTML(e.facets ?? {})} ${escapeHtml(
        e.carries && e.carries.length > 0 ? e.carries.map(label).join(', ') : e.role
      )}</li>`;
    const pair = members.length === 2;
    const rows = members
      .map((member) => {
        const needs = links.filter((e) => e.from === member);
        const cell = pair
          ? needs.map(need).join('')
          : [...new Set(needs.map((e) => e.to))]
              .map(
                (to) =>
                  `<li>${nav(to)} ${[...new Set(needs.filter((e) => e.to === to).map(kindChip))].join(' ')}</li>`
              )
              .join('');
        return `<tr><th scope="row">${nav(member)}</th><td><ul>${cell || '<li class="loop-none">nothing recorded</li>'}</ul></td></tr>`;
      })
      .join('');
    const detail = pair
      ? members
          .map((member) => {
            const needs = links.filter((e) => e.from === member);
            if (needs.length === 0) return '';
            const other = members.find((m) => m !== member) ?? member;
            return `
    <div class="detail-section">
      <h4>${escapeHtml(label(member))} needs ${escapeHtml(label(other))} (${needs.length})</h4>
      <ul class="conn-list">${needs.map((e) => connItemHTML({ nodeId: e.to, edgeData: toEdgeData(e) })).join('')}</ul>
    </div>`;
          })
          .join('')
      : '';
    return `
    <span class="detail-type">${pair ? 'mutual dependency' : 'dependency ring'}</span>
    <div class="detail-name">${escapeHtml(name)}</div>
    <div class="detail-section">
      <h4>What each side needs</h4>
      <table class="loop-needs">
        <thead><tr><th scope="col">${pair ? 'This one' : 'Member'}</th><th scope="col">${pair ? 'needs the other for' : 'needs, inside this ring'}</th></tr></thead>
        <tbody>${rows}</tbody>
      </table>
    </div>${detail}`;
  }

  return {
    show({ id, isHidden }: ShowParams): boolean {
      const config = dashboardConfig();
      const index = modelIndex(dashboardModel());
      const groupId = groupIdOf(id);
      const entity = groupId === null ? index.byId.get(id) : undefined;
      const group = groupId === null ? null : groupHeaderFor(groupId);
      const loop = entity || group ? null : loopMembersOf(id);
      const loopPanel = loop ? loopPanelHTML(loop) : null;
      if (loopPanel !== null) {
        lastHidden.out = [];
        lastHidden.in = [];
        content.innerHTML = loopPanel;
        panel.classList.add('visible');
        return true;
      }
      if (!entity && !group) return false;

      // Group focus: aggregate the members' edges so the panel answers for
      // the unit the user focused. Single entity: its own edges.
      const subjectIds =
        groupId !== null
          ? new Set((index.groups.get(groupId) ?? []).map((m) => m.id))
          : new Set([id]);

      const edges = dashboardModel().edges;
      const outEdges = edges.filter((e) => subjectIds.has(e.from) && !subjectIds.has(e.to));
      const inEdges = edges.filter((e) => subjectIds.has(e.to) && !subjectIds.has(e.from));

      const outItems = outEdges
        .map((e) => connItemHTML({ nodeId: e.to, edgeData: toEdgeData(e) }))
        .join('');
      const inItems = inEdges
        .map((e) => connItemHTML({ nodeId: e.from, edgeData: toEdgeData(e) }))
        .join('');

      // Scope reconciliation: which listed items the current canvas scope
      // hides. One entry per edge (the section counts are edge counts).
      const hiddenOf = (id2: string) => (isHidden ? isHidden(id2) : false);
      lastHidden.out = outEdges
        .filter((e) => hiddenOf(e.to))
        .map((e) => ({ id: e.to, kind: edgeKindOf(e) }));
      lastHidden.in = inEdges
        .filter((e) => hiddenOf(e.from))
        .map((e) => ({ id: e.from, kind: edgeKindOf(e) }));

      // Config sections speak for a single entity; a group focus has none, but
      // the same number of (empty) slots keeps the panel's markup stable.
      const inspect = config.inspect;
      const sectionSlots = (inspect?.sections ?? []).map((section) =>
        entity ? section({ entity }) : ''
      );
      const detail = entity ? (inspect?.detail?.({ entity }) ?? '') : (group?.html ?? '');
      const typeLabel = entity ? kindOfEntity(entity).typeLabel : (group?.typeLabel ?? '');
      const name = entity ? entity.label : (group?.name ?? '');
      const slots = [...sectionSlots, detail].map((s) => `    ${s}`).join('\n');
      const titles = entity ? (inspect?.connectionTitles?.({ entity }) ?? {}) : {};

      content.innerHTML = `
    <span class="detail-type">${escapeHtml(typeLabel)}</span>
    <div class="detail-name">${escapeHtml(name)}</div>
${slots}
    ${
      outEdges.length > 0
        ? `
    <div class="detail-section">
      <h4>${escapeHtml(titles.out ?? 'Depends on')} (${outEdges.length})</h4>
      ${scopeNoteHTML({ section: 'out', hidden: lastHidden.out })}
      <ul class="conn-list">${outItems}</ul>
    </div>`
        : ''
    }
    ${
      inEdges.length > 0
        ? `
    <div class="detail-section">
      <h4>${escapeHtml(titles.in ?? 'Used by')} (${inEdges.length})</h4>
      ${scopeNoteHTML({ section: 'in', hidden: lastHidden.in })}
      <ul class="conn-list">${inItems}</ul>
    </div>`
        : ''
    }
  `;
      panel.classList.add('visible');
      return true;
    },
    hide(): void {
      panel.classList.remove('visible');
    },
    isVisible(): boolean {
      return panel.classList.contains('visible');
    }
  };
}
