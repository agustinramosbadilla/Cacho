// Bots con 4 niveles. Solo usan lo que ese asiento puede ver (dadosVisiblesPara): no hacen trampa.
import { jugadaAutomatica } from './auto';
import {
  type Accion, type Partida, type Pinta, type Sentido, PINTAS, contar, dadosEnMesa, eligeSentido,
  errorCalzar, errorDudar, errorPasar, esComodin, esperandoModo, jugadaPaso, minimosPorPinta, apuestaMinima,
} from './partida';
import type { Rng } from './rng';
import { dadosVisiblesPara } from './vista';

export const NIVELES_BOT = ['facil', 'normal', 'dificil', 'experto'] as const;
export type NivelBot = (typeof NIVELES_BOT)[number];
export const NOMBRE_NIVEL: Record<NivelBot, string> = { facil: 'Fácil', normal: 'Normal', dificil: 'Difícil', experto: 'Experto' };

const PROB_PASO_REAL = (6 + 720 + 300) / 7776; // iguales + distintas + full con 5 dados ≈ 13 %

/** P(X ≥ k) con X ~ Binomial(n, q). */
export function probAlMenos(n: number, q: number, k: number): number {
  if (k <= 0) return 1;
  if (k > n) return 0;
  let p = 0, c = 1; // c = C(n, i)
  for (let i = 0; i <= n; i++) {
    if (i >= k) p += c * q ** i * (1 - q) ** (n - i);
    c = (c * (n - i)) / (i + 1);
  }
  return p;
}
/** P(X = k) con X ~ Binomial(n, q). */
export function probExacta(n: number, q: number, k: number): number {
  if (k < 0 || k > n) return 0;
  let c = 1;
  for (let i = 0; i < k; i++) c = (c * (n - i)) / (i + 1);
  return c * q ** k * (1 - q) ** (n - k);
}

const azar = <T>(rng: Rng, xs: T[]) => xs[rng(xs.length)];
const prob = (rng: Rng, p: number) => rng(1000) < p * 1000;

function conSentido(p: Partida, a: Accion, rng: Rng): Accion {
  if (a.tipo === 'apostar' && eligeSentido(p)) return { ...a, sentido: azar<Sentido>(rng, ['horario', 'antihorario']) };
  return a;
}

export function jugadaBot(p: Partida, id: string, nivel: NivelBot, rng: Rng): Accion {
  if (esperandoModo(p)) return { tipo: 'modoObligado', modo: nivel === 'facil' ? azar(rng, ['abierto', 'cerrado'] as const) : 'abierto' };
  const a =
    nivel === 'facil' ? facil(p, id, rng)
    : nivel === 'normal' ? jugadaAutomatica(p, id)
    : calculador(p, id, rng, nivel === 'experto');
  return conSentido(p, a, rng);
}

// ---------- Fácil: casi al azar ----------

function facil(p: Partida, id: string, rng: Rng): Accion {
  const mios = dadosVisiblesPara(p, id)[id];
  if (mios && jugadaPaso(mios) && !errorPasar(p, id) && prob(rng, 0.5)) return { tipo: 'pasar' };
  const m = minimosPorPinta(p);
  const legales = PINTAS.filter((x) => m[x] !== null && (p.apuesta || x !== 1));
  if (p.apuesta && !errorDudar(p, id) && (prob(rng, p.paso ? 0.5 : 0.3) || !legales.length)) return { tipo: 'dudar' };
  if (!legales.length) return apuestaMinima(p) ?? { tipo: 'dudar' };
  const pinta = azar(rng, legales);
  const extra = p.apuesta ? (prob(rng, 0.2) ? 1 : 0) : rng(Math.max(1, Math.round(dadosEnMesa(p) / 6)));
  return { tipo: 'apostar', pinta, cantidad: Math.min(dadosEnMesa(p), m[pinta]! + extra) };
}

// ---------- Difícil / Experto: probabilidades ----------

