// Configuración de la partida. El primer valor de cada lista es el default.
export const OPCIONES = {
  dadosIniciales: [5, 3, 4, 6],
  sentido: ['eligeAbridor', 'horario', 'antihorario'],
  pasoAses: ['mitadArriba', 'mitadAbajoMas1'],
  abrirEnAses: [false, true],
  calzar: ['restringido', 'libre', 'desactivado'],
  obligado: [true, false],
  obligadoVision: ['elige', 'abierto', 'cerrado'],
  asesComodinObligado: [false, true],
  tiempoTurno: [60, 0, 30, 90],
  alVencer: ['auto', 'saltar'],
  reservaAsiento: [90, 60, 180],
} as const;

type Opciones = typeof OPCIONES;
export type Config = { -readonly [K in keyof Opciones]: Opciones[K][number] };

export const CONFIG_DEFAULT: Config = Object.fromEntries(
  Object.entries(OPCIONES).map(([k, v]) => [k, v[0]]),
) as Config;

/** Toma cualquier objeto (p. ej. lo que manda un cliente) y devuelve una config válida. */
export function normalizarConfig(x: unknown): Config {
  const c = { ...CONFIG_DEFAULT } as Record<string, unknown>;
  if (x && typeof x === 'object') {
    for (const [k, valores] of Object.entries(OPCIONES)) {
      const v = (x as Record<string, unknown>)[k];
      if ((valores as readonly unknown[]).includes(v)) c[k] = v;
    }
  }
  return c as Config;
}
