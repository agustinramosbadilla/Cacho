import { describe, expect, it } from 'vitest';
import { jugadaPaso } from '../src/motor';
import {
  CONFIG_DEFAULT, type Config, type Partida, type Pinta, ErrorJuego, accionPorTiempo,
  aplicarAccion, crearPartida, eliminarJugador, errorApuesta, jugador, minimosPorPinta,
  normalizarConfig, rngSemilla, saltarTurno, siguienteActivo, siguienteRonda, vistaPara,
} from '../src/motor';

const rng = rngSemilla(1);

/** Mesa armada a mano: dados fijos por jugador; asientos en orden de declaración salvo que se indiquen. */
function mesa(
  dados: Record<string, number[]>,
  opts: { config?: Partial<Config>; turno?: string; asientos?: Record<string, number>; obligado?: string } = {},
): Partida {
  const config = { ...CONFIG_DEFAULT, ...opts.config };
  const ids = Object.keys(dados);
  const p = crearPartida(config, ids.map((id, i) => ({ id, asiento: opts.asientos?.[id] ?? i })), rng);
  for (const j of p.jugadores) j.dados = dados[j.id].length;
  p.dados = Object.fromEntries(Object.entries(dados).filter(([, v]) => v.length));
  p.turno = p.abridor = opts.turno ?? ids[0];
  p.obligado = opts.obligado ?? null;
  return p;
}
const apostar = (p: Partida, quien: string, cantidad: number, pinta: Pinta) =>
  aplicarAccion(p, quien, { tipo: 'apostar', cantidad, pinta });
const dudar = (p: Partida, quien: string) => aplicarAccion(p, quien, { tipo: 'dudar' });
const calzar = (p: Partida, quien: string) => aplicarAccion(p, quien, { tipo: 'calzar' });
const cinco = [2, 3, 4, 5, 6];

describe('configuración', () => {
  it('defaults pedidos', () => {
    expect(CONFIG_DEFAULT).toMatchObject({
      dadosIniciales: 5, sentido: 'eligeAbridor', obligadoVision: 'elige', pasoAses: 'mitadArriba', abrirEnAses: false,
      calzar: 'restringido', obligado: true, asesComodinObligado: false, tiempoTurno: 60,
      alVencer: 'auto', reservaAsiento: 90,
    });
  });
  it('normaliza valores inválidos al default', () => {
    expect(normalizarConfig({ dadosIniciales: 9, sentido: 'antihorario', hack: 1 })).toEqual({
      ...CONFIG_DEFAULT, sentido: 'antihorario',
    });
  });
});

describe('turnos y asientos', () => {
  it('rechaza jugar fuera de turno', () => {
    const p = mesa({ a: cinco, b: cinco, c: cinco });
    expect(() => apostar(p, 'b', 1, 2)).toThrow('No es tu turno');
  });
  it('salta asientos vacíos en sentido horario y antihorario', () => {
    const asientos = { a: 0, b: 2, c: 5 };
    const h = mesa({ a: cinco, b: cinco, c: cinco }, { asientos });
    expect([siguienteActivo(h, 'a'), siguienteActivo(h, 'b'), siguienteActivo(h, 'c')]).toEqual(['b', 'c', 'a']);
    const ah = mesa({ a: cinco, b: cinco, c: cinco }, { asientos, config: { sentido: 'antihorario' } });
    expect([siguienteActivo(ah, 'a'), siguienteActivo(ah, 'c')]).toEqual(['c', 'b']);
  });
  it('salta jugadores eliminados', () => {
    const p = mesa({ a: cinco, b: [], c: cinco });
    expect(siguienteActivo(p, 'a')).toBe('c');
  });
  it('la versión sube con cada acción (idempotencia)', () => {
    const p = mesa({ a: cinco, b: cinco, c: cinco });
    expect(apostar(p, 'a', 2, 3).version).toBe(p.version + 1);
  });
  it('primera partida: abre un jugador al azar y todos tienen sus dados', () => {
    const p = crearPartida(CONFIG_DEFAULT, [{ id: 'x', asiento: 3 }, { id: 'y', asiento: 1 }, { id: 'z', asiento: 4 }], rngSemilla(7));
    expect(['x', 'y', 'z']).toContain(p.turno);
    expect(Object.values(p.dados).map((d) => d.length)).toEqual([5, 5, 5]);
    expect(p.jugadores.map((j) => j.id)).toEqual(['y', 'x', 'z']);
  });
});

