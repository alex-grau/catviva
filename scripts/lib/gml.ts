// Streaming GML reader: emits each <gml:featureMember> child as a small
// element tree, so large files (hundreds of MB) never sit fully in memory.
import { createReadStream } from 'node:fs';
import { SaxesParser } from 'saxes';
import { fail } from './common.ts';

export interface El {
  name: string; // qualified name, e.g. "hy-p:StandingWater"
  attrs: Record<string, string>;
  children: El[];
  text: string;
}

const local = (q: string) => q.slice(q.indexOf(':') + 1);

/** First descendant (depth-first) whose local name matches. */
export function find(el: El, localName: string): El | undefined {
  for (const c of el.children) {
    if (local(c.name) === localName) return c;
    const d = find(c, localName);
    if (d) return d;
  }
  return undefined;
}

export function findAll(el: El, localName: string, out: El[] = []): El[] {
  for (const c of el.children) {
    if (local(c.name) === localName) out.push(c);
    findAll(c, localName, out);
  }
  return out;
}

export const textOf = (el: El | undefined) => (el ? el.text.trim() : '');

/**
 * Parse a gml:posList in EPSG:4258 (axis order lat, lon) into [lon, lat] pairs.
 * EPSG:4258 (ETRS89) is treated as WGS84: the difference is < 1 m here.
 */
export function posListLonLat(el: El): number[][] {
  const dim = Number(el.attrs.srsDimension ?? '2');
  const n = el.text.trim().split(/\s+/).map(Number);
  if (n.some((v) => !Number.isFinite(v)) || n.length % dim) fail('malformed gml:posList');
  const out: number[][] = [];
  for (let i = 0; i < n.length; i += dim) out.push([n[i + 1], n[i]]);
  return out;
}

/** Check that the srsName of a geometry is EPSG:4258; fail loudly otherwise. */
export function assert4258(geom: El): void {
  const srs = geom.attrs.srsName ?? '';
  if (!/EPSG\/0\/4258$/.test(srs)) fail(`unexpected CRS "${srs}" (expected EPSG:4258)`);
}

export async function readFeatures(path: string, onFeature: (f: El) => void): Promise<number> {
  const parser = new SaxesParser({ xmlns: false });
  const stack: El[] = [];
  let inMember = 0;
  let count = 0;
  parser.on('opentag', (tag) => {
    if (tag.name === 'gml:featureMember' || tag.name === 'wfs:member') { inMember = stack.length + 1; }
    const el: El = { name: tag.name, attrs: tag.attributes as Record<string, string>, children: [], text: '' };
    if (inMember && stack.length >= inMember) stack[stack.length - 1].children.push(el);
    stack.push(el);
  });
  parser.on('text', (t) => { if (inMember && stack.length) stack[stack.length - 1].text += t; });
  parser.on('closetag', () => {
    const el = stack.pop()!;
    if (inMember && stack.length === inMember) { onFeature(el); count++; }
    if (inMember && stack.length === inMember - 1) inMember = 0;
  });
  parser.on('error', (e) => fail(`XML error in ${path}: ${e.message}`));
  for await (const chunk of createReadStream(path, { encoding: 'utf8' })) parser.write(chunk as string);
  parser.close();
  return count;
}
