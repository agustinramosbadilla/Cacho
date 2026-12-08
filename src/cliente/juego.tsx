import { useEffect, useState } from 'preact/hooks';
import { NOMBRE_PINTA, PINTAS, type Pinta } from '../motor';
import type { EstadoSalaPublico, MsgCliente } from '../compartido/protocolo';
import { Dado } from './componentes';
import { nombrePinta } from './util';

type E = EstadoSalaPublico;
type P = NonNullable<E['partida']>;

// ---------- Mesa con 6 asientos ----------

export function Mesa({ e, restante, onAsiento }: { e: E; restante: number | null; onAsiento: (i: number) => void }) {
  const p = e.partida;
  const enCurso = !!p && p.fase !== 'terminada';
  const base = e.yo.asiento ?? 0; // mi asiento queda abajo
  const dadosDe = (id: string) => p?.jugadores.find((j) => j.id === id)?.dados;

  return (
    <div class="mesa">
      <div class="pano">
        <Centro e={e} restante={restante} />
      </div>
      {e.asientos.map((a, i) => {
        const k = (i - base + 6) % 6;
        const ang = ((90 + 60 * k) * Math.PI) / 180;
        const pos = { left: `${50 + 41 * Math.cos(ang)}%`, top: `${50 + 40 * Math.sin(ang)}%` };
        const juega = !!(a && p?.jugadores.some((j) => j.id === a.id));
        const n = a && juega ? dadosDe(a.id) : undefined;
        const visibles = a && p ? p.dadosVisibles[a.id] : undefined;
        const clase = [
          'asiento',
          !a && 'vacio',
          a && p?.fase === 'apostando' && p.turno === a.id && 'turno',
          a?.ausente && 'ausente',
          juega && n === 0 && 'eliminado',
          e.yo.asiento === i && 'mio',
        ].filter(Boolean).join(' ');
        return (
          <button class={clase} style={pos} onClick={() => onAsiento(i)}>
            {a ? (
              <>
                <span class="apodo">{e.anfitrion === i && <span class="corona">👑</span>}{a.apodo}</span>
                <span class="cuenta">
                  {juega ? (n === 0 ? 'eliminado' : <><Dado v={null} t={14} clase="mini" /> {n}</>) : enCurso ? 'mirando' : 'listo'}
                </span>
                {visibles && e.yo.id !== a.id && (
                  <span class="visibles">{visibles.map((v) => <Dado v={v} t={15} />)}</span>
                )}
                {a.ausente && <span class="estado">{a.conectado ? 'fuera · auto' : 'sin conexión'}</span>}
              </>
            ) : (
              <span class="libre">{enCurso ? 'vacío' : e.yo.asiento === null ? 'Sentarse' : 'libre'}</span>
            )}
          </button>
        );
      })}
    </div>
  );
}

function Centro({ e, restante }: { e: E; restante: number | null }) {
  const p = e.partida;
  if (!p || p.fase === 'terminada') {
    const n = e.asientos.filter(Boolean).length;
    return (
      <div class="centro">
        <div class="codigo">{e.codigo}</div>
        <div class="peq">{n}/6 sentados{e.espectadores ? ` · ${e.espectadores} mirando` : ''}</div>
      </div>
    );
  }
  const quien = (id: string) => e.nombres[id] ?? '?';
  return (
    <div class="centro">
      <div class="peq">Ronda {p.ronda}{p.obligado && <span class="obligado"> · OBLIGADO</span>}</div>
      {p.apuesta ? (
        <div class="apuesta">
          <span class="num">{p.apuesta.cantidad}</span>
          <span class="por">×</span>
          <Dado v={p.apuesta.pinta} t={40} />
        </div>
      ) : (
        <div class="apuesta vacia">Abre {quien(p.turno)}</div>
      )}
      {p.apuesta && <div class="peq">de {quien(p.apuesta.jugador)}</div>}
      <div class="peq">{p.totalDados} dados en la mesa</div>
      {restante !== null && p.fase === 'apostando' && (
        <div class={`reloj ${restante <= 10 ? 'urgente' : ''}`}>
          {e.plazo?.tipo === 'auto' ? `Juega auto en ${restante}s` : `${restante}s`}
        </div>
      )}
    </div>
  );
}

// ---------- Historial de la ronda ----------

export function Historial({ e }: { e: E }) {
  const h = e.partida?.historial ?? [];
  if (!h.length) return null;
  return (
    <div class="historial">
      {h.map((a, i) => (
        <span class={`chip ${i === h.length - 1 ? 'ultima' : ''}`}>
          {e.nombres[a.jugador]}: {nombrePinta(a.cantidad, a.pinta)}
        </span>
      ))}
    </div>
  );
}

// ---------- Mis dados ----------

export function MisDados({ e }: { e: E }) {
  const p = e.partida!;
  const id = e.yo.id;
  const n = p.jugadores.find((j) => j.id === id)?.dados ?? 0;
  if (!id || !n) return null;
  const mios = p.dadosVisibles[id];
  return (
    <div class="mis-dados">
      {mios ? mios.map((v) => <Dado v={v} t={48} />) : Array.from({ length: n }, () => <Dado v={null} t={48} />)}
      {!mios && <span class="peq">{p.obligado && p.config.obligadoVision === 'abierto' ? 'Obligado abierto: no ves los tuyos' : 'Obligado cerrado: no ves tus dados'}</span>}
    </div>
  );
}

