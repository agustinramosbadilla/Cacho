/** Devuelve un entero uniforme en [0, n). */
export type Rng = (n: number) => number;

/** RNG criptográfico con muestreo por rechazo (sin sesgo de módulo). */
export const rngCripto: Rng = (n) => {
  const limite = Math.floor(0x100000000 / n) * n;
  const buf = new Uint32Array(1);
  do crypto.getRandomValues(buf);
  while (buf[0] >= limite);
  return buf[0] % n;
};

/** RNG determinista (mulberry32) para tests y simulaciones. */
export function rngSemilla(semilla: number): Rng {
  let a = semilla >>> 0;
  return (n) => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
}