function calculador(p: Partida, id: string, rng: Rng, experto: boolean): Accion {
  const visibles = dadosVisiblesPara(p, id);
  const conocidos = Object.values(visibles).reduce((s, a) => s + a.length, 0);
  const n = dadosEnMesa(p) - conocidos; // dados que no veo
  const comodin = esComodin(p);
  const q = (pi: Pinta) => (pi === 1 || !comodin ? 1 / 6 : 1 / 3);
  // Experto: cada apuesta ajena a una pinta sugiere ~0,5 dados extra de esa pinta (tope 2).
  const senal = (pi: Pinta) =>
    !experto ? 0 : Math.min(2, 0.5 * p.historial.filter((h) => !h.paso && h.jugador !== id && h.pinta === pi).length);
  const faltan = (pi: Pinta, cant: number) => Math.round(cant - contar(visibles, pi, comodin) - senal(pi));
  const pVerdad = (pi: Pinta, cant: number) => probAlMenos(n, q(pi), faltan(pi, cant));

  const mios = visibles[id];
  const puedePasar = !errorPasar(p, id);
  if (mios && jugadaPaso(mios) && puedePasar) return { tipo: 'pasar' };

  // Mejor subida legal: la de mayor probabilidad de ser verdad.
  const m = minimosPorPinta(p);
  let mejor: { pinta: Pinta; cantidad: number; pv: number } | null = null;
  for (const pi of PINTAS) {
    if (m[pi] === null || (!p.apuesta && pi === 1 && !p.obligado && !p.config.abrirEnAses)) continue;
    const pv = pVerdad(pi, m[pi]!);
    if (!mejor || pv > mejor.pv) mejor = { pinta: pi, cantidad: m[pi]!, pv };
  }

  if (!p.apuesta) {
    if (!mejor) return apuestaMinima(p)!;
    // Abre con la cantidad más alta que siga siendo probable (≥ 60 %).
    let pinta = mejor.pinta;
    if (experto && prob(rng, 0.2)) pinta = azar(rng, PINTAS.filter((x) => x !== 1 && m[x] !== null)) ?? pinta; // farol
    let cant = m[pinta]!;
    while (cant + 1 <= dadosEnMesa(p) && pVerdad(pinta, cant + 1) >= 0.6) cant++;
    return { tipo: 'apostar', pinta, cantidad: cant };
  }

  const subir = mejor ? mejor.pv : -1;
  if (p.paso) {
    // Un paso es real ~13 % de las veces; el experto confía algo más si quien pasó viene apostando fuerte.
    const pReal = experto ? Math.min(0.5, PROB_PASO_REAL * 2) : PROB_PASO_REAL;
    return 1 - pReal >= subir || !mejor ? { tipo: 'dudar' } : { tipo: 'apostar', pinta: mejor.pinta, cantidad: mejor.cantidad };
  }

  const ap = p.apuesta;
  const puedeDudar = !errorDudar(p, id);
  const dudarOk = puedeDudar ? 1 - pVerdad(ap.pinta, ap.cantidad) : -1;
  const calzarOk = !errorCalzar(p, id) ? probExacta(n, q(ap.pinta), faltan(ap.pinta, ap.cantidad)) : -1;

  // Experto: si todo se ve mal, pasa de farol (si aún puede).
  if (experto && puedePasar && Math.max(dudarOk, subir) < 0.45 && prob(rng, 0.6)) return { tipo: 'pasar' };
  // Calzar arriesga lo mismo y puede devolver un dado: solo si es claramente lo mejor.
  if (calzarOk > 0.4 && calzarOk >= Math.max(dudarOk, subir)) return { tipo: 'calzar' };
  if (dudarOk >= subir && puedeDudar) return { tipo: 'dudar' };
  if (mejor) return { tipo: 'apostar', pinta: mejor.pinta, cantidad: mejor.cantidad };
  return { tipo: 'dudar' };
}
