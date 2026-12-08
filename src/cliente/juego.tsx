import { useEffect, useRef, useState } from 'preact/hooks';
import { NOMBRE_NIVEL, NOMBRE_PINTA, PINTAS, type Pinta, type Sentido } from '../motor';
import { EMOTES, type EstadoSalaPublico, type MsgCliente } from '../compartido/protocolo';
import { Dado } from './componentes';
import { nombrePinta } from './util';

type E = EstadoSalaPublico;
type Emotes = Record<number, { e: number; n: number }>;
const NOMBRE_JUGADA = { iguales: 'todos iguales', distintas: 'todos distintos', full: 'full' } as const;

// ---------- Mesa ----------

/** En el lobby se ven los 6 asientos; en partida solo los jugadores, repartidos alrededor. */
export function Mesa({ e, restante, onAsiento, emotes }: { e: E; restante: number | null; onAsiento: (i: number) => void; emotes: Emotes }) {
  const p = e.partida;
  const enCurso = !!p && p.fase !== 'terminada';
  const indices = e.asientos
    .map((_, i) => i)
    .filter((i) => !enCurso || (e.asientos[i] && p!.jugadores.some((j) => j.id === e.asientos[i]!.id)));
  const n = indices.length;
  const base = Math.max(0, indices.indexOf(e.yo.asiento ?? -1)); // mi asiento queda abajo
  const dadosDe = (id: string) => p?.jugadores.find((j) => j.id === id)?.dados;

  return (
    <div class="mesa">
      <div class="pano"><Centro e={e} restante={restante} /></div>
      {indices.map((i, k) => {
        const a = e.asientos[i];
        const ang = ((90 + (360 / n) * ((k - base + n) % n)) * Math.PI) / 180;
        const pos = { left: `${50 + 43 * Math.cos(ang)}%`, top: `${50 + 42 * Math.sin(ang)}%` };
        const juega = !!(a && p?.jugadores.some((j) => j.id === a.id));
        const nd = a && juega ? dadosDe(a.id) : undefined;
        const visibles = a && p ? p.dadosVisibles[a.id] : undefined;
        const clase = [
          'asiento', !a && 'vacio',
          a && p?.fase === 'apostando' && p.turno === a.id && 'turno',
          a?.ausente && 'ausente', juega && nd === 0 && 'eliminado', e.yo.asiento === i && 'mio',
        ].filter(Boolean).join(' ');
        return (
          <button class={clase} style={pos} onClick={() => onAsiento(i)}>
            {emotes[i] && <span class="burbuja" key={emotes[i].n}>{EMOTES[emotes[i].e]}</span>}
            {a ? (
              <>
                <span class="avatar">{a.bot ? '🤖' : a.apodo.slice(0, 1).toUpperCase()}</span>
                <span class="apodo">{e.anfitrion === i && '👑'}{a.apodo}</span>
                <span class="cuenta">
                  {juega ? (nd === 0 ? 'eliminado' : <><Dado v={null} t={13} clase="mini" /> {nd}</>)
                    : a.bot ? NOMBRE_NIVEL[a.bot] : enCurso ? 'mirando' : 'listo'}
                </span>
                {visibles && e.yo.id !== a.id && <span class="visibles">{visibles.map((v) => <Dado v={v} t={14} />)}</span>}
                {a.ausente && <span class="estado">{a.conectado ? 'fuera · auto' : 'sin conexión'}</span>}
              </>
            ) : (
              <span class="libre">{e.yo.asiento === null ? 'Sentarse' : e.yo.anfitrion ? '+ bot' : 'libre'}</span>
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
        <div class="peq">{n}/6 en la mesa{e.espectadores ? ` · ${e.espectadores} mirando` : ''}</div>
      </div>
    );
  }
  const quien = (id: string) => e.nombres[id] ?? '?';
  return (
    <div class="centro">
      <div class="peq">
        Ronda {p.ronda} · {p.sentido === 'horario' ? '↻' : '↺'}
        {p.obligado && <span class="obligado"> · OBLIGADO{p.obligadoModo ? ` ${p.obligadoModo.toUpperCase()}` : ''}</span>}
      </div>
      {p.apuesta ? (
        <div class="apuesta">
          <span class="num">{p.apuesta.cantidad}</span>
          <span class="por">×</span>
          <Dado v={p.apuesta.pinta} t={40} />
        </div>
      ) : (
        <div class="apuesta vacia">Abre {quien(p.turno)}</div>
      )}
      {p.apuesta && <div class="peq">de {quien(p.apuesta.jugador)}{p.paso && <b class="pasa"> · {quien(p.paso)} pasó</b>}</div>}
      <div class="peq">{p.totalDados} dados en la mesa</div>
      {restante !== null && p.fase === 'apostando' && e.plazo?.tipo !== 'auto' && (
        <div class={`reloj ${restante <= 10 ? 'urgente' : ''}`}>{restante}s</div>
      )}
      {restante !== null && e.plazo?.tipo === 'auto' && !e.asientos.find((a) => a?.id === p.turno)?.bot && (
        <div class="reloj">Juega auto en {restante}s</div>
      )}
    </div>
  );
}

// ---------- Historial ----------

export function Historial({ e }: { e: E }) {
  const h = e.partida?.historial ?? [];
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.scrollTo({ left: 9999, behavior: 'smooth' }); }, [h.length]);
  if (!h.length) return null;
  return (
    <div class="historial" ref={ref}>
      {h.map((a, i) => (
        <span class={`chip ${i === h.length - 1 ? 'ultima' : ''} ${a.paso ? 'paso' : ''}`}>
          {e.nombres[a.jugador]}: {a.paso ? 'pasa' : nombrePinta(a.cantidad, a.pinta)}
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
  const ob = p.obligado ? e.nombres[p.obligado] : '';
  const nota = !p.obligadoModo ? (p.obligado === id ? 'Elige abajo cómo se juega la ronda' : `${ob} está eligiendo abierto o cerrado…`)
    : p.obligadoModo === 'abierto' ? 'Obligado abierto: ves los dados de los demás, no los tuyos'
    : `Obligado cerrado: solo ${ob} ve su dado`;
  return (
    <div class="mis-dados">
      {mios ? mios.map((v) => <Dado v={v} t={48} />) : Array.from({ length: n }, () => <Dado v={null} t={48} />)}
      {!mios && <span class="peq nota-obligado">{nota}</span>}
    </div>
  );
}

// ---------- Lanzamiento en primera persona ----------

/** Cubilete que se agita y se levanta para mostrar tus dados al empezar cada ronda. */
export function Lanzamiento({ dados, n, cerrar }: { dados: number[] | undefined; n: number; cerrar: () => void }) {
  useEffect(() => { const t = setTimeout(cerrar, 2300); return () => clearTimeout(t); }, []);
  return (
    <div class="lanzamiento" onClick={cerrar}>
      <div class="lz-dados">
        {(dados ?? Array.from({ length: n }, () => null)).map((v, i) => (
          <span class="lz-dado" style={{ animationDelay: `${1.05 + i * 0.07}s` }}><Dado v={v} t={58} /></span>
        ))}
      </div>
      <svg class="cubilete" viewBox="0 0 200 220" width="190">
        <defs>
          <linearGradient id="cuero" x1="0" x2="1">
            <stop offset="0" stop-color="#4a2a12" /><stop offset=".45" stop-color="#8a5226" /><stop offset="1" stop-color="#3b200d" />
          </linearGradient>
        </defs>
        <path d="M30 20 H170 L150 205 H50 Z" fill="url(#cuero)" />
        <rect x="24" y="8" width="152" height="22" rx="8" fill="#2b170a" />
        <path d="M44 60 H156 M47 150 H153" stroke="#c99a5b" stroke-width="5" stroke-dasharray="10 8" />
        <ellipse cx="100" cy="205" rx="50" ry="9" fill="#24130a" />
      </svg>
      <div class="lz-texto">{dados ? 'Tus dados' : 'Dados lanzados'}</div>
    </div>
  );
}

// ---------- Controles ----------

export function Controles({ e, enviar, avisar }: { e: E; enviar: (m: MsgCliente) => void; avisar: (s: string) => void }) {
  const p = e.partida!;
  const yo = p.yo; // solo viene si es mi turno
  const [pinta, setPinta] = useState<Pinta>(2);
  const [cant, setCant] = useState(1);
  const [sentido, setSentido] = useState<Sentido>(p.sentido);
  const rueda = useRef<HTMLDivElement>(null);
  const misDados = p.jugadores.find((j) => j.id === e.yo.id)?.dados ?? 0;

  // Al llegar mi turno: propone la mínima legal con la pinta actual (o la primera legal).
  useEffect(() => {
    if (!yo) return;
    const legales = PINTAS.filter((x) => yo.minimos[x] !== null);
    const pi = p.apuesta && yo.minimos[p.apuesta.pinta] !== null ? p.apuesta.pinta : legales.find((x) => x !== 1) ?? legales[0];
    if (pi) { setPinta(pi); setCant(yo.minimos[pi]!); }
    setSentido(p.sentido);
  }, [p.version, !!yo]);
  useEffect(() => {
    rueda.current?.querySelector('.sel')?.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' });
  }, [cant, !!yo]);

  const accion = (a: Extract<MsgCliente, { t: 'accion' }>['accion']) => enviar({ t: 'accion', version: p.version, accion: a });

  if (yo?.eligeModo)
    return (
      <div class="controles activo">
        <div class="estado-turno">¡Estás obligado! ¿Cómo se juega esta ronda?</div>
        <button class="btn modo" onClick={() => accion({ tipo: 'modoObligado', modo: 'abierto' })}>
          <b>ABIERTO</b><span>Todos ven los dados de los demás, pero no los propios</span>
        </button>
        <button class="btn modo" onClick={() => accion({ tipo: 'modoObligado', modo: 'cerrado' })}>
          <b>CERRADO</b><span>Nadie ve nada; solo tú ves tu dado</span>
        </button>
      </div>
    );

  const min = yo?.minimos[pinta] ?? null;
  const sinSubida = !!yo && PINTAS.every((x) => yo.minimos[x] === null);
  const puedeApostar = !!yo && min !== null && cant >= min && cant <= p.totalDados;
  const n = (id: string) => e.nombres[id] ?? '?';

  return (
    <div class={`controles ${yo ? 'activo' : ''}`}>
      <div class="estado-turno">{yo ? '¡Tu turno!' : `Turno de ${n(p.turno)}`}</div>
      {yo?.sentidos && (
        <div class="sentidos">
          {(['antihorario', 'horario'] as const).map((s) => (
            <button class={`chip-op ${sentido === s ? 'sel' : ''}`} onClick={() => setSentido(s)}>
              {s === 'horario' ? '↻' : '↺'} hacia {n(yo.sentidos![s])}
            </button>
          ))}
        </div>
      )}
      <div class="rueda" ref={rueda}>
        {Array.from({ length: p.totalDados }, (_, i) => i + 1).map((c) => (
          <button class={`rnum ${c === cant ? 'sel' : ''}`} disabled={!yo || min === null || c < min} onClick={() => setCant(c)}>{c}</button>
        ))}
      </div>
      <div class="pintas">
        {PINTAS.map((x) => {
          const m = yo?.minimos[x] ?? null;
          return (
            <button class={`pinta ${pinta === x ? 'sel' : ''}`} disabled={!yo || m === null}
              onClick={() => { setPinta(x); setCant(Math.max(m!, x === 1 && pinta !== 1 ? m! : cant)); }}>
              <Dado v={x} t={34} />
              <span>{NOMBRE_PINTA[x][0]}</span>
            </button>
          );
        })}
      </div>
      <div class="acciones">
        <button class="btn primario" disabled={!puedeApostar}
          onClick={() => accion({ tipo: 'apostar', cantidad: cant, pinta, ...(yo?.sentidos ? { sentido } : {}) })}>
          {!yo ? 'Apostar' : sinSubida ? 'No se puede subir' : `Apostar ${nombrePinta(cant, pinta)}`}
        </button>
        <div class="fila">
          <button class={`btn dudo ${yo?.errorDudar ? 'apagado' : ''}`} disabled={!yo}
            onClick={() => (yo!.errorDudar ? avisar(yo!.errorDudar) : accion({ tipo: 'dudar' }))}>
            {p.paso ? 'DUDO EL PASO' : 'DUDO'}
          </button>
          {p.config.calzar !== 'desactivado' && !p.paso && (
            <button class={`btn calzo ${yo?.errorCalzar ? 'apagado' : ''}`} disabled={!yo}
              onClick={() => (yo!.errorCalzar ? avisar(yo!.errorCalzar) : accion({ tipo: 'calzar' }))}>CALZO</button>
          )}
          {misDados === 5 && (
            <button class={`btn pasar ${yo?.errorPasar ? 'apagado' : ''}`} disabled={!yo}
              onClick={() => (yo!.errorPasar ? avisar(yo!.errorPasar) : accion({ tipo: 'pasar' }))}>PASO</button>
          )}
        </div>
      </div>
    </div>
  );
}

// ---------- Emotes ----------

export function PanelEmotes({ enviar, cerrar }: { enviar: (m: MsgCliente) => void; cerrar: () => void }) {
  return (
    <div class="emotes" onClick={cerrar}>
      {EMOTES.map((x, i) => (
        <button class={`emote ${x.length > 2 ? 'frase' : ''}`} onClick={() => enviar({ t: 'emote', e: i })}>{x}</button>
      ))}
    </div>
  );
}

// ---------- Revelación ----------

export function Revelacion({ e, restante }: { e: E; restante: number | null }) {
  const p = e.partida!, r = p.resolucion!;
  const n = (id: string) => e.nombres[id] ?? '?';
  const esPaso = r.tipo === 'paso';
  const cuenta = (id: string, x: number) =>
    esPaso ? id === r.pasador && !!r.jugadaPaso : x === r.apuesta.pinta || (r.comodin && r.apuesta.pinta !== 1 && x === 1);
  const ap = nombrePinta(r.apuesta.cantidad, r.apuesta.pinta);
  let titulo: string, conteo: preact.ComponentChildren, veredicto: string;
  if (esPaso) {
    titulo = `${n(r.actor)} dudó el paso de ${n(r.pasador!)}`;
    conteo = <>{n(r.pasador!)} tenía: <b>{r.jugadaPaso ? NOMBRE_JUGADA[r.jugadaPaso] : 'nada'}</b></>;
    veredicto = `${n(r.afectado)} pierde un dado`;
  } else {
    titulo = `${n(r.actor)} ${r.tipo === 'dudar' ? 'dudó' : 'calzó'} ${ap}`;
    conteo = <>Había <b>{r.real}</b> {r.comodin && r.apuesta.pinta !== 1 ? '(con ases)' : ''}</>;
    if (r.tipo === 'dudar') veredicto = `${n(r.afectado)} pierde un dado`;
    else if (r.acierto) veredicto = r.delta === 1 ? `¡Exacto! ${n(r.afectado)} recupera un dado` : '¡Exacto! (ya tenía el máximo)';
    else veredicto = `No era exacto: ${n(r.afectado)} pierde un dado`;
  }
  if (r.eliminado) veredicto += ' y queda eliminado';

  return (
    <div class="revelacion">
      <div class="rev-titulo">{titulo}</div>
      <div class="rev-conteo">{conteo}</div>
      <div class="rev-mesa">
        {Object.entries(r.dados).map(([id, ds], k) => (
          <div class={`rev-jug ${id === r.afectado ? 'afectado' : ''}`}>
            <span class="rev-nombre">{n(id)}</span>
            <span>
              {ds.map((v, i) => (
                <span class="rev-dado" style={{ animationDelay: `${k * 0.12 + i * 0.04}s` }}>
                  <Dado v={v} t={30} clase={cuenta(id, v) ? 'cuenta' : esPaso ? '' : 'apaga'} />
                </span>
              ))}
            </span>
          </div>
        ))}
      </div>
      <div class={`rev-veredicto ${r.acierto && r.tipo === 'calzar' ? 'bueno' : ''}`}>{veredicto}</div>
      {p.fase === 'revelando' && restante !== null && <div class="peq">Siguiente ronda en {restante}s…</div>}
    </div>
  );
}
