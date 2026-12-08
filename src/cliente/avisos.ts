import { useEffect } from 'preact/hooks';

let ctx: AudioContext | null = null;

/** iOS solo permite sonido después de un toque del usuario: se llama en el primer toque. */
export function desbloquearAudio() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (AC) ctx = new AC();
  }
  void ctx?.resume();
}

export function sonarTurno() {
  if (!ctx || ctx.state !== 'running') return;
  const t = ctx.currentTime;
  for (const [d, f] of [[0, 660], [0.17, 880]]) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + d);
    g.gain.exponentialRampToValueAtTime(0.25, t + d + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.15);
    o.connect(g).connect(ctx.destination);
    o.start(t + d);
    o.stop(t + d + 0.16);
  }
}

/** Android vibra; iPhone no tiene API de vibración (se compensa con destello en pantalla). */
export const vibrar = () => navigator.vibrate?.([120, 60, 120]);

/** Mantiene la pantalla encendida mientras `activo` (Wake Lock API, Safari ≥ 16.4 y Chrome). */
export function usePantallaEncendida(activo: boolean) {
  useEffect(() => {
    if (!activo || !('wakeLock' in navigator)) return;
    let lock: WakeLockSentinel | null = null, vivo = true;
    const pedir = async () => {
      try { if (vivo && !document.hidden) lock = await navigator.wakeLock.request('screen'); } catch { /* sin permiso */ }
    };
    const alVolver = () => { if (!document.hidden) void pedir(); };
    void pedir();
    document.addEventListener('visibilitychange', alVolver);
    return () => { vivo = false; document.removeEventListener('visibilitychange', alVolver); void lock?.release(); };
  }, [activo]);
}
