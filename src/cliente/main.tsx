import { render } from 'preact';
import { useEffect, useState } from 'preact/hooks';
import { Inicio } from './inicio';
import { SalaPantalla } from './sala';
import './estilos.css';

function App() {
  const [ruta, setRuta] = useState(location.pathname);
  useEffect(() => {
    const f = () => setRuta(location.pathname);
    addEventListener('popstate', f);
    return () => removeEventListener('popstate', f);
  }, []);
  const ir = (r: string) => { history.pushState(null, '', r); setRuta(r); };
  const m = ruta.match(/^\/sala\/([A-Za-z]{4,5})\/?$/);
  return m ? <SalaPantalla key={m[1]} codigo={m[1].toUpperCase()} ir={ir} /> : <Inicio ir={ir} />;
}

render(<App />, document.getElementById('app')!);
