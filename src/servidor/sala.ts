// Durable Object: una instancia por sala. Única fuente de verdad.
// Usa la WebSocket Hibernation API: sin actividad, el objeto se descarga de memoria y no consume duración.
import { DurableObject } from 'cloudflare:workers';
import {
  CONFIG_DEFAULT, type Config, ErrorJuego, NIVELES_BOT, type NivelBot, type Partida, accionPorTiempo,
  aplicarAccion, crearPartida, eliminarJugador, jugadaAutomatica, jugadaBot, normalizarConfig, rngCripto,
  saltarTurno, siguienteRonda, vistaPara,
} from '../motor';
import { EMOTES, type EstadoSalaPublico, type MsgCliente, type MsgServidor } from '../compartido/protocolo';
import type { Env } from './worker';

const N_ASIENTOS = 6;
const MIN_JUGADORES = 3;
const INACTIVIDAD_MS = 6 * 3600_000; // sala sin actividad → se borra
const NOMBRES_BOT = ['Tío Lucho', 'La Meche', 'Don Pancho', 'Cachito', 'El Rucio', 'La Chabela', 'Doña Juana', 'El Flaco'];

interface Miembro {
  id: string; // id público (el token nunca sale del servidor)
  token: string;
  apodo: string;
  visible: boolean;
  desde: number | null; // desconectado desde (null = conectado)
  bot?: NivelBot;
}

interface EstadoSala {
  codigo: string;
  anfitrion: string; // token
  config: Config;
  asientos: (Miembro | null)[];
  nombres: Record<string, string>;
  partida: Partida | null;
  actividad: number;
  plazos: { version: number; turno: number | null; auto: number | null; revelacion: number | null };
}

const err = (msg: string) => new ErrorJuego(msg);
const tokenValido = (t: unknown): t is string => typeof t === 'string' && /^[\w-]{16,64}$/.test(t);

