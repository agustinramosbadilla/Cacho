import { useEffect, useRef, useState } from 'preact/hooks';
import { CONFIG_DEFAULT, type Config } from '../motor';
import type { EstadoSalaPublico, MsgCliente } from '../compartido/protocolo';
import { guardado } from './util';

type Opcion<K extends keyof Config> = { k: K; titulo: string; opciones: [Config[K], string][] };
const REGLAS: Opcion<keyof Config>[] = [
  { k: 'dadosIniciales', titulo: 'Dados iniciales', opciones: [[3, '3'], [4, '4'], [5, '5'], [6, '6']] },
  { k: 'sentido', titulo: 'Sentido de turnos', opciones: [['eligeAbridor', 'Lo elige quien abre'], ['horario', 'Horario'], ['antihorario', 'Antihorario']] },
  { k: 'pasoAses', titulo: 'Pasar a ases', opciones: [['mitadArriba', 'Mitad hacia arriba'], ['mitadAbajoMas1', 'Mitad hacia abajo + 1']] },
  { k: 'abrirEnAses', titulo: 'Abrir la ronda en ases', opciones: [[false, 'No'], [true, 'Sí']] },
  { k: 'calzar', titulo: 'Calzar', opciones: [['restringido', 'Con mitad de dados o 1 dado'], ['libre', 'Siempre'], ['desactivado', 'No']] },
  { k: 'obligado', titulo: 'Obligado', opciones: [[true, 'Sí'], [false, 'No']] },
  { k: 'obligadoVision', titulo: 'Obligado: qué se ve', opciones: [['elige', 'Lo elige el obligado'], ['abierto', 'Abierto'], ['cerrado', 'Cerrado']] },
  { k: 'asesComodinObligado', titulo: 'Ases en obligado', opciones: [[false, 'No son comodines'], [true, 'Son comodines']] },
  { k: 'tiempoTurno', titulo: 'Tiempo de turno', opciones: [[0, 'Sin límite'], [30, '30 s'], [60, '60 s'], [90, '90 s']] },
  { k: 'alVencer', titulo: 'Al vencer el turno', opciones: [['auto', 'Abre mínima o duda'], ['saltar', 'Salta al siguiente']] },
  { k: 'reservaAsiento', titulo: 'Reserva de asiento', opciones: [[60, '60 s'], [90, '90 s'], [180, '180 s']] },
];

const iguales = (a: Config, b: Config) => REGLAS.every(({ k }) => a[k] === b[k]);

/** Reglas: editables (chips) para el anfitrión fuera de partida; solo lectura para el resto. */
export function Reglas({ config, editar }: { config: Config; editar?: (c: Partial<Config>) => void }) {
  return (
    <div class="reglas">
      {REGLAS.filter(({ k }) => config.obligado || !['obligadoVision', 'asesComodinObligado'].includes(k)).map(({ k, titulo, opciones }) => (
        <div class="regla">
          <div class="regla-tit">{titulo}</div>
          {editar ? (
            <div class="chips">
              {opciones.map(([v, txt]) => (
                <button class={`chip-op ${config[k] === v ? 'sel' : ''}`} onClick={() => editar({ [k]: v })}>{txt}</button>
              ))}
            </div>
          ) : (
            <div class="regla-val">{opciones.find(([v]) => v === config[k])?.[1]}</div>
          )}
        </div>
      ))}
      <p class="peq nota">
        Pintas: as (1, comodín), tonto, tren, cuadra, quina, sexto. Salir de ases: el doble + 1.
        Pasar: con 5 dados, una vez por ronda; es verdadero con todos iguales, todos distintos o full.
        Si lo dudan se revela la mesa. Obligado abierto: ves todos menos los tuyos; cerrado: solo el obligado ve su dado.
        Si un jugador se va de la app, juega automático a los 10 s.
      </p>
    </div>
  );
}

export function Lobby({ e, enviar }: { e: EstadoSalaPublico; enviar: (m: MsgCliente) => void }) {
  const [apodo, setApodo] = useState(guardado.get('apodo', ''));
  const sentados = e.asientos.filter(Boolean).length;
  const host = e.yo.anfitrion;
  const recordado = useRef(false);

  // El anfitrión recupera su última configuración (una vez por sala, si la sala está en default).
  useEffect(() => {
    if (!host || recordado.current) return;
    recordado.current = true;
    const ultima = guardado.get<Config | null>('config', null);
    if (ultima && iguales(e.config, CONFIG_DEFAULT) && !iguales(ultima, CONFIG_DEFAULT)) enviar({ t: 'config', config: ultima });
  }, [host]);

  const editar = (c: Partial<Config>) => {
    guardado.set('config', { ...e.config, ...c });
    enviar({ t: 'config', config: c });
  };
  const cambiarApodo = (v: string) => { setApodo(v); guardado.set('apodo', v); };

  return (
    <div class="lobby">
      <label class="campo">
        <span>Tu apodo</span>
        <input value={apodo} maxLength={16} placeholder="Ej: Pato" onInput={(x) => cambiarApodo((x.target as HTMLInputElement).value)}
          onBlur={() => e.yo.asiento !== null && apodo.trim() && enviar({ t: 'sentarse', asiento: e.yo.asiento, apodo })} />
      </label>
      <p class="peq">
        {e.yo.asiento === null ? 'Toca un asiento libre de la mesa para sentarte.' : 'Para cambiarte, toca otro asiento libre.'}
        {host && ' Como anfitrión: toca un asiento libre para agregar un bot, o a un jugador para sacarlo.'}
      </p>
      {e.yo.asiento !== null && <button class="btn enlace" onClick={() => enviar({ t: 'pararse' })}>Levantarme de la mesa</button>}

      {host ? (
        <button class="btn primario grande" disabled={sentados < 3} onClick={() => enviar({ t: 'iniciar' })}>
          {sentados < 3 ? `Faltan ${3 - sentados} jugador${3 - sentados > 1 ? 'es' : ''}` : e.partida ? 'Revancha' : `Iniciar partida (${sentados})`}
        </button>
      ) : (
        <p class="espera">Esperando que el anfitrión {e.partida ? 'pida la revancha' : 'inicie la partida'}…</p>
      )}

      <h3>Reglas {host ? '(tú decides)' : ''}</h3>
      <Reglas config={e.config} editar={host ? editar : undefined} />
    </div>
  );
}
