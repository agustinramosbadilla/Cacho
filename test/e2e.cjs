// Prueba E2E con navegador: 3 celulares juegan una partida completa tocando la UI.
// Uso: BASE=http://localhost:8787 SHOTS=/ruta/capturas node test/e2e.cjs
const { chromium } = require('playwright');
const BASE = process.env.BASE ?? 'http://localhost:8787';
const SHOTS = process.env.SHOTS ?? '/tmp';

(async () => {
  const browser = await chromium.launch();
  const errores = [];
  const nuevo = async (nombre) => {
    const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    page.on('console', (m) => m.type() === 'error' && errores.push(`${nombre}: ${m.text()}`));
    page.on('pageerror', (e) => errores.push(`${nombre}: ${e.message}`));
    page.nombre = nombre;
    return page;
  };
  const shot = (p, n) => p.screenshot({ path: `${SHOTS}/${n}.png`, fullPage: true });

  const A = await nuevo('Ana'), B = await nuevo('Beto'), C = await nuevo('Caro');
  await A.goto(BASE);
  await shot(A, '01-inicio');
  await A.click('text=Crear sala');
  await A.waitForURL(/\/sala\/[A-Z]{5}$/);
  const codigo = A.url().split('/').pop();
  console.log('sala', codigo);

  // A se sienta desde el menú de anfitrión y agrega un bot experto
  await A.fill('.campo input', A.nombre);
  await A.click('.asiento.vacio >> nth=0');
  await A.click('text=Sentarme aquí');
  await A.waitForSelector('.asiento.mio');
  await A.click('.asiento.vacio >> nth=0');
  await A.click('text=🤖 Experto');
  await A.waitForSelector('.asiento:has-text("Experto")');
  for (const p of [B, C]) {
    await p.goto(`${BASE}/sala/${codigo}`);
    await p.fill('.campo input', p.nombre);
    await p.click('.asiento.vacio >> nth=0');
    await p.waitForSelector('.asiento.mio');
  }
  await A.click('.chip-op:text-is("3")'); // 3 dados para acortar
  await A.waitForTimeout(300);
  await shot(A, '02-lobby-anfitrion');
  await shot(B, '03-lobby-invitado');
  await A.click('text=Iniciar partida');
  await B.waitForSelector('.lanzamiento');
  await B.waitForTimeout(700);
  await shot(B, '04a-cubilete');
  for (const p of [A, B, C]) await p.waitForSelector('.controles');
  await A.waitForTimeout(1800);
  await A.click('[aria-label=Emotes]');
  await A.click('.emote >> nth=0');
  await B.waitForSelector('.burbuja');
  await shot(B, '04b-emote');
  const jugadores = [A, B, C];
  const deTurno = async () => {
    for (const p of jugadores) if (await p.$('.controles.activo')) return p;
    return null;
  };
  let primeraJugada = true, capturas = 0;
  for (let i = 0; i < 600; i++) {
    if (await A.$('.ganador')) break;
    for (const p of jugadores) { const lz = await p.$('.lanzamiento'); if (lz) await lz.click().catch(() => {}); }
    const t = await deTurno();
    if (!t) { await A.waitForTimeout(200); continue; }
    if (await t.$('.btn.modo')) { await shot(t, '05b-obligado'); await t.click('.btn.modo >> nth=0'); continue; }
    if (primeraJugada) { await shot(t, '04-mi-turno'); await shot(jugadores.find((x) => x !== t), '05-esperando'); primeraJugada = false; }
    const hay = await t.$('.historial');
    const dudo = t.locator('.btn.dudo:not(.apagado)');
    const sinSubida = await t.locator('.acciones .btn.primario:has-text("No se puede subir")').count();
    if ((hay && Math.random() < 0.45 && await dudo.count()) || sinSubida) {
      await dudo.click();
      await t.waitForSelector('.revelacion, .ganador', { timeout: 5000 });
      if (capturas++ === 0) await shot(t, '06-revelacion');
    } else {
      if (Math.random() < 0.5) await t.locator('.paso').nth(1).click().catch(() => {});
      const btn = t.locator('.acciones .btn.primario');
      if (!(await btn.isEnabled())) {
        await t.waitForTimeout(500);
        if (!(await btn.isEnabled())) {
          const info = await t.evaluate(() => ({
            centro: document.querySelector('.centro')?.textContent,
            hist: document.querySelector('.historial')?.textContent,
            boton: document.querySelector('.acciones .btn.primario')?.textContent,
            pintas: [...document.querySelectorAll('.pinta')].map((b) => b.disabled),
            pasos: [...document.querySelectorAll('.paso')].map((b) => b.disabled),
          }));
          await shot(t, '99-error');
          throw new Error('Apostar deshabilitado: ' + JSON.stringify(info));
        }
      }
      await btn.click();
    }
    await t.waitForTimeout(150);
  }
  await A.waitForSelector('.ganador', { timeout: 20000 });
  await shot(A, '07-fin');
  await A.click('text=Reglas');
  await shot(A, '08-reglas');
  await browser.close();
  if (errores.length) { console.error('Errores de consola:\n' + errores.join('\n')); process.exit(1); }
  console.log('E2E OK');
})().catch((e) => { console.error(e); process.exit(1); });
