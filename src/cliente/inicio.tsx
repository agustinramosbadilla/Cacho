import { useState } from 'preact/hooks';
import { Dado } from './componentes';
import { guardado, miToken } from './util';

export function Inicio({ ir }: { ir: (r: string) => void }) {
  const [codigo, setCodigo] = useState('');
  const [msg, setMsg] = useState('');
  const [cargando, setCargando] = useState(false);
  const ultima = guardado.get<string | null>('ultimaSala', null);

  async function crear() {
    setCargando(true); setMsg('');
    try {
      const r = await fetch('/api/sala', { method: 'POST', body: JSON.stringify({ token: miToken() }) }).then((x) => x.json());
      if (r.codigo) ir(`/sala/${r.codigo}`);
      else setMsg(r.error ?? 'No se pudo crear la sala');
    } catch { setMsg('Sin conexión'); }
    setCargando(false);
  }

  async function unirse(e: Event) {
    e.preventDefault();
    const c = codigo.trim().toUpperCase();
    if (!/^[A-Z]{4,5}$/.test(c)) return setMsg('El código tiene 4 o 5 letras');
    ir(`/sala/${c}`);
  }

  return (
    <main class="inicio">
      <div class="logo">
        {[1, 6, 3, 5, 2].map((v, i) => <Dado v={v} t={44} clase={`gira g${i}`} />)}
      </div>
      <h1>Cacho</h1>
      <p class="sub">Dudo chileno con amigos, desde el celular.</p>
      <button class="btn primario grande" disabled={cargando} onClick={crear}>{cargando ? 'Creando…' : 'Crear sala'}</button>
      <form class="unirse" onSubmit={unirse}>
        <input
          value={codigo} maxLength={5} placeholder="CÓDIGO" autoCapitalize="characters" autoComplete="off"
          onInput={(e) => setCodigo((e.target as HTMLInputElement).value.toUpperCase().replace(/[^A-Z]/g, ''))}
        />
        <button class="btn grande" type="submit">Unirse</button>
      </form>
      {ultima && <button class="btn enlace" onClick={() => ir(`/sala/${ultima}`)}>Volver a la sala {ultima}</button>}
      {msg && <p class="aviso-error">{msg}</p>}
    </main>
  );
}
