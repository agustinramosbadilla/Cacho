// Motor de reglas del Cacho. Módulo puro: sin red ni estado global.
// Todas las funciones públicas que cambian el estado devuelven una copia nueva.
import type { Config } from './config';
import type { Rng } from './rng';

export type Pinta = 1 | 2 | 3 | 4 | 5 | 6;
export type Sentido = 'horario' | 'antihorario';
export type ModoObligado = 'abierto' | 'cerrado';
export const PINTAS: Pinta[] = [1, 2, 3, 4, 5, 6];
export const NOMBRE_PINTA: Record<Pinta, [singular: string, plural: string]> = {
  1: ['as', 'ases'],
  2: ['tonto', 'tontos'],
  3: ['tren', 'trenes'],
  4: ['cuadra', 'cuadras'],
  5: ['quina', 'quinas'],
  6: ['sexto', 'sextos'],
};
export const DADOS_PARA_PASAR = 5;

export interface Apuesta { cantidad: number; pinta: Pinta; jugador: string }
/** Entrada del historial: una apuesta, o un paso (que no cambia la apuesta vigente). */
export interface Jugada extends Apuesta { paso?: true }
export interface Jugador { id: string; asiento: number; dados: number; obligadoUsado: boolean }
export type Accion =
  | { tipo: 'apostar'; cantidad: number; pinta: Pinta; sentido?: Sentido }
  | { tipo: 'dudar' }
  | { tipo: 'calzar' }
  | { tipo: 'pasar' }
  | { tipo: 'modoObligado'; modo: ModoObligado };

export type JugadaPaso = 'iguales' | 'distintas' | 'full';

export interface Resolucion {
  tipo: 'dudar' | 'calzar' | 'paso';
  actor: string; // quien dudó / calzó / dudó el paso
  apuesta: Apuesta;
  dados: Record<string, number[]>; // todos los dados de la ronda (públicos tras revelar)
  comodin: boolean;
  real: number; // dados que cuentan para la apuesta
  acierto: boolean; // dudar: el que dudó tenía razón; calzar: era exacto; paso: el paso era falso
  afectado: string; // quien gana o pierde el dado
  delta: -1 | 0 | 1;
  eliminado: boolean;
  pasador?: string; // solo en 'paso'
  jugadaPaso?: JugadaPaso | null; // qué tenía quien pasó (null = nada)
}

