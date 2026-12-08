import { rngCripto } from '../motor';
import { ESTATICOS } from './estaticos';
import { Sala } from './sala';
export { Sala };

export interface Env {
  SALAS: DurableObjectNamespace<Sala>;
  REVELACION_MS?: string; // solo para pruebas locales
  GRACIA_MS?: string;
}

const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // sin I ni O para no confundir con 1 y 0
const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { 'content-type': 'application/json' } });
export const tokenValido = (t: unknown): t is string => typeof t === 'string' && /^[\w-]{16,64}$/.test(t);

const codigoAzar = () => Array.from({ length: 5 }, () => LETRAS[rngCripto(LETRAS.length)]).join('');
const sala = (env: Env, codigo: string) => env.SALAS.get(env.SALAS.idFromName(codigo));

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    const p = url.pathname;

    if (p === '/api/sala' && req.method === 'POST') {
      const { token } = (await req.json().catch(() => ({}))) as { token?: unknown };
      if (!tokenValido(token)) return json({ error: 'Token inválido' }, 400);
      for (let i = 0; i < 5; i++) {
        const codigo = codigoAzar();
        if (await sala(env, codigo).crear(codigo, token)) return json({ codigo });
      }
      return json({ error: 'No se pudo crear la sala, intenta de nuevo' }, 503);
    }

    let m = p.match(/^\/api\/sala\/([A-Z]{4,5})$/);
    if (m && req.method === 'GET') return json({ existe: await sala(env, m[1]).existe() });

    m = p.match(/^\/ws\/([A-Z]{4,5})$/);
    if (m) {
      if (req.headers.get('Upgrade') !== 'websocket') return new Response('Se esperaba WebSocket', { status: 426 });
      return sala(env, m[1]).fetch(req);
    }
    // UI: archivos con hash → caché larga; cualquier otra ruta (/, /sala/XXXX) → index.html
    if (req.method === 'GET' && !p.startsWith('/api/') && !p.startsWith('/ws/')) {
      const f = ESTATICOS[p] ?? (p.startsWith('/assets/') ? undefined : ESTATICOS['/index.html']);
      if (f)
        return new Response(f.cuerpo, {
          headers: { 'content-type': f.tipo, 'cache-control': p.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache' },
        });
    }
    return new Response('No encontrado', { status: 404 });
  },
} satisfies ExportedHandler<Env>;
