// Motor de reglas del Cacho. Módulo puro: sin red ni estado global.
// Todas las funciones públicas que cambian el estado devuelven una copia nueva.
import type { Config } from './config';
import type { Rng } from './rng';

export type Pinta = 1 | 2 | 3 | 4 | 5 | 6;
export const PINTAS: Pinta[] = [1, 2, 3, 4, 5, 6];
export const NOMBRE_PINTA: Record<Pinta, [singular: string, plural: string]> = {
  1: ['as', 'ases'],
  2: ['tonto', 'tontos'],
  3: ['tren', 'trenes'],
  4: ['cuadra', 'cuadras'],
  5: ['quina', 'quinas'],
  6: ['sexto', 'sextos'],
};

export interface Apuesta { cantidad: number; pinta: Pinta; jugador: string }
export interface Jugador { id: string; asiento: number; dados: number; obligadoUsado: boolean }
export type Accion =
  | { tipo: 'apostar'; cantidad: number; pinta: Pinta }
  | { tipo: 'dudar' }
  | { tipo: 'calzar' };

export interface Resolucion {
  tipo: 'dudar' | 'calzar';
  actor: string;
  apuesta: Apuesta;
  dados: Record<string, number[]>; // todos los dados de la ronda (públicos tras revelar)
  comodin: boolean; // si los ases contaron como comodín
  real: number;
  acierto: boolean; // dudar: el que dudó tenía razón; calzar: era exacto
  afectado: string; // quien gana o pierde el dado
  delta: -1 | 0 | 1; // 0 = calzó bien pero ya tenía el máximo
  eliminado: boolean;
}

export interface Partida {
  config: Config;
  jugadores: Jugador[]; // ordenados por asiento; incluye eliminados (dados = 0)
  totalInicial: number;
  ronda: number;
  fase: 'apostando' | 'revelando' | 'terminada';
  dados: Record<string, number[]>;
  abridor: string;
  turno: string;
  apuesta: Apuesta | null;
  historial: Apuesta[];
  obligado: string | null; // id del obligado si la ronda es obligada
  proximo: { abridor: string; obligado: string | null } | null;
  resolucion: Resolucion | null;
  ganador: string | null;
  version: number; // sube con cada cambio: sirve para idempotencia
}

export class ErrorJuego extends Error {}

// ---------- consultas ----------

export const activos = (p: Partida) => p.jugadores.filter((j) => j.dados > 0);
export const dadosEnMesa = (p: Partida) => p.jugadores.reduce((s, j) => s + j.dados, 0);
export const esComodin = (p: Partida) => !p.obligado || p.config.asesComodinObligado;

export function jugador(p: Partida, id: string): Jugador {
  const j = p.jugadores.find((x) => x.id === id);
  if (!j) throw new ErrorJuego('Jugador no encontrado');
  return j;
}

/** Siguiente jugador con dados en el sentido de juego (salta asientos vacíos y eliminados). */
export function siguienteActivo(p: Partida, desde: string): string {
  const n = p.jugadores.length;
  const i = p.jugadores.findIndex((j) => j.id === desde);
  const d = p.config.sentido === 'horario' ? 1 : -1;
  for (let k = 1; k <= n; k++) {
    const j = p.jugadores[(i + d * k + n * k) % n];
    if (j.dados > 0) return j.id;
  }
  throw new ErrorJuego('No quedan jugadores activos');
}

export function contar(dados: Record<string, number[]>, pinta: Pinta, comodin: boolean): number {
  let n = 0;
  for (const arr of Object.values(dados))
    for (const x of arr) if (x === pinta || (comodin && pinta !== 1 && x === 1)) n++;
  return n;
}

export function minimoParaAses(cantidad: number, c: Config): number {
  return c.pasoAses === 'mitadArriba' ? Math.ceil(cantidad / 2) : Math.floor(cantidad / 2) + 1;
}

/** null si la apuesta es legal; si no, el motivo en español. */
export function errorApuesta(p: Partida, cantidad: number, pinta: Pinta): string | null {
  const total = dadosEnMesa(p);
  if (!PINTAS.includes(pinta)) return 'Pinta inválida';
  if (!Number.isInteger(cantidad) || cantidad < 1) return 'Cantidad inválida';
  if (cantidad > total) return `No puedes apostar más dados de los que hay en la mesa (${total})`;
  const prev = p.apuesta;
  if (!prev) {
    if (pinta === 1 && !p.obligado && !p.config.abrirEnAses) return 'No se puede abrir la ronda en ases';
    return null;
  }
  if (p.obligado) {
    if (pinta !== prev.pinta) return 'En ronda obligada no se puede cambiar la pinta';
    return cantidad > prev.cantidad ? null : 'En ronda obligada solo se sube la cantidad';
  }
  if (prev.pinta === 1) {
    if (pinta === 1) return cantidad > prev.cantidad ? null : 'En ases solo se puede subir la cantidad';
    const min = prev.cantidad * 2 + 1;
    return cantidad >= min ? null : `Para salir de ases necesitas al menos ${min}`;
  }
  if (pinta === 1) {
    const min = minimoParaAses(prev.cantidad, p.config);
    return cantidad >= min ? null : `Para pasar a ases necesitas al menos ${min}`;
  }
  if (cantidad > prev.cantidad || (cantidad === prev.cantidad && pinta > prev.pinta)) return null;
  return 'Debes subir: más cantidad, o la misma cantidad con una pinta mayor';
}

