// Lo que cada cliente puede ver. ÚNICO punto por donde salen dados hacia la red.
import {
  type Partida, type Pinta, dadosEnMesa, eligeSentido, errorCalzar, errorDudar, errorPasar, esperandoModo,
  minimosPorPinta, siguienteActivo,
} from './partida';

/** Dados que `id` puede ver mientras se apuesta. null = espectador. */
export function dadosVisiblesPara(p: Partida, id: string | null): Record<string, number[]> {
  if (p.fase !== 'apostando') return {}; // en revelación los dados van en `resolucion`
  if (!id || !p.dados[id]) return {}; // espectadores y eliminados no ven nada
  if (!p.obligado) return { [id]: p.dados[id] };
  if (!p.obligadoModo) return {}; // el obligado aún no elige: nadie ve nada
  if (p.obligadoModo === 'abierto') {
    const r: Record<string, number[]> = {};
    for (const [k, v] of Object.entries(p.dados)) if (k !== id) r[k] = v;
    return r;
  }
  return id === p.obligado ? { [id]: p.dados[id] } : {}; // cerrado
}

export function vistaPara(p: Partida, id: string | null) {
  const jugando = !!id && p.fase === 'apostando' && !!p.dados[id];
  const esTurno = jugando && p.turno === id;
  return {
    fase: p.fase,
    ronda: p.ronda,
    version: p.version,
    config: p.config,
    totalInicial: p.totalInicial,
    jugadores: p.jugadores.map((j) => ({ id: j.id, asiento: j.asiento, dados: j.dados })),
    totalDados: dadosEnMesa(p),
    turno: p.turno,
    abridor: p.abridor,
    sentido: p.sentido,
    obligadoModo: p.obligadoModo,
    paso: p.paso,
    apuesta: p.apuesta,
    historial: p.historial,
    obligado: p.obligado,
    dadosVisibles: dadosVisiblesPara(p, id),
    resolucion: p.resolucion,
    ganador: p.ganador,
    yo: esTurno
      ? {
          eligeModo: esperandoModo(p),
          // si elige el sentido: a quién le tocaría en cada caso
          sentidos: eligeSentido(p)
            ? { horario: siguienteActivo(p, id!, 'horario'), antihorario: siguienteActivo(p, id!, 'antihorario') }
            : null,
          minimos: minimosPorPinta(p) as Record<Pinta, number | null>,
          errorDudar: errorDudar(p, id!),
          errorCalzar: errorCalzar(p, id!),
          errorPasar: errorPasar(p, id!),
        }
      : null,
  };
}
export type Vista = ReturnType<typeof vistaPara>;
