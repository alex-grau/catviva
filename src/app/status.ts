// The status line at the bottom of the panel (loading / hex count / errors).
import { $ } from './dom.ts';
import { t, fmt } from '../i18n.ts';

const statusEl = $<HTMLElement>('status');
let hexCount = 0;

export function showLoading(): void {
  statusEl.textContent = t('loading');
}

export function setHexCount(n: number): void {
  hexCount = n;
  renderStatus();
}

export function renderStatus(): void {
  statusEl.textContent = hexCount ? t('hexCount', { n: fmt(hexCount, 0) }) : t('loading');
}

export function showError(err: unknown): void {
  console.error(err);
  statusEl.textContent = `Error: ${err instanceof Error ? err.message : String(err)}`;
}
