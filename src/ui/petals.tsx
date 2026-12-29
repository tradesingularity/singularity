'use client';
import { Roses, type Bed } from './roses';
const TERMS: Bed[] = [{ in: 'terms', how: 'marble', kind: 'rose', x: 0.9, y: 0.36, s: 1.5, rx: 1.02, ry: 1, rz: -0.12, dim: 0.8, phone: { x: 0.95, y: 0.2, s: 0.8, dim: 0.6 } }, { in: 'terms', how: 'marble', kind: 'silk', x: 0.5, y: 0.6, z: -7, s: 1.7, rz: 0.1, dim: 0.35 }];
export const TermsRoses = () => <Roses beds={TERMS} />;
const LOST: Bed[] = [{ in: 'falls', how: 'marble', kind: 'petal', x: 0.72, y: 0.5, s: 2.1, rx: 0.9, dim: 1, phone: { x: 0.66, s: 1.4 } }];
/** One petal that falls, over and over. */
export const Falls = () => <><Roses beds={LOST} /><i className="falls" data-bed="falls" aria-hidden="true" /></>;
