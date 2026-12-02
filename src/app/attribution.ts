// Source attribution footer. Modules that load data files register a provider
// returning the files they currently show; the footer lists each dataset once.
import { $, isCompact } from './dom.ts';
import { app } from './state.ts';
import { t } from '../i18n.ts';

const attributionEl = $<HTMLElement>('attribution');
const providers: (() => string[])[] = [];

/** Register a source of file names (keys of public/data/sources.json). The
 *  footer lists datasets in registration order. */
export function registerAttributionFiles(provider: () => string[]): void {
  providers.push(provider);
}

export function initAttribution(): void {
  window.addEventListener('resize', renderAttributionNow);
  attributionEl.addEventListener('toggle', setFooterHeight, true);
}

function setFooterHeight(): void {
  // Keep floating UI (tour captions) clear of the footer, whatever its height.
  document.documentElement.style.setProperty('--footer-h', `${attributionEl.offsetHeight}px`);
}

export function renderAttributionNow(): void {
  renderAttribution(providers.flatMap((p) => p()));
}

function renderAttribution(files: string[]): void {
  // Each dataset once, even if several loaded files use it.
  const seen = new Set<string>();
  const list = files.flatMap((f) => app.sources[f] ?? []).filter((s) => !seen.has(s.name) && seen.add(s.name));
  if (document.body.classList.contains('touring')) {
    // TV mode: the same datasets, grouped by publisher to keep it short.
    const groups = new Map<string, string[]>();
    for (const s of list) {
      const k = `${s.publisher} (${s.licence})`;
      groups.set(k, [...(groups.get(k) ?? []), s.name]);
    }
    attributionEl.innerHTML = `${t('sources')}: ` + [...groups].map(([k, names]) => `${k}: ${[...new Set(names)].join(', ')}`).join(' · ');
  } else {
    const full = list
      .map((s) => `<a href="${s.url}" target="_blank" rel="noopener">${s.name}</a> (${s.publisher}, ${s.licence})`)
      .join(' · ');
    if (isCompact()) {
      // Phones: one line naming every publisher; tap for the full list.
      const pubs = [...new Set(list.map((s) => s.publisher.match(/\(([^)]+)\)$/)?.[1] ?? s.publisher))];
      const open = attributionEl.querySelector('details')?.open ? ' open' : '';
      attributionEl.innerHTML = `<details${open}><summary>${t('sources')}: ${pubs.join(' · ')}</summary>${full}</details>`;
    } else {
      attributionEl.innerHTML = `${t('sources')}: ${full}`;
    }
  }
  setFooterHeight();
}
