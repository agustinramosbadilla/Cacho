import type { ComponentChildren } from 'preact';

const PIPS: Record<number, [number, number][]> = {
  1: [[50, 50]],
  2: [[28, 28], [72, 72]],
  3: [[28, 28], [50, 50], [72, 72]],
  4: [[28, 28], [72, 28], [28, 72], [72, 72]],
  5: [[28, 28], [72, 28], [50, 50], [28, 72], [72, 72]],
  6: [[28, 24], [72, 24], [28, 50], [72, 50], [28, 76], [72, 76]],
};

/** Dado dibujado en SVG. v = null → dado oculto. */
export function Dado({ v, t = 36, clase = '' }: { v: number | null; t?: number; clase?: string }) {
  return (
    <svg class={`dado ${clase}`} width={t} height={t} viewBox="0 0 100 100" aria-label={v ? `dado ${v}` : 'dado oculto'}>
      <rect x="4" y="4" width="92" height="92" rx="20" class="dado-cara" />
      {v
        ? PIPS[v].map(([x, y]) => <circle cx={x} cy={y} r={v === 1 ? 15 : 9.5} class={v === 1 ? 'pip as' : 'pip'} />)
        : <text x="50" y="68" text-anchor="middle" font-size="50" class="pip-q">?</text>}
    </svg>
  );
}

export function Modal({ titulo, cerrar, children }: { titulo: string; cerrar?: () => void; children: ComponentChildren }) {
  return (
    <div class="velo" onClick={cerrar}>
      <div class="modal" onClick={(e) => e.stopPropagation()}>
        <div class="modal-cab">
          <h2>{titulo}</h2>
          {cerrar && <button class="x" onClick={cerrar} aria-label="Cerrar">✕</button>}
        </div>
        {children}
      </div>
    </div>
  );
}
