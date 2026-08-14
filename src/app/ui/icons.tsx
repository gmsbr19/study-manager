/**
 * Ícones do protótipo — mesmos traçados, mesmo strokeWidth 2, mesmas pontas arredondadas.
 * Inline por decisão: uma biblioteca inteira para doze glifos seria peso sem retorno.
 */
import React from 'react';

type Part = [string, Record<string, string | number>];

const PATHS: Record<string, Part[]> = {
  list: [
    ['line', { x1: 8, x2: 21, y1: 6, y2: 6 }],
    ['line', { x1: 8, x2: 21, y1: 12, y2: 12 }],
    ['line', { x1: 8, x2: 21, y1: 18, y2: 18 }],
    ['line', { x1: 3, x2: 3.01, y1: 6, y2: 6 }],
    ['line', { x1: 3, x2: 3.01, y1: 12, y2: 12 }],
    ['line', { x1: 3, x2: 3.01, y1: 18, y2: 18 }],
  ],
  grid: [
    ['rect', { width: 7, height: 7, x: 3, y: 3, rx: 1 }],
    ['rect', { width: 7, height: 7, x: 14, y: 3, rx: 1 }],
    ['rect', { width: 7, height: 7, x: 14, y: 14, rx: 1 }],
    ['rect', { width: 7, height: 7, x: 3, y: 14, rx: 1 }],
  ],
  calendar: [
    ['path', { d: 'M8 2v4' }],
    ['path', { d: 'M16 2v4' }],
    ['rect', { width: 18, height: 18, x: 3, y: 4, rx: 2 }],
    ['path', { d: 'M3 10h18' }],
  ],
  search: [
    ['circle', { cx: 11, cy: 11, r: 8 }],
    ['path', { d: 'm21 21-4.3-4.3' }],
  ],
  plus: [
    ['path', { d: 'M5 12h14' }],
    ['path', { d: 'M12 5v14' }],
  ],
  chevrons: [
    ['path', { d: 'm6 17 5-5-5-5' }],
    ['path', { d: 'm13 17 5-5-5-5' }],
  ],
  trash: [
    ['path', { d: 'M3 6h18' }],
    ['path', { d: 'M19 6v14c0 1.1-.9 2-2 2H7c-1.1 0-2-.9-2-2V6' }],
    ['path', { d: 'M8 6V4c0-1.1.9-2 2-2h4c1.1 0 2 .9 2 2v2' }],
    ['line', { x1: 10, x2: 10, y1: 11, y2: 17 }],
    ['line', { x1: 14, x2: 14, y1: 11, y2: 17 }],
  ],
  target: [
    ['circle', { cx: 12, cy: 12, r: 10 }],
    ['circle', { cx: 12, cy: 12, r: 6 }],
    ['circle', { cx: 12, cy: 12, r: 2 }],
  ],
  chevL: [['path', { d: 'm15 18-6-6 6-6' }]],
  chevR: [['path', { d: 'm9 18 6-6-6-6' }]],
  chevDown: [['path', { d: 'm6 9 6 6 6-6' }]],
  timeline: [
    ['rect', { x: 3, y: 5, width: 9, height: 4, rx: 1 }],
    ['rect', { x: 8, y: 11, width: 12, height: 4, rx: 1 }],
    ['rect', { x: 5, y: 17, width: 7, height: 4, rx: 1 }],
  ],
  archive: [
    ['rect', { width: 20, height: 5, x: 2, y: 3, rx: 1 }],
    ['path', { d: 'M4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8' }],
    ['path', { d: 'M10 12h4' }],
  ],
  info: [
    ['circle', { cx: 12, cy: 12, r: 10 }],
    ['path', { d: 'M12 16v-4' }],
    ['path', { d: 'M12 8h.01' }],
  ],
};

export type IconName = keyof typeof PATHS;

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ display: 'block', flex: 'none' }}
      aria-hidden="true"
    >
      {PATHS[name].map((p, i) => React.createElement(p[0], { key: i, ...p[1] }))}
    </svg>
  );
}