describe('subidas', () => {
  const p = apostar(mesa({ a: cinco, b: cinco, c: cinco }), 'a', 4, 3);
  it('mayor cantidad con cualquier pinta', () => {
    expect(errorApuesta(p, 5, 2)).toBeNull();
  });
  it('igual cantidad con pinta mayor', () => {
    expect(errorApuesta(p, 4, 4)).toBeNull();
    expect(errorApuesta(p, 4, 3)).not.toBeNull();
    expect(errorApuesta(p, 4, 2)).not.toBeNull();
  });
  it('menor cantidad no vale', () => expect(errorApuesta(p, 3, 6)).not.toBeNull());
  it('no puede superar los dados de la mesa', () => expect(errorApuesta(p, 16, 6)).toMatch(/15/));
  it('primera jugada solo apuesta', () => {
    const q = mesa({ a: cinco, b: cinco, c: cinco });
    expect(() => dudar(q, 'a')).toThrow('La primera jugada');
    expect(() => calzar(q, 'a')).toThrow('La primera jugada');
  });
});

describe('paso a ases y desde ases', () => {
  const base = mesa({ a: cinco, b: cinco, c: cinco });
  it('mitad redondeada hacia arriba: 7 trenes → 4 ases; 8 → 4', () => {
    const p7 = apostar(base, 'a', 7, 3);
    expect(errorApuesta(p7, 4, 1)).toBeNull();
    expect(errorApuesta(p7, 3, 1)).toMatch(/al menos 4/);
    expect(errorApuesta(apostar(base, 'a', 8, 3), 4, 1)).toBeNull();
  });
  it('mitad hacia abajo + 1: 8 → 5 ases; 7 → 4', () => {
    const b2 = mesa({ a: cinco, b: cinco, c: cinco }, { config: { pasoAses: 'mitadAbajoMas1' } });
    const p8 = apostar(b2, 'a', 8, 3);
    expect(errorApuesta(p8, 4, 1)).toMatch(/al menos 5/);
    expect(errorApuesta(p8, 5, 1)).toBeNull();
    expect(errorApuesta(apostar(b2, 'a', 7, 3), 4, 1)).toBeNull();
  });
  it('salir de ases: 4 ases → 9 de cualquier pinta', () => {
    const p = apostar(apostar(base, 'a', 7, 3), 'b', 4, 1);
    expect(errorApuesta(p, 9, 3)).toBeNull();
    expect(errorApuesta(p, 9, 2)).toBeNull();
    expect(errorApuesta(p, 8, 6)).toMatch(/al menos 9/);
  });
  it('dentro de ases solo sube la cantidad', () => {
    const p = apostar(apostar(base, 'a', 7, 3), 'b', 4, 1);
    expect(errorApuesta(p, 4, 1)).not.toBeNull();
    expect(errorApuesta(p, 5, 1)).toBeNull();
  });
  it('minimosPorPinta refleja las reglas', () => {
    const p = apostar(base, 'a', 7, 3);
    expect(minimosPorPinta(p)).toEqual({ 1: 4, 2: 8, 3: 8, 4: 7, 5: 7, 6: 7 });
  });
});

describe('abrir en ases', () => {
  it('no permitido por defecto', () => {
    expect(() => apostar(mesa({ a: cinco, b: cinco, c: cinco }), 'a', 2, 1)).toThrow('abrir la ronda en ases');
  });
  it('permitido si se configura', () => {
    const p = mesa({ a: cinco, b: cinco, c: cinco }, { config: { abrirEnAses: true } });
    expect(apostar(p, 'a', 2, 1).apuesta).toMatchObject({ cantidad: 2, pinta: 1 });
  });
});

