import { NOMBRE_PINTA, type Pinta } from '../motor';

export const guardado = {
  get<T>(k: string, def: T): T {
    try { const v = localStorage.getItem('cacho.' + k); return v === null ? def : (JSON.parse(v) as T); } catch { return def; }
  },
  set(k: string, v: unknown) {
    try { localStorage.setItem('cacho.' + k, JSON.stringify(v)); } catch { /* modo privado */ }
  },
};

/** Token de este dispositivo: identifica al jugador para reconectarse. Nunca se comparte. */
export function miToken(): string {
  let t = guardado.get<string | null>('token', null);
  if (!t) {
    t = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
    guardado.set('token', t);
  }
  return t;
}

export const nombrePinta = (c: number, p: Pinta) => `${c} ${NOMBRE_PINTA[p][c === 1 ? 0 : 1]}`;