export class Sala extends DurableObject<Env> {
  s: EstadoSala | null = null;
  ultimoEmote = new Map<string, number>(); // token → hora (límite: 1 cada 1,5 s)
  ultimaResolucion = -1; // versión de la última revelación comentada por los bots

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')); // no despierta el objeto
    ctx.blockConcurrencyWhile(async () => {
      this.s = (await ctx.storage.get<EstadoSala>('sala')) ?? null;
    });
  }

  get revelacionMs() { return Number(this.env.REVELACION_MS) || 5000; }
  get graciaMs() { return Number(this.env.GRACIA_MS) || 10_000; }

  // ---------- RPC desde el Worker ----------

  async crear(codigo: string, token: string): Promise<boolean> {
    if (this.s) return false;
    this.s = {
      codigo, anfitrion: token, config: { ...CONFIG_DEFAULT }, asientos: Array(N_ASIENTOS).fill(null),
      nombres: {}, partida: null, actividad: Date.now(),
      plazos: { version: -1, turno: null, auto: null, revelacion: null },
    };
    await this.guardarYProgramar();
    return true;
  }

  async existe(): Promise<boolean> { return !!this.s; }

  async fetch(): Promise<Response> {
    if (!this.s) return new Response('La sala no existe', { status: 404 });
    const { 0: cliente, 1: servidor } = new WebSocketPair();
    this.ctx.acceptWebSocket(servidor);
    servidor.serializeAttachment({ token: null });
    return new Response(null, { status: 101, webSocket: cliente });
  }

  // ---------- WebSocket ----------

  async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer) {
    if (!this.s) return ws.close(4004, 'La sala no existe');
    let m: MsgCliente;
    try { m = JSON.parse(typeof data === 'string' ? data : new TextDecoder().decode(data)); } catch { return; }
    try {
      if (await this.manejar(ws, m)) await this.cambio();
    } catch (e) {
      if (e instanceof ErrorJuego) this.enviar(ws, { t: 'error', msg: e.message });
      else { console.error(e); this.enviar(ws, { t: 'error', msg: 'Error interno, intenta de nuevo' }); }
    }
  }

  async webSocketClose(ws: WebSocket) { await this.alCerrar(ws); }
  async webSocketError(ws: WebSocket) { await this.alCerrar(ws); }

  private async alCerrar(ws: WebSocket) {
    const token = this.tokenDe(ws);
    if (!this.s || !token) return;
    const m = this.miembro(token);
    if (m && !this.socketsDe(token, ws).length) {
      m.desde = Date.now();
      await this.cambio();
    } else if (token === this.s.anfitrion && !this.socketsDe(token, ws).length && !m) {
      this.pasarAnfitrion(-1);
      await this.cambio();
    }
  }

  /** Devuelve true si hubo un cambio que hay que difundir. */
  private async manejar(ws: WebSocket, m: MsgCliente): Promise<boolean> {
    const s = this.s!;
    if (m?.t === 'hola') {
      if (!tokenValido(m.token)) throw err('Token inválido');
      ws.serializeAttachment({ token: m.token });
      const yo = this.miembro(m.token);
      if (yo) { yo.desde = null; yo.visible = true; }
      return true; // también le manda el estado completo al recién llegado
    }
    const token = this.tokenDe(ws);
    if (!token) throw err('Conexión no identificada, recarga la página');
    const yo = this.miembro(token);
    const esAnfitrion = token === s.anfitrion;
    const p = s.partida;
    const enCurso = !!p && p.fase !== 'terminada';

    switch (m.t) {
      case 'visible':
        if (!yo || yo.visible === !!m.v) return false;
        yo.visible = !!m.v;
        return true;

      case 'sentarse': {
        if (enCurso) throw err('Hay una partida en curso: podrás sentarte en la siguiente');
        const i = m.asiento;
        if (!Number.isInteger(i) || i < 0 || i >= N_ASIENTOS) throw err('Asiento inválido');
        if (s.asientos[i] && s.asientos[i]!.token !== token) throw err('Ese asiento ya está ocupado');
        const apodo = String(m.apodo ?? '').replace(/\s+/g, ' ').trim().slice(0, 16);
        if (!apodo) throw err('Escribe un apodo');
        const previo = s.asientos.findIndex((a) => a?.token === token);
        if (previo >= 0) s.asientos[previo] = null;
        s.asientos[i] = { id: yo?.id ?? crypto.randomUUID().slice(0, 8), token, apodo, visible: true, desde: null };
        if (!this.miembro(s.anfitrion) && !this.socketsDe(s.anfitrion).length) s.anfitrion = token;
        return true;
      }

      case 'pararse': {
        if (!yo) return false;
        this.liberar(this.asientoDe(token));
        return true;
      }

      case 'config':
        if (!esAnfitrion) throw err('Solo el anfitrión puede cambiar las reglas');
        if (enCurso) throw err('No se pueden cambiar las reglas con la partida en curso');
        s.config = normalizarConfig({ ...s.config, ...m.config });
        return true;

      case 'iniciar': {
        if (!esAnfitrion) throw err('Solo el anfitrión puede iniciar la partida');
        if (enCurso) throw err('La partida ya está en curso');
        const sentados = s.asientos.flatMap((a, i) => (a ? [{ id: a.id, asiento: i, apodo: a.apodo }] : []));
        if (sentados.length < MIN_JUGADORES) throw err(`Se necesitan al menos ${MIN_JUGADORES} jugadores sentados`);
        s.partida = crearPartida(s.config, sentados, rngCripto);
        s.nombres = Object.fromEntries(sentados.map((x) => [x.id, x.apodo]));
        s.plazos.version = -1;
        return true;
      }

      case 'expulsar': {
        if (!esAnfitrion) throw err('Solo el anfitrión puede expulsar');
        const otro = s.asientos[m.asiento];
        if (!otro) throw err('Ese asiento está vacío');
        if (otro.token === token) throw err('No puedes expulsarte a ti mismo');
        for (const w of this.socketsDe(otro.token)) this.enviar(w, { t: 'expulsado' });
        this.liberar(m.asiento);
        return true;
      }

      case 'accion': {
        if (!p || !yo) throw err('No estás jugando esta partida');
        if (m.version !== p.version) { this.enviarEstado(ws); return false; } // doble toque o jugada vieja: se ignora
        s.partida = aplicarAccion(p, yo.id, m.accion);
        return true;
      }
      case 'agregarBot': {
        if (!esAnfitrion) throw err('Solo el anfitrión puede agregar bots');
        if (enCurso) throw err('Los bots se agregan antes de la partida');
        const i = m.asiento;
        if (!Number.isInteger(i) || i < 0 || i >= N_ASIENTOS || s.asientos[i]) throw err('Ese asiento no está libre');
        if (!NIVELES_BOT.includes(m.nivel)) throw err('Nivel inválido');
        const usados = new Set(s.asientos.map((a) => a?.apodo));
        const apodo = NOMBRES_BOT.find((x) => !usados.has(x)) ?? `Bot ${i + 1}`;
        s.asientos[i] = { id: crypto.randomUUID().slice(0, 8), token: `bot-${crypto.randomUUID()}`, apodo, visible: true, desde: null, bot: m.nivel };
        return true;
      }
      case 'emote': {
        const i = this.asientoDe(token);
        if (i < 0 || !Number.isInteger(m.e) || m.e < 0 || m.e >= EMOTES.length) return false;
        const ahora = Date.now();
        if (ahora - (this.ultimoEmote.get(token) ?? 0) < 1500) return false;
        this.ultimoEmote.set(token, ahora);
        for (const w of this.ctx.getWebSockets()) this.enviar(w, { t: 'emote', asiento: i, e: m.e });
        return false; // no cambia el estado: no se guarda ni se reenvía el estado completo
      }
      default:
        throw err('Mensaje desconocido');
    }
  }

  // ---------- temporizadores (una sola alarma) ----------

  async alarm() {
    const s = this.s;
    if (!s) return;
    const ahora = Date.now();
    if (ahora - s.actividad >= INACTIVIDAD_MS) {
      for (const w of this.ctx.getWebSockets()) w.close(4000, 'Sala cerrada por inactividad');
      await this.ctx.storage.deleteAll();
      this.s = null;
      return;
    }
    let cambio = false;
    const p = s.partida, pl = s.plazos;
    try {
      if (p?.fase === 'revelando' && pl.revelacion && ahora >= pl.revelacion) {
        s.partida = siguienteRonda(p, rngCripto);
        cambio = true;
      } else if (p?.fase === 'apostando' && pl.auto && ahora >= pl.auto) {
        const bot = this.miembroPorId(p.turno)?.bot;
        s.partida = aplicarAccion(p, p.turno, bot ? jugadaBot(p, p.turno, bot, rngCripto) : jugadaAutomatica(p, p.turno));
        cambio = true;
      } else if (p?.fase === 'apostando' && pl.turno && ahora >= pl.turno) {
        const a = accionPorTiempo(p);
        s.partida = a ? aplicarAccion(p, p.turno, a) : saltarTurno(p);
        cambio = true;
      }
    } catch (e) {
      // Nunca debería pasar; si pasa, se salta el turno para que la mesa no quede trabada.
      console.error(e);
      if (p?.fase === 'apostando') { s.partida = saltarTurno(p); cambio = true; }
    }
    if (!p || p.fase === 'terminada') {
      s.asientos.forEach((a, i) => {
        if (a?.desde && ahora >= a.desde + s.config.reservaAsiento * 1000) { this.liberar(i); cambio = true; }
      });
    }
    if (cambio) await this.cambio(false);
    else await this.guardarYProgramar();
  }

  /** Recalcula plazos según el estado actual. */
  private recalcularPlazos(ahora: number) {
    const s = this.s!, p = s.partida, pl = s.plazos;
    if (!p) { Object.assign(pl, { turno: null, auto: null, revelacion: null }); return; }
    if (p.version !== pl.version) {
      pl.version = p.version;
      pl.turno = p.fase === 'apostando' && p.config.tiempoTurno ? ahora + p.config.tiempoTurno * 1000 : null;
      pl.revelacion = p.fase === 'revelando' ? ahora + this.revelacionMs : null;
      pl.auto = null;
      // Al terminar la partida, la reserva de asiento de los desconectados corre desde ahora.
      if (p.fase === 'terminada') for (const a of s.asientos) if (a?.desde) a.desde = ahora;
    }
    if (p.fase === 'apostando' && this.miembroPorId(p.turno)?.bot) pl.auto ??= ahora + 1200 + rngCripto(1300); // "piensa"
    else if (p.fase === 'apostando' && this.ausente(p.turno)) pl.auto ??= ahora + this.graciaMs;
    else pl.auto = null;
  }

  private async guardarYProgramar() {
    const s = this.s!;
    this.recalcularPlazos(Date.now());
    await this.ctx.storage.put('sala', s);
    const pl = s.plazos;
    const candidatos = [pl.turno, pl.auto, pl.revelacion, s.actividad + INACTIVIDAD_MS];
    if (!s.partida || s.partida.fase === 'terminada')
      for (const a of s.asientos) if (a?.desde) candidatos.push(a.desde + s.config.reservaAsiento * 1000);
    await this.ctx.storage.setAlarm(Math.min(...candidatos.filter((x): x is number => x !== null)));
  }

  private async cambio(actividad = true) {
    if (actividad) this.s!.actividad = Date.now();
    await this.guardarYProgramar();
    for (const w of this.ctx.getWebSockets()) this.enviarEstado(w);
    this.reaccionBots();
  }

  /** Los bots a veces reaccionan con un emote a la revelación. */
  private reaccionBots() {
    const p = this.s!.partida, r = p?.resolucion;
    if (!p || !r || p.version === this.ultimaResolucion) return;
    this.ultimaResolucion = p.version;
    const emitir = (id: string, opciones: number[]) => {
      const i = this.s!.asientos.findIndex((a) => a?.id === id && a.bot);
      if (i < 0 || rngCripto(10) >= 4) return; // 40 %
      const e = opciones[rngCripto(opciones.length)];
      for (const w of this.ctx.getWebSockets()) this.enviar(w, { t: 'emote', asiento: i, e });
    };
    if (r.delta === -1) emitir(r.afectado, [3, 4, 10]); // 😱 🙄 ¡Nooo!
    if (r.afectado !== r.actor) emitir(r.actor, [0, 1]); // 😂 😎
  }

  // ---------- asientos y anfitrión ----------

  private miembro(token: string) { return this.s!.asientos.find((a) => a?.token === token) ?? null; }
  private asientoDe(token: string) { return this.s!.asientos.findIndex((a) => a?.token === token); }
  private miembroPorId(id: string) { return this.s!.asientos.find((a) => a?.id === id) ?? null; }

  private ausente(id: string) {
    const m = this.miembroPorId(id);
    return !m || (!m.bot && (m.desde !== null || !m.visible));
  }

  /** Libera un asiento. Si había partida en curso, el jugador queda eliminado. */
  private liberar(i: number) {
    const s = this.s!, a = s.asientos[i];
    if (!a) return;
    if (s.partida && s.partida.fase !== 'terminada' && s.partida.jugadores.some((j) => j.id === a.id))
      s.partida = eliminarJugador(s.partida, a.id, rngCripto);
    s.asientos[i] = null;
    if (a.token === s.anfitrion) this.pasarAnfitrion(i);
  }

  /** El anfitrión pasa al siguiente jugador sentado (en sentido horario desde `desde`). */
  private pasarAnfitrion(desde: number) {
    const s = this.s!;
    for (let k = 1; k <= N_ASIENTOS; k++) {
      const a = s.asientos[(desde + k + N_ASIENTOS) % N_ASIENTOS];
      if (a && !a.bot) { s.anfitrion = a.token; return; }
    }
  }

  // ---------- envío ----------

  private tokenDe(ws: WebSocket): string | null {
    return (ws.deserializeAttachment() as { token: string | null } | null)?.token ?? null;
  }
  private socketsDe(token: string, excluir?: WebSocket) {
    return this.ctx.getWebSockets().filter((w) => w !== excluir && w.readyState === WebSocket.OPEN && this.tokenDe(w) === token);
  }
  private enviar(ws: WebSocket, m: MsgServidor) {
    try { ws.send(JSON.stringify(m)); } catch { /* socket cerrado */ }
  }

  private enviarEstado(ws: WebSocket) {
    const s = this.s!, token = this.tokenDe(ws);
    if (!token) return;
    const yo = this.miembro(token);
    const p = s.partida;
    const juega = !!(yo && p?.jugadores.some((j) => j.id === yo.id));
    const pl = s.plazos;
    const plazo =
      pl.revelacion ? { tipo: 'revelacion' as const, hasta: pl.revelacion }
      : pl.auto && (!pl.turno || pl.auto < pl.turno) ? { tipo: 'auto' as const, hasta: pl.auto }
      : pl.turno ? { tipo: 'turno' as const, hasta: pl.turno } : null;
    const conectados = new Set(this.ctx.getWebSockets().map((w) => this.tokenDe(w)));
    const msg: EstadoSalaPublico = {
      t: 'estado',
      codigo: s.codigo,
      ahora: Date.now(),
      yo: { id: yo?.id ?? null, asiento: yo ? this.asientoDe(token) : null, anfitrion: token === s.anfitrion },
      config: s.config,
      asientos: s.asientos.map((a) => a && {
        id: a.id, apodo: a.apodo, conectado: a.desde === null, ausente: !a.bot && (a.desde !== null || !a.visible),
        bot: a.bot ?? null,
      }),
      anfitrion: (() => { const i = this.asientoDe(s.anfitrion); return i >= 0 ? i : null; })(),
      espectadores: [...conectados].filter((t) => t && !this.miembro(t)).length,
      nombres: { ...s.nombres, ...Object.fromEntries(s.asientos.flatMap((a) => (a ? [[a.id, a.apodo]] : []))) },
      partida: p && vistaPara(p, juega ? yo!.id : null),
      plazo,
    };
    this.enviar(ws, msg);
  }
}