describe('dudar', () => {
  // quinas: a tiene 2 + 1 as, b tiene 1, c tiene 1 as → 3 quinas + 2 ases = 5
  const dados = { a: [1, 5, 5, 2, 3], b: [5, 2, 2, 3, 4], c: [1, 6, 6, 6, 4] };
  it('si hay al menos la cantidad, pierde quien duda (caso exacto)', () => {
    const p = dudar(apostar(mesa(dados), 'a', 5, 5), 'b');
    expect(p.resolucion).toMatchObject({ real: 5, afectado: 'b', delta: -1, acierto: false, comodin: true });
    expect(jugador(p, 'b').dados).toBe(4);
    expect(p.fase).toBe('revelando');
  });
  it('si hay menos, pierde quien apostó', () => {
    const p = dudar(apostar(mesa(dados), 'a', 6, 5), 'b');
    expect(p.resolucion).toMatchObject({ real: 5, afectado: 'a', acierto: true });
    expect(jugador(p, 'a').dados).toBe(4);
  });
  it('apuesta en ases no cuenta doble', () => {
    const p = dudar(apostar(mesa(dados, { config: { abrirEnAses: true } }), 'a', 2, 1), 'b');
    expect(p.resolucion!.real).toBe(2);
  });
  it('no se puede dudar la propia apuesta si se puede subir', () => {
    const p = saltarTurno(saltarTurno(apostar(mesa(dados), 'a', 3, 5)));
    expect(p.turno).toBe('a');
    expect(() => dudar(p, 'a')).toThrow('propia apuesta');
  });
});

describe('calzar', () => {
  const dados = { a: [1, 5, 5, 2, 3], b: [5, 2, 2, 3, 4], c: [1, 6, 6, 6, 4] }; // 5 quinas con ases
  it('desactivado', () => {
    const p = apostar(mesa(dados, { config: { calzar: 'desactivado' } }), 'a', 5, 5);
    expect(() => calzar(p, 'b')).toThrow('desactivado');
  });
  it('acierto: recupera un dado', () => {
    const d2 = { ...dados, b: [5, 2, 2, 3] };
    const p = calzar(apostar(mesa(d2, { config: { calzar: 'libre' } }), 'a', 5, 5), 'b');
    expect(p.resolucion).toMatchObject({ acierto: true, afectado: 'b', delta: 1 });
    expect(jugador(p, 'b').dados).toBe(5);
  });
  it('acierto con el máximo: no pasa del máximo inicial', () => {
    const p = calzar(apostar(mesa(dados, { config: { calzar: 'libre' } }), 'a', 5, 5), 'b');
    expect(p.resolucion!.delta).toBe(0);
    expect(jugador(p, 'b').dados).toBe(5);
  });
  it('fallo: pierde un dado', () => {
    const p = calzar(apostar(mesa(dados, { config: { calzar: 'libre' } }), 'a', 4, 5), 'b');
    expect(p.resolucion).toMatchObject({ acierto: false, afectado: 'b', delta: -1 });
    expect(jugador(p, 'b').dados).toBe(4);
  });
  it('restringido: mitad truncada de los dados iniciales (15 → 7)', () => {
    // 3 jugadores × 5 = 15 iniciales; mínimo floor(15/2) = 7 dados en mesa
    const con7 = mesa({ a: [5, 5, 5], b: [5, 5], c: [2, 2] });
    expect(con7.totalInicial).toBe(15);
    expect(() => calzar(apostar(con7, 'a', 2, 5), 'b')).not.toThrow();
    const con6 = mesa({ a: [5, 5], b: [5, 5], c: [2, 2] });
    expect(() => calzar(apostar(con6, 'a', 2, 5), 'b')).toThrow('al menos 7');
  });
  it('restringido: con 1 dado siempre puede calzar', () => {
    const p = mesa({ a: [5, 5], b: [5], c: [2, 2] });
    expect(() => calzar(apostar(p, 'a', 2, 5), 'b')).not.toThrow();
  });
  it('libre: sin restricción de dados en mesa', () => {
    const p = mesa({ a: [5], b: [5, 5], c: [2] }, { config: { calzar: 'libre' } });
    expect(() => calzar(apostar(p, 'a', 2, 5), 'b')).not.toThrow();
  });
});

