// Language switching (Catalan / English): the CA/EN buttons and the
// re-rendering of every piece of text when the language changes.
import { $ } from './dom.ts';
import { app } from './state.ts';
import { renderStatus, showError } from './status.ts';
import { renderAttributionNow } from './attribution.ts';
import { showLegend } from './legend-panel.ts';
import { renderLayerControls } from './layer-manager.ts';
import { renderOverlayOptions, applyOverlay } from './overlay-controller.ts';
import { refreshMuniPanel } from './selection.ts';
import { markHoverDirty } from './picking.ts';
import { refreshTourText, tourActive } from './tour-controller.ts';
import { lang, setLang, onLangChange, applyStatic, type Lang } from '../i18n.ts';

function renderLangButtons(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.lang === lang()));
  });
  $<HTMLButtonElement>('tour-lang').textContent = lang() === 'ca' ? 'EN' : 'CA';
}

export function initLanguage(): void {
  document.querySelectorAll<HTMLButtonElement>('[data-lang]').forEach((b) =>
    b.addEventListener('click', () => setLang(b.dataset.lang as Lang)),
  );
  $<HTMLButtonElement>('tour-lang').addEventListener('click', () => setLang(lang() === 'ca' ? 'en' : 'ca'));
  window.addEventListener('keydown', (e) => {
    if (tourActive() && (e.key === 'l' || e.key === 'L')) setLang(lang() === 'ca' ? 'en' : 'ca');
  });

  /** Re-render every piece of text in the new language. */
  onLangChange(() => {
    applyStatic();
    renderLangButtons();
    renderStatus();
    renderLayerControls();
    renderOverlayOptions();
    if (app.overlay) applyOverlay().catch(showError); // bins carry formatted numbers
    else showLegend(null, []);
    refreshMuniPanel();
    refreshTourText();
    markHoverDirty(); // refresh the hover line
    renderAttributionNow();
  });
  applyStatic();
  renderLangButtons();
}
