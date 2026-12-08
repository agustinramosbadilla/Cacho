// Mensajes entre cliente y servidor (compartido por ambos lados).
import type { Accion, Config, NivelBot, Vista } from '../motor';

export type MsgCliente =
  | { t: 'hola'; token: string }
  | { t: 'visible'; v: boolean }
  | { t: 'sentarse'; asiento: number; apodo: string }
  | { t: 'pararse' }
  | { t: 'config'; config: Partial<Config> }
  | { t: 'iniciar' } // también sirve como "Revancha"
  | { t: 'expulsar'; asiento: number }
  | { t: 'accion'; version: number; accion: Accion }
  | { t: 'emote'; e: number }
  | { t: 'agregarBot'; asiento: number; nivel: NivelBot };

/** Emotes rápidos (índice = lo que viaja por la red). */
export const EMOTES = ['😂', '😎', '🤔', '😱', '🙄', '👏', '🔥', '🤡', '¡Dudo!', '¡Mentiroso!', '¡Nooo!', 'Bien jugado'];

export interface AsientoPublico {
  id: string;
  apodo: string;
  conectado: boolean;
  ausente: boolean; // desconectado o con la app en segundo plano → juega automático
  bot: NivelBot | null;
}

export interface EstadoSalaPublico {
  t: 'estado';
  codigo: string;
  ahora: number; // reloj del servidor, para sincronizar cuentas regresivas
  yo: { id: string | null; asiento: number | null; anfitrion: boolean };
  config: Config;
  asientos: (AsientoPublico | null)[];
  anfitrion: number | null; // asiento del anfitrión (null si aún no se sienta)
  espectadores: number;
  nombres: Record<string, string>; // id → apodo de quienes juegan/jugaron la partida
  partida: Vista | null;
  plazo: { tipo: 'turno' | 'auto' | 'revelacion'; hasta: number } | null;
}

export type MsgServidor =
  | EstadoSalaPublico
  | { t: 'error'; msg: string }
  | { t: 'expulsado' }
  | { t: 'emote'; asiento: number; e: number };