/** Cantidad mínima legal para cada pinta (null = esa pinta no se puede apostar). */
export function minimosPorPinta(p: Partida): Record<Pinta, number | null> {
  const total = dadosEnMesa(p);
  const r = {} as Record<Pinta, number | null>;
  for (const pi of PINTAS) {
    r[pi] = null;
    for (let c = 1; c <= total; c++) if (!errorApuesta(p, c, pi)) { r[pi] = c; break; }
  }
  return r;
}

const hayAlzaLegal = (p: Partida) => Object.values(minimosPorPinta(p)).some((v) => v !== null);

export function errorDudar(p: Partida, actor: string): string | null {
  if (!p.apuesta) return 'La primera jugada de la ronda debe ser una apuesta';
  // Solo pasa si los demás saltaron su turno: puede dudarse a sí mismo únicamente si no puede subir.
  if (p.apuesta.jugador === actor && hayAlzaLegal(p)) return 'No puedes dudar tu propia apuesta';
  return null;
}

export function minimoParaCalzar(p: Partida): number {
  return Math.floor(p.totalInicial / 2);
}

export function errorCalzar(p: Partida, actor: string): string | null {
  const c = p.config.calzar;
  if (c === 'desactivado') return 'Calzar está desactivado';
  if (!p.apuesta) return 'La primera jugada de la ronda debe ser una apuesta';
  if (p.apuesta.jugador === actor) return 'No puedes calzar tu propia apuesta';
  if (c === 'restringido') {
    const min = minimoParaCalzar(p);
    if (dadosEnMesa(p) < min && jugador(p, actor).dados !== 1)
      return `Solo se puede calzar con al menos ${min} dados en la mesa, o si te queda 1 dado`;
  }
  return null;
}

// ---------- transiciones ----------

function iniciarRonda(p: Partida, abridor: string, obligado: string | null, rng: Rng) {
  p.ronda++;
  p.fase = 'apostando';
  p.abridor = p.turno = abridor;
  p.apuesta = null;
  p.historial = [];
  p.obligado = obligado;
  p.proximo = null;
  p.resolucion = null;
  p.dados = {};
  for (const j of activos(p))
    p.dados[j.id] = Array.from({ length: j.dados }, () => rng(6) + 1).sort((a, b) => a - b);
}

export function crearPartida(
  config: Config,
  participantes: { id: string; asiento: number }[],
  rng: Rng,
): Partida {
  if (participantes.length < 2 || participantes.length > 6) throw new ErrorJuego('Se necesitan entre 2 y 6 jugadores');
  const jugadores = [...participantes]
    .sort((a, b) => a.asiento - b.asiento)
    .map((x) => ({ id: x.id, asiento: x.asiento, dados: config.dadosIniciales, obligadoUsado: false }));
  const p: Partida = {
    config, jugadores,
    totalInicial: jugadores.length * config.dadosIniciales,
    ronda: 0, fase: 'apostando', dados: {}, abridor: '', turno: '',
    apuesta: null, historial: [], obligado: null, proximo: null,
    resolucion: null, ganador: null, version: 0,
  };
  iniciarRonda(p, jugadores[rng(jugadores.length)].id, null, rng);
  return p;
}

function resolver(p: Partida, tipo: 'dudar' | 'calzar', actor: string) {
  const ap = p.apuesta!;
  const comodin = esComodin(p);
  const real = contar(p.dados, ap.pinta, comodin);
  let afectado: string, delta: -1 | 0 | 1, acierto: boolean;
  if (tipo === 'dudar') {
    acierto = real < ap.cantidad;
    afectado = acierto ? ap.jugador : actor;
    delta = -1;
  } else {
    acierto = real === ap.cantidad;
    afectado = actor;
    delta = acierto ? (jugador(p, actor).dados < p.config.dadosIniciales ? 1 : 0) : -1;
  }
  const j = jugador(p, afectado);
  j.dados += delta;
  const quedan = activos(p);

  let obligado: string | null = null;
  if (p.config.obligado && delta === -1 && j.dados === 1 && !j.obligadoUsado && quedan.length > 2) {
    obligado = j.id;
    j.obligadoUsado = true;
  }
  p.resolucion = { tipo, actor, apuesta: ap, dados: p.dados, comodin, real, acierto, afectado, delta, eliminado: j.dados === 0 };
  if (quedan.length <= 1) {
    p.fase = 'terminada';
    p.ganador = quedan[0]?.id ?? null;
  } else {
    p.fase = 'revelando';
    p.proximo = { abridor: j.dados > 0 ? j.id : siguienteActivo(p, j.id), obligado };
  }
}