export interface Partida {
  config: Config;
  jugadores: Jugador[]; // ordenados por asiento; incluye eliminados (dados = 0)
  totalInicial: number;
  ronda: number;
  fase: 'apostando' | 'revelando' | 'terminada';
  dados: Record<string, number[]>;
  sentido: Sentido; // sentido de la ronda actual
  abridor: string;
  turno: string;
  apuesta: Apuesta | null;
  historial: Jugada[];
  obligado: string | null; // id del obligado si la ronda es obligada
  obligadoModo: ModoObligado | null; // null = el obligado aún no elige
  paso: string | null; // quien acaba de pasar (el siguiente puede dudar el paso)
  pases: string[]; // quienes ya pasaron esta ronda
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
export const eligeSentido = (p: Partida) => !p.apuesta && p.config.sentido === 'eligeAbridor';
export const esperandoModo = (p: Partida) => !!p.obligado && p.obligadoModo === null;

export function jugador(p: Partida, id: string): Jugador {
  const j = p.jugadores.find((x) => x.id === id);
  if (!j) throw new ErrorJuego('Jugador no encontrado');
  return j;
}

/** Siguiente jugador con dados en el sentido de juego (salta asientos vacíos y eliminados). */
export function siguienteActivo(p: Partida, desde: string, sentido: Sentido = p.sentido): string {
  const n = p.jugadores.length;
  const i = p.jugadores.findIndex((j) => j.id === desde);
  const d = sentido === 'horario' ? 1 : -1;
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

/** Jugada que hace verdadero un paso (los ases no son comodín aquí). */
export function jugadaPaso(dados: number[]): JugadaPaso | null {
  if (dados.length !== DADOS_PARA_PASAR) return null;
  const veces = Object.values(dados.reduce<Record<number, number>>((m, x) => ((m[x] = (m[x] ?? 0) + 1), m), {})).sort();
  if (veces.length === 1) return 'iguales';
  if (veces.length === 5) return 'distintas';
  if (veces.length === 2 && veces[0] === 2 && veces[1] === 3) return 'full';
  return null;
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
  if (p.paso) return null; // se duda el paso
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
  if (p.paso) return 'Después de un paso solo puedes dudar el paso, subir o pasar';
  if (p.apuesta.jugador === actor) return 'No puedes calzar tu propia apuesta';
  if (c === 'restringido') {
    const min = minimoParaCalzar(p);
    if (dadosEnMesa(p) < min && jugador(p, actor).dados !== 1)
      return `Solo se puede calzar con al menos ${min} dados en la mesa, o si te queda 1 dado`;
  }
  return null;
}

export function errorPasar(p: Partida, actor: string): string | null {
  if (!p.apuesta) return 'La primera jugada de la ronda debe ser una apuesta';
  if (jugador(p, actor).dados !== DADOS_PARA_PASAR) return `Solo puedes pasar si tienes ${DADOS_PARA_PASAR} dados`;
  if (p.pases.includes(actor)) return 'Ya pasaste en esta ronda';
  return null;
}

// ---------- transiciones ----------

function iniciarRonda(p: Partida, abridor: string, obligado: string | null, rng: Rng) {
  const c = p.config;
  p.ronda++;
  p.fase = 'apostando';
  if (c.sentido !== 'eligeAbridor') p.sentido = c.sentido; // si lo elige quien abre, se mantiene hasta que elija
  p.abridor = p.turno = abridor;
  p.apuesta = null;
  p.historial = [];
  p.obligado = obligado;
  p.obligadoModo = obligado ? (c.obligadoVision === 'elige' ? null : c.obligadoVision) : null;
  p.paso = null;
  p.pases = [];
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
    ronda: 0, fase: 'apostando', dados: {}, sentido: 'horario', abridor: '', turno: '',
    apuesta: null, historial: [], obligado: null, obligadoModo: null, paso: null, pases: [],
    proximo: null, resolucion: null, ganador: null, version: 0,
  };
  iniciarRonda(p, jugadores[rng(jugadores.length)].id, null, rng);
  return p;
}

/** Aplica el resultado de una ronda (un dado menos o más) y prepara la siguiente. */
function cerrarRonda(p: Partida, r: Omit<Resolucion, 'apuesta' | 'dados' | 'eliminado'>) {
  const j = jugador(p, r.afectado);
  j.dados += r.delta;
  const quedan = activos(p);
  let obligado: string | null = null;
  if (p.config.obligado && r.delta === -1 && j.dados === 1 && !j.obligadoUsado && quedan.length > 2) {
    obligado = j.id;
    j.obligadoUsado = true;
  }
  p.resolucion = { ...r, apuesta: p.apuesta!, dados: p.dados, eliminado: j.dados === 0 };
  if (quedan.length <= 1) {
    p.fase = 'terminada';
    p.ganador = quedan[0]?.id ?? null;
  } else {
    p.fase = 'revelando';
    p.proximo = { abridor: j.dados > 0 ? j.id : siguienteActivo(p, j.id), obligado };
  }
}

function resolver(p: Partida, tipo: 'dudar' | 'calzar', actor: string) {
  const ap = p.apuesta!;
  const comodin = esComodin(p);
  const real = contar(p.dados, ap.pinta, comodin);
  if (tipo === 'dudar') {
    const acierto = real < ap.cantidad;
    cerrarRonda(p, { tipo, actor, comodin, real, acierto, afectado: acierto ? ap.jugador : actor, delta: -1 });
  } else {
    const acierto = real === ap.cantidad;
    const delta = acierto ? (jugador(p, actor).dados < p.config.dadosIniciales ? 1 : 0) : -1;
    cerrarRonda(p, { tipo, actor, comodin, real, acierto, afectado: actor, delta });
  }
}

function resolverPaso(p: Partida, actor: string) {
  const pasador = p.paso!;
  const jp = jugadaPaso(p.dados[pasador]);
  cerrarRonda(p, {
    tipo: 'paso', actor, pasador, jugadaPaso: jp,
    comodin: esComodin(p), real: contar(p.dados, p.apuesta!.pinta, esComodin(p)),
    acierto: !jp, afectado: jp ? actor : pasador, delta: -1,
  });
}

/** Aplica la acción del jugador de turno. Lanza ErrorJuego si no es legal. */
export function aplicarAccion(p0: Partida, actor: string, a: Accion): Partida {
  if (p0.fase !== 'apostando') throw new ErrorJuego('La ronda no está en juego');
  if (p0.turno !== actor) throw new ErrorJuego('No es tu turno');
  if (esperandoModo(p0) && a?.tipo !== 'modoObligado') throw new ErrorJuego('Primero elige si el obligado es abierto o cerrado');
  const p = structuredClone(p0);
  let e: string | null;
  switch (a?.tipo) {
    case 'modoObligado':
      if (!esperandoModo(p) || p.obligado !== actor) throw new ErrorJuego('No te corresponde elegir el modo');
      if (a.modo !== 'abierto' && a.modo !== 'cerrado') throw new ErrorJuego('Modo inválido');
      p.obligadoModo = a.modo;
      break;
    case 'apostar':
      if ((e = errorApuesta(p, a.cantidad, a.pinta))) throw new ErrorJuego(e);
      if (eligeSentido(p) && (a.sentido === 'horario' || a.sentido === 'antihorario')) p.sentido = a.sentido;
      p.apuesta = { cantidad: a.cantidad, pinta: a.pinta, jugador: actor };
      p.historial.push({ ...p.apuesta });
      p.paso = null;
      p.turno = siguienteActivo(p, actor);
      break;
    case 'pasar':
      if ((e = errorPasar(p, actor))) throw new ErrorJuego(e);
      p.pases.push(actor);
      p.paso = actor;
      p.historial.push({ ...p.apuesta!, jugador: actor, paso: true });
      p.turno = siguienteActivo(p, actor);
      break;
    case 'dudar':
      if ((e = errorDudar(p, actor))) throw new ErrorJuego(e);
      if (p.paso) resolverPaso(p, actor);
      else resolver(p, 'dudar', actor);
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

/** Saca a un jugador (expulsión). Si la ronda estaba en juego, se anula y se relanza. */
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
  if (esperandoModo(p)) return { tipo: 'modoObligado', modo: 'cerrado' };
  if (p.config.alVencer === 'saltar') return null;
  if (p.apuesta && !errorDudar(p, p.turno)) return { tipo: 'dudar' };
  return apuestaMinima(p);
}

export function saltarTurno(p0: Partida): Partida {
  if (p0.fase !== 'apostando') throw new ErrorJuego('La ronda no está en juego');
  const p = structuredClone(p0);
  p.turno = siguienteActivo(p, p.turno);
  p.paso = null; // el paso solo lo puede dudar el siguiente inmediato
  if (!p.apuesta) p.abridor = p.turno;
  p.version++;
  return p;
}
