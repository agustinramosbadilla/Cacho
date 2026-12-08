// Prueba de integración contra un servidor real (wrangler dev o el deploy).
// Uso: BASE=http://localhost:8787 node test/integracion.mjs
// Para que sea rápida, levantar el servidor con: --var REVELACION_MS:300 --var GRACIA_MS:1500
import assert from 'node:assert/strict';

const BASE = process.env.BASE ?? 'http://localhost:8787';
const WSB = BASE.replace(/^http/, 'ws');
const tok = (n) => `${n}-${crypto.randomUUID()}`;
let fallas = 0;
const paso = (t) => console.log('✔', t);

function cliente(nombre, codigo, token = tok(nombre)) {
  const c = { nombre, token, estado: null, errores: [], expulsado: false, espera: [] };
  c.conectar = () => new Promise((ok, mal) => {
    c.ws = new WebSocket(`${WSB}/ws/${codigo}`);
    c.ws.onopen = () => { c.enviar({ t: 'hola', token }); ok(); };
    c.ws.onerror = mal;
    c.ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.t === 'estado') { c.estado = m; revisarSeguridad(c); }
      if (m.t === 'error') c.errores.push(m.msg);
      if (m.t === 'expulsado') c.expulsado = true;
      c.espera = c.espera.filter((w) => !w());
    };
  });
  c.enviar = (m) => c.ws.send(JSON.stringify(m));
  c.cerrar = () => new Promise((ok) => { c.ws.onclose = ok; c.ws.close(); });
  c.esperar = (pred, ms = 8000, que = 'condición') => new Promise((ok, mal) => {
    const t = setTimeout(() => mal(new Error(`${c.nombre}: timeout esperando ${que}`)), ms);
    const w = () => { try { if (c.estado && pred(c.estado)) { clearTimeout(t); ok(c.estado); return true; } } catch {} return false; };
    if (!w()) c.espera.push(w);
  });
  c.error = async (accion) => {
    const n = c.errores.length; accion();
    await new Promise((r) => setTimeout(r, 300));
    return c.errores[n];
  };
  return c;
}

/** Ningún cliente puede ver dados ajenos fuera de la revelación (salvo obligado abierto). */
function revisarSeguridad(c) {
  const p = c.estado.partida;
  if (!p || p.fase !== 'apostando' || p.obligado) return;
  const vistos = Object.keys(p.dadosVisibles);
  const juega = c.estado.yo.id && p.jugadores.some((j) => j.id === c.estado.yo.id && j.dados > 0);
  try { assert.deepEqual(vistos, juega ? [c.estado.yo.id] : []); }
  catch { fallas++; console.error('✘ FUGA de dados hacia', c.nombre, vistos); }
}

/** El jugador de turno juega: abre con la mínima, o duda / sube al azar. */
function jugarTurno(c) {
  const p = c.estado.partida, yo = p.yo;
  if (yo.eligeModo) return c.enviar({ t: 'accion', version: p.version, accion: { tipo: 'modoObligado', modo: 'abierto' } });
  const minimos = Object.entries(yo.minimos).filter(([, v]) => v !== null);
  let accion;
  if (p.apuesta && !yo.errorDudar && (Math.random() < 0.5 || !minimos.length)) accion = { tipo: 'dudar' };
  else { const [pinta, cantidad] = minimos[Math.floor(Math.random() * minimos.length)]; accion = { tipo: 'apostar', cantidad, pinta: +pinta }; }
  c.enviar({ t: 'accion', version: p.version, accion });
}

const deTurno = (cs) => cs.find((c) => c.estado?.partida?.yo);

