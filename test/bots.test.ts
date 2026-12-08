import { describe, expect, it } from 'vitest';
import {
  CONFIG_DEFAULT, type NivelBot, NIVELES_BOT, type Partida, aplicarAccion, crearPartida, jugadaBot,
  probAlMenos, probExacta, rngSemilla, siguienteRonda,
} from '../src/motor';

function partida(niveles: NivelBot[], semilla: number) {
  const r = rngSemilla(semilla);
  let p: Partida = crearPartida(CONFIG_DEFAULT, niveles.map((_, i) => ({ id: `${niveles[i]}${i}`, asiento: i })), r);
  for (let pasos = 0; p.fase !== 'terminada'; pasos++) {
    if (pasos > 5000) throw new Error('partida sin fin');
    if (p.fase === 'revelando') { p = siguienteRonda(p, r); continue; }
    const id = p.turno;
    p = aplicarAccion(p, id, jugadaBot(p, id, id.replace(/\d+$/, '') as NivelBot, r)); // lanza si es ilegal
  }
  return p.ganador!.replace(/\d+$/, '') as NivelBot;
}

describe('bots', () => {
  it('probabilidades binomiales', () => {
    expect(probAlMenos(10, 1 / 3, 0)).toBe(1);
    expect(probAlMenos(3, 0.5, 2)).toBeCloseTo(0.5);
    expect(probExacta(2, 0.5, 1)).toBeCloseTo(0.5);
  });
  it('los 4 niveles juegan partidas completas sin jugadas ilegales (3 a 6 bots)', () => {
    for (let s = 0; s < 80; s++) {
      const n = 3 + (s % 4);
      partida(Array.from({ length: n }, (_, i) => NIVELES_BOT[(s + i) % 4]), s);
    }
  });
  it('a mayor nivel, más victorias (experto > difícil > normal > fácil)', () => {
    const victorias: Record<string, number> = { facil: 0, normal: 0, dificil: 0, experto: 0 };
    for (let s = 0; s < 400; s++) {
      const orden = [...NIVELES_BOT].sort(() => (rngSemilla(s * 7 + 1)(2) ? 1 : -1)); // asientos variados
      victorias[partida(orden, 1000 + s)]++;
    }
    console.log('victorias en 400 partidas:', victorias);
    expect(victorias.experto).toBeGreaterThan(victorias.dificil);
    expect(victorias.dificil).toBeGreaterThan(victorias.normal);
    expect(victorias.normal).toBeGreaterThan(victorias.facil);
  });
});
