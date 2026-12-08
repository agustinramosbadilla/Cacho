import { describe, expect, it } from 'vitest';
import {
  CONFIG_DEFAULT, type Config, OPCIONES, type Partida, activos, aplicarAccion, crearPartida,
  dadosEnMesa, jugadaAutomatica, rngSemilla, siguienteRonda, vistaPara,
} from '../src/motor';

function configAzar(r: (n: number) => number): Config {
  const c = {} as Record<string, unknown>;
  for (const [k, v] of Object.entries(OPCIONES)) c[k] = v[r(v.length)];
  return c as Config;
}

function simular(n: number, semilla: number, config: Config) {
  const r = rngSemilla(semilla);
  const asientos = [0, 1, 2, 3, 4, 5].sort(() => r(2) - 0.5).slice(0, n);
  let p: Partida = crearPartida(config, asientos.map((a, i) => ({ id: `j${i}`, asiento: a })), r);
  let pasos = 0, rondas = 0, obligadas = 0;
  while (p.fase !== 'terminada') {
    if (++pasos > 5000) throw new Error('partida sin fin');
    if (p.fase === 'revelando') { p = siguienteRonda(p, r); continue; }
    if (p.apuesta === null) { rondas++; if (p.obligado) obligadas++; }
    const antes = dadosEnMesa(p);
    expect(Object.values(p.dados).flat().length).toBe(antes);
    // Ningún jugador ve dados ajenos fuera de la ronda obligada abierta.
    if (!p.obligado) for (const j of activos(p)) expect(Object.keys(vistaPara(p, j.id).dadosVisibles)).toEqual([j.id]);
    p = aplicarAccion(p, p.turno, jugadaAutomatica(p, p.turno)); // lanza si la jugada es ilegal
    if (p.resolucion) expect(Math.abs(dadosEnMesa(p) - antes)).toBeLessThanOrEqual(1);
    for (const j of p.jugadores) expect(j.dados).toBeLessThanOrEqual(config.dadosIniciales);
  }
  expect(activos(p).map((j) => j.id)).toEqual([p.ganador]);
  return { rondas, obligadas };
}

describe('simulación de partidas completas', () => {
  it('3 jugadores, config default', () => {
    const { rondas, obligadas } = simular(3, 42, CONFIG_DEFAULT);
    expect(rondas).toBeGreaterThanOrEqual(10); // 15 dados − 1 ganador ≥ 10 rondas
    expect(obligadas).toBeGreaterThan(0);
  });
  it('6 jugadores, config default', () => {
    expect(simular(6, 7, CONFIG_DEFAULT).rondas).toBeGreaterThanOrEqual(25);
  });
  it('300 partidas con configuraciones y mesas al azar terminan sin jugadas ilegales', () => {
    const r = rngSemilla(99);
    for (let s = 0; s < 300; s++) simular(3 + r(4), s, configAzar(r));
  });
});
