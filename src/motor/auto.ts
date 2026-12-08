// Jugada automática para quien se desconecta o sale de la pantalla.
// Heurística simple basada en la esperanza de dados, usando solo lo que ese jugador puede ver.
import {
  type Accion, type Partida, type Pinta, PINTAS, contar, dadosEnMesa, errorDudar, errorPasar, esComodin,
  esperandoModo, jugadaPaso, minimosPorPinta, apuestaMinima,
} from './partida';
import { dadosVisiblesPara } from './vista';

export function jugadaAutomatica(p: Partida, id: string): Accion {
  if (esperandoModo(p)) return { tipo: 'modoObligado', modo: 'cerrado' };
  const visibles = dadosVisiblesPara(p, id);
  const conocidos = Object.values(visibles).reduce((s, a) => s + a.length, 0);
  const desconocidos = dadosEnMesa(p) - conocidos;
  const comodin = esComodin(p);
  const esperado = (pi: Pinta) =>
    contar(visibles, pi, comodin) + desconocidos * (pi === 1 || !comodin ? 1 / 6 : 1 / 3);

  const minimos = minimosPorPinta(p);
  let mejor: { pinta: Pinta; cantidad: number; margen: number } | null = null;
  for (const pi of PINTAS) {
    const c = minimos[pi];
    if (c === null) continue;
    const margen = esperado(pi) - c;
    if (!mejor || margen > mejor.margen) mejor = { pinta: pi, cantidad: c, margen };
  }

  if (!p.apuesta) {
    if (!mejor) return apuestaMinima(p)!;
    const cantidad = Math.max(mejor.cantidad, Math.min(dadosEnMesa(p), Math.round(esperado(mejor.pinta)) - 1));
    return { tipo: 'apostar', cantidad, pinta: mejor.pinta };
  }

  // Con una jugada de paso real (y aún sin pasar), pasar no tiene riesgo.
  const mios = visibles[id];
  if (mios && jugadaPaso(mios) && !errorPasar(p, id)) return { tipo: 'pasar' };
  if (p.paso) return !mejor || mejor.margen < 0 ? { tipo: 'dudar' } : { tipo: 'apostar', cantidad: mejor.cantidad, pinta: mejor.pinta };

  const puedeDudar = !errorDudar(p, id);
  const margenActual = esperado(p.apuesta.pinta) - p.apuesta.cantidad;
  if (puedeDudar && (margenActual < -0.5 || !mejor || mejor.margen < -0.5)) return { tipo: 'dudar' };
  if (mejor) return { tipo: 'apostar', cantidad: mejor.cantidad, pinta: mejor.pinta };
  return { tipo: 'dudar' };
}
