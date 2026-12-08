# Publicar y republicar Cacho

La app es un solo Worker de Cloudflare: sirve la página (incrustada en el Worker) y las salas (Durable Objects).
Todo cabe en el plan gratuito. Link actual: **https://cacho.agustinramosbadilla.workers.dev** (cuenta `8152bf5e…`).

## 1. Reclamar el deploy temporal (una sola vez, antes de 60 min)

1. Abre la **URL de reclamo** que te entregó Claude.
2. Crea la cuenta gratuita de Cloudflare (correo + contraseña) o inicia sesión.
3. Acepta reclamar el Worker `cacho`. Desde ese momento el link es permanente.
4. Si pasaron los 60 min, el deploy se borra: no pasa nada, crea la cuenta en
   https://dash.cloudflare.com/sign-up y sigue con el paso 2.

## 2. Republicar después de un cambio (elige UNA opción)

### Opción A — Automático desde GitHub (recomendada, sin instalar nada)
Una sola configuración; después cada `git push` a `main` republica solo.
1. Panel de Cloudflare → **Workers & Pages** → `cacho` → **Settings** → **Builds** → **Connect**.
2. Elige GitHub y el repo `agustinramosbadilla/Cacho`, rama `main`.
3. Build command: `npm run build` · Deploy command: `npx wrangler deploy`.
4. Guarda. Cada push dispara un deploy (lo ves en la pestaña **Deployments**).

### Opción B — Desde tu computador
Requisito: Node.js 20 o superior (https://nodejs.org).
```bash
git clone https://github.com/agustinramosbadilla/Cacho.git
cd Cacho
npm install
npx wrangler login      # abre el navegador para autorizar
npm run deploy          # compila la UI y publica
```

### Opción C — Desde una sesión de Claude (sin navegador para login)
1. Panel de Cloudflare → ícono de perfil → **My Profile** → **API Tokens** → **Create Token**.
2. Plantilla **Edit Cloudflare Workers** → **Use template** → **Continue to summary** → **Create Token**.
3. Copia el token (se muestra una sola vez). **No lo pegues en el chat**: cuando Claude lo pida,
   aparecerá un formulario seguro para guardarlo.
4. Claude publica con `CLOUDFLARE_API_TOKEN=proxy-injected CLOUDFLARE_ACCOUNT_ID=8152bf5e708d61670eff45e9afaaf2f7 npm run deploy`
   (el token real lo pone el proxy del entorno; ya está guardado en tu entorno Default).

## 3. Comprobar que quedó bien
- Abre el link en el celular, crea una sala y entra desde otro teléfono.
- Prueba automática (opcional): `BASE=https://cacho.<tu-subdominio>.workers.dev node test/integracion.mjs`

## Límites del plan gratuito (diciembre 2026)
- 100.000 requests/día (los mensajes WebSocket cuentan) y 13.000 GB-s/día de Durable Objects.
- Una partida usa unos pocos cientos. Si se supera, falla hasta las 00:00 UTC (21:00 en Chile en verano).
- Las salas sin actividad se borran solas a las 6 horas.

## Comandos útiles
| Comando | Qué hace |
|---|---|
| `npm test` | Tests del motor de reglas (58) |
| `npm run dev` | Servidor local en http://localhost:8787 |
| `npm run typecheck` | Revisión de tipos |
| `npx wrangler tail` | Ver logs en vivo del Worker publicado |