describe('quién abre la ronda siguiente', () => {
  const dados = { a: [5, 5], b: [2, 2], c: [3, 3] };
  it('abre quien perdió el dado', () => {
    const p = siguienteRonda(dudar(apostar(mesa(dados), 'a', 3, 5), 'b'), rng);
    expect(p.turno).toBe('a'); // a apostó 3 quinas, hay 2 → pierde a
  });
  it('abre quien calzó (acierte o no)', () => {
    const p = siguienteRonda(calzar(apostar(mesa(dados, { config: { calzar: 'libre' } }), 'a', 2, 5), 'b'), rng);
    expect(p.turno).toBe('b');
  });
  it('si quien perdió queda eliminado, abre el siguiente activo', () => {
    const p = dudar(apostar(mesa({ a: [5, 5], b: [2], c: [3, 3] }), 'a', 2, 5), 'b');
    expect(jugador(p, 'b').dados).toBe(0);
    expect(p.resolucion!.eliminado).toBe(true);
    expect(siguienteRonda(p, rng).turno).toBe('c');
  });
  it('en sentido antihorario el siguiente es el de la izquierda', () => {
    const p = dudar(apostar(mesa({ a: [5, 5], b: [2], c: [3, 3] }, { config: { sentido: 'antihorario' }, turno: 'c' }), 'c', 2, 5), 'b');
    expect(siguienteRonda(p, rng).turno).toBe('a');
  });
});

describe('obligado', () => {
  const llegaA1 = (config: Partial<Config> = {}, dados = { a: [5, 5], b: [2, 2], c: [3, 3] }) =>
    siguienteRonda(dudar(apostar(mesa(dados, { config: { obligadoVision: 'abierto', ...config } }), 'a', 3, 5), 'b'), rng);

  it('activado: al quedar con 1 dado la ronda es obligada y la abre él', () => {
    const p = llegaA1();
    expect(p.obligado).toBe('a');
    expect(p.turno).toBe('a');
    expect(jugador(p, 'a').obligadoUsado).toBe(true);
  });
  it('desactivado: no hay obligado', () => expect(llegaA1({ obligado: false }).obligado).toBeNull());
  it('no hay obligado con 2 jugadores', () => {
    const p = siguienteRonda(dudar(apostar(mesa({ a: [5, 5], b: [2, 2] }), 'a', 3, 5), 'b'), rng);
    expect(p.obligado).toBeNull();
  });
  it('la pinta no cambia, solo sube la cantidad', () => {
    const p = apostar(llegaA1(), 'a', 1, 4);
    expect(() => apostar(p, 'b', 2, 5)).toThrow('no se puede cambiar la pinta');
    expect(() => apostar(p, 'b', 1, 4)).toThrow('solo se sube');
    expect(apostar(p, 'b', 2, 4).apuesta!.cantidad).toBe(2);
  });
  it('en obligado se puede abrir en ases aunque esté prohibido', () => {
    expect(apostar(llegaA1(), 'a', 1, 1).apuesta!.pinta).toBe(1);
  });
  it('solo ocurre una vez por jugador', () => {
    let p = llegaA1({ calzar: 'libre' });
    p.dados = { a: [4], b: [2, 2], c: [3, 3] };
    p = siguienteRonda(calzar(apostar(p, 'a', 2, 2), 'b'), rng); // b calza bien y recupera un dado
    p.turno = p.abridor = 'a';
    p.dados = { a: [4, 4], b: [2, 2, 2], c: [3, 3] };
    jugador(p, 'a').dados = 2;
    p = siguienteRonda(dudar(apostar(p, 'a', 5, 4), 'b'), rng); // a vuelve a 1
    expect(jugador(p, 'a').dados).toBe(1);
    expect(p.obligado).toBeNull();
  });
  it('ases NO comodines en obligado (default)', () => {
    let p = llegaA1();
    p.dados = { a: [4], b: [1, 4], c: [1, 1] };
    p = dudar(apostar(p, 'a', 2, 4), 'b');
    expect(p.resolucion).toMatchObject({ comodin: false, real: 2 });
  });
  it('ases comodines en obligado si se configura', () => {
    let p = llegaA1({ asesComodinObligado: true });
    p.dados = { a: [4], b: [1, 4], c: [1, 1] };
    p = dudar(apostar(p, 'a', 2, 4), 'b');
    expect(p.resolucion).toMatchObject({ comodin: true, real: 5 });
  });
  it('visión abierta: cada uno ve todos los dados menos los propios', () => {
    const p = llegaA1({ obligadoVision: 'abierto' });
    expect(Object.keys(vistaPara(p, 'a').dadosVisibles).sort()).toEqual(['b', 'c']);
    expect(Object.keys(vistaPara(p, 'b').dadosVisibles).sort()).toEqual(['a', 'c']);
    expect(vistaPara(p, null).dadosVisibles).toEqual({});
  });
  it('visión cerrada: solo el obligado ve su dado', () => {
    const p = llegaA1({ obligadoVision: 'cerrado' });
    expect(Object.keys(vistaPara(p, 'a').dadosVisibles)).toEqual(['a']);
    expect(vistaPara(p, 'b').dadosVisibles).toEqual({});
  });
});

