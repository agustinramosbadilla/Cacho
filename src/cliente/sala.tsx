import { useEffect, useRef, useState } from 'preact/hooks';
import type { EstadoSalaPublico } from '../compartido/protocolo';
import { desbloquearAudio, sonarTurno, usePantallaEncendida, vibrar } from './avisos';
import { Modal } from './componentes';
import { useSala } from './conexion';
import { Controles, Historial, Mesa, MisDados, Revelacion } from './juego';
import { Lobby, Reglas } from './lobby';
import { guardado } from './util';

function useRestante(e: EstadoSalaPublico | null): number | null {
  const [, tic] = useState(0);
  const desfase = useRef(0);
  useEffect(() => { if (e) desfase.current = e.ahora - Date.now(); }, [e]);
  useEffect(() => {
    if (!e?.plazo) return;
    const i = setInterval(() => tic((x) => x + 1), 250);
    return () => clearInterval(i);
  }, [e?.plazo?.hasta]);
  if (!e?.plazo) return null;
  return Math.max(0, Math.ceil((e.plazo.hasta - Date.now() - desfase.current) / 1000));
}

export function SalaPantalla({ codigo, ir }: { codigo: string; ir: (r: string) => void }) {
  const [existe, setExiste] = useState<boolean | null>(null);
  useEffect(() => {
    fetch(`/api/sala/${codigo}`).then((r) => r.json()).then((r) => setExiste(!!r.existe)).catch(() => setExiste(true));
  }, [codigo]);

  if (existe === false)
    return (
      <main class="inicio">
        <h1>Sala {codigo}</h1>
        <p class="sub">Esta sala no existe o se cerró por inactividad.</p>
        <button class="btn primario grande" onClick={() => ir('/')}>Volver al inicio</button>
      </main>
    );
  if (existe === null) return <main class="inicio"><p class="sub">Entrando…</p></main>;
  return <SalaConectada codigo={codigo} ir={ir} />;
}

function SalaConectada({ codigo, ir }: { codigo: string; ir: (r: string) => void }) {
  const { estado: e, conectado, error, expulsado, enviar } = useSala(codigo);
  const restante = useRestante(e);
  const [toast, setToast] = useState<string | null>(null);
  const [verReglas, setVerReglas] = useState(false);
  const [mudo, setMudo] = useState(guardado.get('mudo', false));
  const [destello, setDestello] = useState(false);

  useEffect(() => guardado.set('ultimaSala', codigo), [codigo]);
  useEffect(() => { if (error) setToast(error.msg); }, [error]);
  useEffect(() => { if (!toast) return; const t = setTimeout(() => setToast(null), 3000); return () => clearTimeout(t); }, [toast]);

  // Aviso de turno: sonido, vibración (Android) y destello (todos).
  const miTurno = !!e?.partida?.yo;
  useEffect(() => {
    if (!miTurno) return;
    if (!mudo) { sonarTurno(); vibrar(); }
    setDestello(true);
    const t = setTimeout(() => setDestello(false), 900);
    return () => clearTimeout(t);
  }, [miTurno, e?.partida?.ronda]);

  const enCurso = !!e?.partida && e.partida.fase !== 'terminada';
  usePantallaEncendida(enCurso);

  if (expulsado)
    return (
      <main class="inicio">
        <h1>Te expulsaron</h1>
        <p class="sub">El anfitrión te sacó de la sala {codigo}.</p>
        <button class="btn primario grande" onClick={() => ir('/')}>Volver al inicio</button>
      </main>
    );
  if (!e) return <main class="inicio"><p class="sub">Conectando…</p></main>;

  const p = e.partida;
  const yoJuego = p?.jugadores.find((j) => j.id === e.yo.id);

  function tocarAsiento(i: number) {
    const a = e!.asientos[i];
    if (a && e!.yo.anfitrion && e!.yo.asiento !== i) {
      if (confirm(`¿Expulsar a ${a.apodo}?${enCurso ? ' Quedará eliminado de la partida.' : ''}`)) enviar({ t: 'expulsar', asiento: i });
      return;
    }
    if (!a && !enCurso) {
      const apodo = guardado.get('apodo', '').trim();
      if (!apodo) return setToast('Primero escribe tu apodo');
      enviar({ t: 'sentarse', asiento: i, apodo });
    }
  }

  const compartir = () => {
    const url = `${location.origin}/sala/${codigo}`;
    open(`https://wa.me/?text=${encodeURIComponent(`¡Juguemos Cacho! 🎲 Sala ${codigo}: ${url}`)}`, '_blank');
  };
  const alternarMudo = () => { setMudo(!mudo); guardado.set('mudo', !mudo); };

  return (
    <main class={`sala ${destello ? 'destello' : ''}`} onPointerDown={desbloquearAudio}>
      <header class="cab">
        <button class="btn-ico" onClick={() => ir('/')} aria-label="Inicio">‹</button>
        <span class="cab-codigo">Sala {codigo}</span>
        {!conectado && <span class="desconexion">reconectando…</span>}
        <span class="espacio" />
        <button class="btn-ico" onClick={alternarMudo} aria-label="Sonido">{mudo ? '🔕' : '🔔'}</button>
        <button class="btn-ico" onClick={() => setVerReglas(true)}>Reglas</button>
        <button class="btn-ico wsp" onClick={compartir} aria-label="Compartir por WhatsApp">Invitar</button>
      </header>

      <Mesa e={e} restante={restante} onAsiento={tocarAsiento} />

      {p?.fase === 'apostando' && (
        <>
          <Historial e={e} />
          {yoJuego && yoJuego.dados > 0 ? (
            <>
              <MisDados e={e} />
              <Controles e={e} enviar={enviar} avisar={setToast} />
            </>
          ) : (
            <p class="banner">{yoJuego ? 'Quedaste eliminado. Sigues mirando la partida.' : 'Estás mirando. Podrás sentarte en la siguiente partida.'}</p>
          )}
        </>
      )}

      {p?.fase === 'revelando' && <Revelacion e={e} restante={restante} />}

      {(!p || p.fase === 'terminada') && (
        <>
          {p?.fase === 'terminada' && (
            <>
              <div class="ganador">🏆 ¡Ganó {e.nombres[p.ganador ?? ''] ?? '—'}!</div>
              {p.resolucion && <Revelacion e={e} restante={null} />}
            </>
          )}
          <Lobby e={e} enviar={enviar} />
        </>
      )}

      {verReglas && (
        <Modal titulo="Reglas de esta sala" cerrar={() => setVerReglas(false)}>
          <Reglas config={p && enCurso ? p.config : e.config} />
        </Modal>
      )}
      {toast && <div class="toast" onClick={() => setToast(null)}>{toast}</div>}
    </main>
  );
}
