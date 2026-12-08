// Incrusta la UI compilada (dist/) dentro del Worker: genera src/servidor/estaticos.ts.
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, extname } from 'node:path';

const TIPOS = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json' };
const archivos = {};
(function recorrer(dir) {
  for (const n of readdirSync(dir)) {
    const ruta = join(dir, n);
    if (statSync(ruta).isDirectory()) recorrer(ruta);
    else {
      const tipo = TIPOS[extname(n)];
      if (!tipo) throw new Error(`Tipo de archivo no soportado: ${n}`);
      archivos['/' + relative('dist', ruta).replaceAll('\\', '/')] = { tipo, cuerpo: readFileSync(ruta, 'utf8') };
    }
  }
})('dist');
writeFileSync('src/servidor/estaticos.ts',
  '// GENERADO por scripts/empaquetar.mjs: no editar.\nexport const ESTATICOS: Record<string, { tipo: string; cuerpo: string }> = ' + JSON.stringify(archivos) + ';\n');
console.log(`UI incrustada: ${Object.keys(archivos).length} archivos`);
