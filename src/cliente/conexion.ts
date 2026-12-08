import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import type { EstadoSalaPublico, MsgCliente, MsgServidor } from '../compartido/protocolo';
import { miToken } from './util';

/** Conexión a la sala con reconexión automática y aviso de visibilidad (para el juego automático). */
export function useSala(codigo: string) {
  const [estado, setEstado] = useState<EstadoSalaPublico | null>(null);
  const [conectado, setConectado] = useState(false);
  const [error, setError] = useState<{ msg: string; n: number } | null>(null);
  const [expulsado, setExpulsado] = useState(false);
  const [emotes, setEmotes] = useState<Record<number, { e: number; n: number }>>({});
  const ws = useRef<WebSocket | null>(null);

  useEffect(() => {
    let fin = false, intento = 0, reintento = 0, vigia = 0;
    const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/${codigo}`;
    const enviarCrudo = (m: MsgCliente) => ws.current?.readyState === WebSocket.OPEN && ws.current.send(JSON.stringify(m));

    function abrir() {
      clearTimeout(reintento);
      const s = new WebSocket(url);
      ws.current = s;
      s.onopen = () => {
        intento = 0;
        setConectado(true);
        enviarCrudo({ t: 'hola', token: miToken() });
        if (document.hidden) enviarCrudo({ t: 'visible', v: false });
      };
      s.onmessage = (e) => {
        if (e.data === 'pong') { clearTimeout(vigia); return; }
        const m = JSON.parse(e.data) as MsgServidor;
        if (m.t === 'estado') setEstado(m);
        else if (m.t === 'error') setError((x) => ({ msg: m.msg, n: (x?.n ?? 0) + 1 }));
        else if (m.t === 'expulsado') { setExpulsado(true); fin = true; }
        else if (m.t === 'emote') {
          const n = Date.now();
          setEmotes((x) => ({ ...x, [m.asiento]: { e: m.e, n } }));
          setTimeout(() => setEmotes((x) => (x[m.asiento]?.n === n ? (({ [m.asiento]: _, ...r }) => r)(x) : x)), 3000);
        }
      };
      s.onclose = () => {
        if (ws.current !== s) return;
        setConectado(false);
        if (!fin) reintento = setTimeout(abrir, Math.min(8000, 400 * 2 ** intento++));
      };
    }

    /** Fuerza una conexión nueva (el celular puede dejar un socket "zombi" al volver de segundo plano). */
    function reconectar() {
      const viejo = ws.current;
      ws.current = null;
      if (viejo) { viejo.onclose = null; viejo.close(); }
      intento = 0;
      abrir();
    }

    function comprobar() {
      const s = ws.current;
      if (!s || s.readyState !== WebSocket.OPEN) return reconectar();
      s.send('ping');
      clearTimeout(vigia);
      vigia = setTimeout(reconectar, 4000);
    }

    const alCambiarVisibilidad = () => {
      enviarCrudo({ t: 'visible', v: !document.hidden });
      if (!document.hidden) comprobar();
    };

    abrir();
    const latido = setInterval(() => ws.current?.readyState === WebSocket.OPEN && ws.current.send('ping'), 25_000);
    document.addEventListener('visibilitychange', alCambiarVisibilidad);
    addEventListener('online', comprobar);
    return () => {
      fin = true;
      clearInterval(latido); clearTimeout(reintento); clearTimeout(vigia);
      document.removeEventListener('visibilitychange', alCambiarVisibilidad);
      removeEventListener('online', comprobar);
      ws.current?.close();
    };
  }, [codigo]);

  const enviar = useCallback((m: MsgCliente) => {
    if (ws.current?.readyState === WebSocket.OPEN) ws.current.send(JSON.stringify(m));
    else setError((x) => ({ msg: 'Sin conexión, reconectando…', n: (x?.n ?? 0) + 1 }));
  }, []);

  return { estado, conectado, error, expulsado, emotes, enviar };
}