describe('eliminación y fin', () => {
  it('con 0 dados queda eliminado y se salta', () => {
    let p = dudar(apostar(mesa({ a: [5, 5], b: [2], c: [3, 3] }), 'a', 2, 5), 'b');
    p = siguienteRonda(p, rng);
    expect(p.dados.b).toBeUndefined();
    p = apostar(p, 'c', 1, 2);
    expect(p.turno).toBe('a');
  });
  it('gana el último con dados', () => {
    const p = dudar(apostar(mesa({ a: [5, 5], b: [2] }), 'a', 2, 5), 'b');
    expect(p.fase).toBe('terminada');
    expect(p.ganador).toBe('a');
  });
  it('expulsión a mitad de ronda: se anula y relanza; abre el mismo', () => {
    const p0 = apostar(mesa({ a: cinco, b: cinco, c: cinco, d: cinco }), 'a', 3, 4);
    const p = eliminarJugador(p0, 'c', rng);
    expect(p.ronda).toBe(p0.ronda + 1);
    expect(p.apuesta).toBeNull();
    expect(p.turno).toBe('a');
    expect(Object.keys(p.dados).sort()).toEqual(['a', 'b', 'd']);
  });
  it('si el expulsado abría, abre el siguiente', () => {
    const p = eliminarJugador(mesa({ a: cinco, b: cinco, c: cinco }), 'a', rng);
    expect(p.turno).toBe('b');
  });
  it('expulsión que deja uno solo termina la partida', () => {
    const p = eliminarJugador(mesa({ a: cinco, b: cinco }), 'a', rng);
    expect(p).toMatchObject({ fase: 'terminada', ganador: 'b' });
  });
});

describe('tiempo de turno', () => {
  it('auto sin apuesta: abre con la mínima legal (1 tonto)', () => {
    expect(accionPorTiempo(mesa({ a: cinco, b: cinco, c: cinco }))).toEqual({ tipo: 'apostar', cantidad: 1, pinta: 2 });
  });
  it('auto con apuesta: duda', () => {
    expect(accionPorTiempo(apostar(mesa({ a: cinco, b: cinco, c: cinco }), 'a', 2, 3))).toEqual({ tipo: 'dudar' });
  });
  it('saltar: pasa al siguiente y mantiene la apuesta', () => {
    const p0 = apostar(mesa({ a: cinco, b: cinco, c: cinco }, { config: { alVencer: 'saltar' } }), 'a', 2, 3);
    expect(accionPorTiempo(p0)).toBeNull();
    const p = saltarTurno(p0);
    expect(p.turno).toBe('c');
    expect(p.apuesta).toMatchObject({ cantidad: 2, pinta: 3, jugador: 'a' });
    expect(() => dudar(p, 'c')).not.toThrow();
  });
});