/** Aplica la acción del jugador de turno. Lanza ErrorJuego si no es legal. */
export function aplicarAccion(p0: Partida, actor: string, a: Accion): Partida {
  if (p0.fase !== 'apostando') throw new ErrorJuego('La ronda no está en juego');
  if (p0.turno !== actor) throw new ErrorJuego('No es tu turno');
  const p = structuredClone(p0);
  let e: string | null;
  switch (a?.tipo) {
    case 'apostar':
      if ((e = errorApuesta(p, a.cantidad, a.pinta))) throw new ErrorJuego(e);
      p.apuesta = { cantidad: a.cantidad, pinta: a.pinta, jugador: actor };
      p.historial.push({ ...p.apuesta });
      p.turno = siguienteActivo(p, actor);
      break;
    case 'dudar':
      if ((e = errorDudar(p, actor))) throw new ErrorJuego(e);
      resolver(p, 'dudar', actor);
      break;
    case 'calzar':
      if ((e = errorCalzar(p, actor))) throw new ErrorJuego(e);
      resolver(p, 'calzar', actor);
      break;
    default:
      throw new ErrorJuego('Acción inválida');
  }
  p.version++;
  return p;
}

/** Termina la revelación y lanza los dados de la ronda siguiente. */
export function siguienteRonda(p0: Partida, rng: Rng): Partida {
  if (p0.fase !== 'revelando' || !p0.proximo) throw new ErrorJuego('No hay ronda que iniciar');
  const p = structuredClone(p0);
  let { abridor, obligado } = p.proximo!;
  if (jugador(p, abridor).dados === 0) abridor = siguienteActivo(p, abridor);
  if (obligado && (jugador(p, obligado).dados === 0 || activos(p).length <= 2)) obligado = null;
  iniciarRonda(p, abridor, obligado, rng);
  p.version++;
  return p;
}

/** Saca a un jugador (expulsión o desconexión prolongada). Si la ronda estaba en juego, se anula y se relanza. */
export function eliminarJugador(p0: Partida, id: string, rng: Rng): Partida {
  if (p0.fase === 'terminada' || jugador(p0, id).dados === 0) return p0;
  const p = structuredClone(p0);
  jugador(p, id).dados = 0;
  const quedan = activos(p);
  if (quedan.length <= 1) {
    p.fase = 'terminada';
    p.ganador = quedan[0]?.id ?? null;
  } else if (p.fase === 'revelando') {
    const prox = p.proximo!;
    if (prox.abridor === id) prox.abridor = siguienteActivo(p, id);
    if (prox.obligado === id || quedan.length <= 2) prox.obligado = null;
  } else {
    const abridor = p.abridor === id ? siguienteActivo(p, id) : p.abridor;
    const obligado = p.obligado && p.obligado !== id && quedan.length > 2 ? p.obligado : null;
    iniciarRonda(p, abridor, obligado, rng);
  }
  p.version++;
  return p;
}

/** Apuesta legal más baja (prefiere no-ases). */
export function apuestaMinima(p: Partida): Accion | null {
  const m = minimosPorPinta(p);
  let mejor: { cantidad: number; pinta: Pinta } | null = null;
  for (const pi of [2, 3, 4, 5, 6, 1] as Pinta[]) {
    const c = m[pi];
    if (c !== null && (!mejor || c < mejor.cantidad)) mejor = { cantidad: c, pinta: pi };
  }
  return mejor && { tipo: 'apostar', ...mejor };
}

/** Qué hacer cuando vence el tiempo de turno. null = saltar al siguiente. */
export function accionPorTiempo(p: Partida): Accion | null {
  if (p.config.alVencer === 'saltar') return null;
  if (p.apuesta && !errorDudar(p, p.turno)) return { tipo: 'dudar' };
  return apuestaMinima(p);
}

export function saltarTurno(p0: Partida): Partida {
  if (p0.fase !== 'apostando') throw new ErrorJuego('La ronda no está en juego');
  const p = structuredClone(p0);
  p.turno = siguienteActivo(p, p.turno);
  if (!p.apuesta) p.abridor = p.turno;
  p.version++;
  return p;
}