// ---------- Controles de apuesta ----------

export function Controles({ e, enviar, avisar }: { e: E; enviar: (m: MsgCliente) => void; avisar: (s: string) => void }) {
  const p = e.partida!;
  const yo = p.yo; // solo viene si es mi turno
  const [pinta, setPinta] = useState<Pinta>(2);
  const [cant, setCant] = useState(1);

  // Al llegar mi turno: propone la mínima legal con la pinta actual (o la primera legal).
  useEffect(() => {
    if (!yo) return;
    const legales = PINTAS.filter((x) => yo.minimos[x] !== null);
    const pi = p.apuesta && yo.minimos[p.apuesta.pinta] !== null ? p.apuesta.pinta : legales.find((x) => x !== 1) ?? legales[0];
    if (pi) { setPinta(pi); setCant(yo.minimos[pi]!); }
  }, [p.version, !!yo]);

  const sinSubida = !!yo && PINTAS.every((x) => yo.minimos[x] === null);
  const min = yo?.minimos[pinta] ?? null;
  const puedeApostar = !!yo && min !== null && cant >= min && cant <= p.totalDados;
  const accion = (a: Extract<MsgCliente, { t: 'accion' }>['accion']) => enviar({ t: 'accion', version: p.version, accion: a });
  const turnoDe = e.nombres[p.turno];

  return (
    <div class={`controles ${yo ? 'activo' : ''}`}>
      <div class="estado-turno">{yo ? '¡Tu turno!' : `Turno de ${turnoDe}`}</div>
      <div class="selector">
        <button class="paso" disabled={!yo || min === null || cant - 1 < min} onClick={() => setCant(cant - 1)}>–</button>
        <span class="cant">{cant}</span>
        <button class="paso" disabled={!yo || cant + 1 > p.totalDados} onClick={() => setCant(cant + 1)}>+</button>
      </div>
      <div class="pintas">
        {PINTAS.map((x) => {
          const m = yo?.minimos[x] ?? null;
          return (
            <button
              class={`pinta ${pinta === x ? 'sel' : ''}`} disabled={!yo || m === null}
              onClick={() => { setPinta(x); setCant(Math.max(m!, x === 1 && pinta !== 1 ? m! : cant)); }}
            >
              <Dado v={x} t={34} />
              <span>{NOMBRE_PINTA[x][0]}</span>
            </button>
          );
        })}
      </div>
      <div class="acciones">
        <button class="btn primario" disabled={!puedeApostar} onClick={() => accion({ tipo: 'apostar', cantidad: cant, pinta })}>
          {!yo ? 'Apostar' : sinSubida ? 'No se puede subir: duda o calza' : `Apostar ${nombrePinta(cant, pinta)}`}
        </button>
        <div class="fila">
          <button class={`btn dudo ${yo?.errorDudar ? 'apagado' : ''}`} disabled={!yo}
            onClick={() => (yo!.errorDudar ? avisar(yo!.errorDudar) : accion({ tipo: 'dudar' }))}>DUDO</button>
          {p.config.calzar !== 'desactivado' && (
            <button class={`btn calzo ${yo?.errorCalzar ? 'apagado' : ''}`} disabled={!yo}
              onClick={() => (yo!.errorCalzar ? avisar(yo!.errorCalzar) : accion({ tipo: 'calzar' }))}>CALZO</button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- Revelación ----------

export function Revelacion({ e, restante }: { e: E; restante: number | null }) {
  const p = e.partida!, r = p.resolucion!;
  const n = (id: string) => e.nombres[id] ?? '?';
  const cuenta = (x: number) => x === r.apuesta.pinta || (r.comodin && r.apuesta.pinta !== 1 && x === 1);
  const ap = nombrePinta(r.apuesta.cantidad, r.apuesta.pinta);
  const verbo = r.tipo === 'dudar' ? 'dudó' : 'calzó';
  let veredicto: string;
  if (r.tipo === 'dudar') veredicto = `${n(r.afectado)} pierde un dado`;
  else if (r.acierto) veredicto = r.delta === 1 ? `¡Exacto! ${n(r.afectado)} recupera un dado` : '¡Exacto! (ya tenía el máximo)';
  else veredicto = `No era exacto: ${n(r.afectado)} pierde un dado`;
  if (r.eliminado) veredicto += ' y queda eliminado';

  return (
    <div class="revelacion">
      <div class="rev-titulo">{n(r.actor)} {verbo} {ap}</div>
      <div class="rev-conteo">
        Había <b>{r.real}</b> {r.comodin && r.apuesta.pinta !== 1 ? '(con ases)' : ''}
      </div>
      <div class="rev-mesa">
        {Object.entries(r.dados).map(([id, ds]) => (
          <div class={`rev-jug ${id === r.afectado ? 'afectado' : ''}`}>
            <span class="rev-nombre">{n(id)}</span>
            <span>{ds.map((v) => <Dado v={v} t={30} clase={cuenta(v) ? 'cuenta' : 'apaga'} />)}</span>
          </div>
        ))}
      </div>
      <div class={`rev-veredicto ${r.acierto && r.tipo === 'calzar' ? 'bueno' : ''}`}>{veredicto}</div>
      {p.fase === 'revelando' && restante !== null && <div class="peq">Siguiente ronda en {restante}s…</div>}
    </div>
  );
}
