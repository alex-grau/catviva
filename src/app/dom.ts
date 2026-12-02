// Shared DOM helpers and the few elements several modules need.

export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

// Compact layout: narrow screens, or short ones (landscape phones). Keep in
// step with the media query in style.css.
export const compactQuery = window.matchMedia('(max-width: 767px), (max-height: 500px)');
export const isCompact = (): boolean => compactQuery.matches;

export const exagInput = $<HTMLInputElement>('exag');
/** Current vertical exaggeration chosen in the panel. */
export const exaggeration = (): number => Number(exagInput.value);