describe('seguridad de la vista', () => {
  it('nunca incluye dados ajenos antes de la revelación', () => {
    const p = mesa({ a: [1, 1, 1, 1, 1], b: [6, 6, 6, 6, 6], c: [3, 3, 3, 3, 3] });
    const json = JSON.stringify(vistaPara(p, 'a'));
    expect(vistaPara(p, 'a').dadosVisibles).toEqual({ a: [1, 1, 1, 1, 1] });
    expect(json).not.toContain('[6,6,6,6,6]');
    expect(json).not.toContain('[3,3,3,3,3]');
    expect(JSON.stringify(vistaPara(p, null))).not.toMatch(/\[\d(,\d)*\]/);
  });
  it('solo el jugador de turno recibe sus opciones', () => {
    const p = mesa({ a: cinco, b: cinco, c: cinco });
    expect(vistaPara(p, 'a').yo).not.toBeNull();
    expect(vistaPara(p, 'b').yo).toBeNull();
  });
  it('los errores son ErrorJuego (mensajes para el usuario)', () => {
    try { apostar(mesa({ a: cinco, b: cinco }), 'b', 1, 2); } catch (e) { expect(e).toBeInstanceOf(ErrorJuego); }
  });
});

describe('sentido elegido por quien abre', () => {
  it('quien abre elige antihorario y el turno va hacia el otro lado', () => {
    const p = mesa({ a: cinco, b: cinco, c: cinco });
    expect(vistaPara(p, 'a').yo!.sentidos).toEqual({ horario: 'b', antihorario: 'c' });
    const q = aplicarAccion(p, 'a', { tipo: 'apostar', cantidad: 1, pinta: 2, sentido: 'antihorario' });
    expect(q.turno).toBe('c');
    expect(q.sentido).toBe('antihorario');
    expect(vistaPara(q, 'c').yo!.sentidos).toBeNull(); // solo al abrir
  });
  it('el sentido elegido se mantiene en la ronda y decide quién abre si el perdedor queda eliminado', () => {
    let p = mesa({ a: [5, 5], b: [2], c: [3, 3] }, { turno: 'c' });
    p = aplicarAccion(p, 'c', { tipo: 'apostar', cantidad: 2, pinta: 5, sentido: 'antihorario' });
    expect(p.turno).toBe('b');
    p = dudar(p, 'b'); // hay 2 quinas → pierde b y queda eliminado
    expect(siguienteRonda(p, rng).turno).toBe('a'); // siguiente de b en antihorario
  });
  it('con sentido fijo se ignora la elección', () => {
    const p = mesa({ a: cinco, b: cinco, c: cinco }, { config: { sentido: 'horario' } });
    expect(vistaPara(p, 'a').yo!.sentidos).toBeNull();
    expect(aplicarAccion(p, 'a', { tipo: 'apostar', cantidad: 1, pinta: 2, sentido: 'antihorario' }).turno).toBe('b');
  });
});

describe('obligado: el obligado elige abierto o cerrado', () => {
  const llegar = () => siguienteRonda(dudar(apostar(mesa({ a: [5, 5], b: [2, 2], c: [3, 3] }), 'a', 3, 5), 'b'), rng);
  it('mientras no elige nadie ve dados y no se puede apostar', () => {
    const p = llegar();
    expect(p.obligadoModo).toBeNull();
    for (const id of ['a', 'b', 'c']) expect(vistaPara(p, id).dadosVisibles).toEqual({});
    expect(vistaPara(p, 'a').yo!.eligeModo).toBe(true);
    expect(() => apostar(p, 'a', 1, 4)).toThrow('Primero elige');
    expect(() => aplicarAccion(p, 'b', { tipo: 'modoObligado', modo: 'abierto' })).toThrow('No es tu turno');
  });
  it('elige cerrado: solo él ve su dado; elige abierto: todos menos los propios', () => {
    const c = aplicarAccion(llegar(), 'a', { tipo: 'modoObligado', modo: 'cerrado' });
    expect(Object.keys(vistaPara(c, 'a').dadosVisibles)).toEqual(['a']);
    expect(vistaPara(c, 'b').dadosVisibles).toEqual({});
    expect(c.turno).toBe('a');
    const ab = aplicarAccion(llegar(), 'a', { tipo: 'modoObligado', modo: 'abierto' });
    expect(Object.keys(vistaPara(ab, 'a').dadosVisibles).sort()).toEqual(['b', 'c']);
    expect(() => apostar(ab, 'a', 1, 4)).not.toThrow();
  });
  it('si vence el tiempo, se elige cerrado', () => {
    expect(accionPorTiempo(llegar())).toEqual({ tipo: 'modoObligado', modo: 'cerrado' });
  });
});