async function main() {
  // --- creación de sala ---
  const tokA = tok('A');
  const r = await fetch(`${BASE}/api/sala`, { method: 'POST', body: JSON.stringify({ token: tokA }) }).then((x) => x.json());
  assert.match(r.codigo, /^[A-Z]{5}$/);
  assert.equal((await fetch(`${BASE}/api/sala/${r.codigo}`).then((x) => x.json())).existe, true);
  assert.equal((await fetch(`${BASE}/api/sala/ZZZZY`).then((x) => x.json())).existe, false);
  paso(`sala creada ${r.codigo}`);

  const A = cliente('A', r.codigo, tokA), B = cliente('B', r.codigo), C = cliente('C', r.codigo), D = cliente('D', r.codigo);
  const todos = [A, B, C, D];
  await Promise.all(todos.map((c) => c.conectar()));
  await A.esperar((e) => e.yo.anfitrion, 3000, 'ser anfitrión');
  paso('4 clientes conectados; A es anfitrión');

  // --- lobby ---
  assert.match(await B.error(() => B.enviar({ t: 'config', config: { dadosIniciales: 3 } })), /Solo el anfitrión/);
  assert.match(await A.error(() => A.enviar({ t: 'iniciar' })), /al menos 3/);
  A.enviar({ t: 'sentarse', asiento: 0, apodo: 'Ana' });
  B.enviar({ t: 'sentarse', asiento: 2, apodo: 'Beto' });
  await B.esperar((e) => e.yo.asiento === 2);
  assert.match(await C.error(() => C.enviar({ t: 'sentarse', asiento: 2, apodo: 'Caro' })), /ocupado/);
  C.enviar({ t: 'sentarse', asiento: 5, apodo: 'Caro' });
  A.enviar({ t: 'config', config: { dadosIniciales: 3, tiempoTurno: 0, calzar: 'libre' } });
  await D.esperar((e) => e.config.dadosIniciales === 3 && e.asientos.filter(Boolean).length === 3);
  paso('asientos 0, 2 y 5 ocupados; reglas cambiadas por el anfitrión; validaciones del lobby OK');

  // --- inicio ---
  A.enviar({ t: 'iniciar' });
  await Promise.all(todos.map((c) => c.esperar((e) => e.partida?.fase === 'apostando')));
  assert.deepEqual(D.estado.partida.dadosVisibles, {});
  assert.match(await D.error(() => D.enviar({ t: 'sentarse', asiento: 1, apodo: 'Dani' })), /partida en curso/);
  paso('partida iniciada; D queda de espectador y no ve dados');

  const jugadores = [A, B, C];
  // --- fuera de turno ---
  const noTurno = jugadores.find((c) => !c.estado.partida.yo);
  assert.match(await noTurno.error(() => noTurno.enviar({ t: 'accion', version: noTurno.estado.partida.version, accion: { tipo: 'apostar', cantidad: 1, pinta: 2 } })), /No es tu turno/);
  paso('acción fuera de turno rechazada');

  // --- idempotencia (doble toque) ---
  let t = deTurno(jugadores);
  const v = t.estado.partida.version;
  const doble = { t: 'accion', version: v, accion: { tipo: 'apostar', cantidad: 1, pinta: 2 } };
  t.enviar(doble); t.enviar(doble);
  await new Promise((r) => setTimeout(r, 500));
  assert.equal(A.estado.partida.historial.length, 1);
  assert.equal(A.estado.partida.version, v + 1);
  paso('doble toque: se aplicó una sola vez');

  // --- reconexión ---
  const dadosAntes = JSON.stringify(B.estado.partida.dadosVisibles);
  await B.cerrar();
  await A.esperar((e) => !e.asientos[2].conectado, 3000, 'ver a B desconectado');
  await B.conectar();
  const eB = await B.esperar((e) => e.yo.asiento === 2 && e.partida);
  if (eB.partida.ronda === A.estado.partida.ronda && eB.partida.fase === 'apostando')
    assert.equal(JSON.stringify(eB.partida.dadosVisibles), dadosAntes);
  paso('reconexión: B recupera su asiento y sus dados');

  // --- juego automático: C se va y la partida sigue ---
  await C.cerrar();
  const rondaAntes = A.estado.partida.ronda;
  const activos = [A, B];
  const fin = Date.now() + 120_000;
  let vioAuto = false;
  while (A.estado.partida.fase !== 'terminada' && Date.now() < fin) {
    if (A.estado.plazo?.tipo === 'auto') vioAuto = true;
    t = deTurno(activos);
    if (t) { const ver = t.estado.partida.version; jugarTurno(t); await t.esperar((e) => e.partida.version !== ver, 3000, 'avance').catch(() => {}); }
    else await new Promise((r) => setTimeout(r, 100));
  }
  assert.equal(A.estado.partida.fase, 'terminada', 'la partida debió terminar');
  assert.ok(vioAuto, 'debió jugar automático por C');
  assert.ok(A.estado.partida.ronda > rondaAntes);
  const res = A.estado.partida.resolucion;
  assert.ok(res && Object.keys(res.dados).length >= 2, 'la revelación muestra todos los dados');
  paso(`partida terminada en ${A.estado.partida.ronda} rondas; ganó ${A.estado.nombres[A.estado.partida.ganador]}; C jugó en automático`);

  // --- revancha y expulsión ---
  await C.conectar();
  await C.esperar((e) => e.yo.asiento === 5);
  A.enviar({ t: 'iniciar' });
  await A.esperar((e) => e.partida?.fase === 'apostando' && e.partida.ronda === 1, 3000, 'revancha');
  paso('revancha: misma sala, mismos asientos y reglas');
  assert.match(await B.error(() => B.enviar({ t: 'expulsar', asiento: 5 })), /Solo el anfitrión/);
  A.enviar({ t: 'expulsar', asiento: 5 });
  await A.esperar((e) => e.asientos[5] === null);
  await new Promise((r) => setTimeout(r, 200));
  assert.ok(C.expulsado);
  const cId = Object.entries(A.estado.nombres).find(([, n]) => n === 'Caro')[0];
  assert.equal(A.estado.partida.jugadores.find((j) => j.id === cId).dados, 0);
  paso('expulsión: C queda eliminado y su asiento libre');

  // --- traspaso de anfitrión ---
  A.enviar({ t: 'pararse' });
  await B.esperar((e) => e.yo.anfitrion, 3000, 'B anfitrión');
  paso('A se va: el anfitrión pasa a B (siguiente sentado)');

  todos.forEach((c) => c.ws.close());
  if (fallas) throw new Error(`${fallas} fugas de dados detectadas`);
  console.log('\nTODO OK');
}

main().catch((e) => { console.error('✘', e.message); process.exit(1); });