describe('pasar', () => {
  it('jugadas válidas: todos iguales, todos distintos o full (ases no son comodín)', () => {
    expect(jugadaPaso([3, 3, 3, 3, 3])).toBe('iguales');
    expect(jugadaPaso([1, 2, 3, 4, 6])).toBe('distintas');
    expect(jugadaPaso([2, 2, 5, 5, 5])).toBe('full');
    expect(jugadaPaso([2, 2, 3, 3, 5])).toBeNull();
    expect(jugadaPaso([1, 5, 5, 5, 5])).toBeNull();
    expect(jugadaPaso([4, 4, 4, 4])).toBeNull();
  });
  const pasar = (p: Partida, q: string) => aplicarAccion(p, q, { tipo: 'pasar' });
  it('requisitos: hay apuesta, tiene 5 dados y no ha pasado en la ronda', () => {
    const p = mesa({ a: cinco, b: [2, 2, 3, 3, 4], c: [1, 1, 1, 1] });
    expect(() => pasar(p, 'a')).toThrow('La primera jugada');
    let q = pasar(apostar(p, 'a', 2, 3), 'b'); // se puede pasar sin tener la jugada
    expect(q).toMatchObject({ paso: 'b', turno: 'c' });
    expect(q.historial.at(-1)).toMatchObject({ jugador: 'b', paso: true });
    expect(() => pasar(q, 'c')).toThrow('5 dados');
    q = apostar(apostar(q, 'c', 3, 3), 'a', 4, 3);
    expect(() => pasar(q, 'b')).toThrow('Ya pasaste');
  });
  it('dudar un paso falso: pierde quien pasó y termina la ronda', () => {
    const p = dudar(pasar(apostar(mesa({ a: cinco, b: [2, 2, 3, 3, 4], c: cinco }), 'a', 2, 3), 'b'), 'c');
    expect(p.fase).toBe('revelando');
    expect(p.resolucion).toMatchObject({ tipo: 'paso', pasador: 'b', jugadaPaso: null, acierto: true, afectado: 'b' });
    expect(Object.keys(p.resolucion!.dados).sort()).toEqual(['a', 'b', 'c']); // se revela toda la mesa
    expect(siguienteRonda(p, rng).turno).toBe('b');
  });
  it('dudar un paso verdadero: pierde quien dudó', () => {
    const p = dudar(pasar(apostar(mesa({ a: cinco, b: [6, 6, 2, 2, 2], c: cinco }), 'a', 2, 3), 'b'), 'c');
    expect(p.resolucion).toMatchObject({ jugadaPaso: 'full', acierto: false, afectado: 'c' });
    expect(jugador(p, 'c').dados).toBe(4);
  });
  it('tras un paso: no se puede calzar; se puede subir sobre la última apuesta', () => {
    const p = pasar(apostar(mesa({ a: cinco, b: cinco, c: cinco }, { config: { calzar: 'libre' } }), 'a', 2, 3), 'b');
    expect(() => calzar(p, 'c')).toThrow('Después de un paso');
    expect(() => apostar(p, 'c', 2, 3)).toThrow('Debes subir');
    const q = apostar(p, 'c', 2, 4);
    expect(q.paso).toBeNull();
    expect(dudar(q, 'a').resolucion!.tipo).toBe('dudar'); // ahora se duda la apuesta, no el paso
  });
  it('saltar el turno borra el paso pendiente', () => {
    const p = pasar(apostar(mesa({ a: cinco, b: cinco, c: cinco }, { config: { alVencer: 'saltar' } }), 'a', 2, 3), 'b');
    expect(saltarTurno(p).paso).toBeNull();
  });
});
