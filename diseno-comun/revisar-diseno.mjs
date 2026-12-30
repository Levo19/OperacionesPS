// Avisa si la pieza de diseño común se separa entre hotel, muelle y panel.
//   node diseno-comun/revisar-diseno.mjs            comprueba (sale 1 si algo no coincide)
//   node revisar-diseno.mjs --sellar                solo en la carpeta canónica: vuelve a anotar las huellas
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const AQUI = path.dirname(fileURLToPath(import.meta.url));
const CANONICA = 'C:/Users/ISO/_archivo/ps-renovacion/diseno-comun';
const COPIAS = [...['MunayOps', 'OperacionesPS', 'PS'].map((r) => `C:/Users/ISO/orca/workspaces/${r}/diseno-b/diseno-comun`), 'C:/Users/ISO/_archivo/ps-renovacion/entrada/sitio/diseno-comun'];
const TEXTO = /\.(css|js|mjs|mts|md|txt)$/;

function huellas(dir) {
  const out = {};
  const ver = (sub) => {
    for (const e of fs.readdirSync(path.join(dir, sub), { withFileTypes: true })) {
      const r = sub ? `${sub}/${e.name}` : e.name;
      if (e.isDirectory()) ver(r);
      else if (r !== 'HUELLAS.json') {
        let b = fs.readFileSync(path.join(dir, r));
        if (TEXTO.test(r)) b = Buffer.from(b.toString('utf8').replace(/\r\n/g, '\n'));
        out[r] = crypto.createHash('sha256').update(b).digest('hex').slice(0, 16);
      }
    }
  };
  ver('');
  return Object.fromEntries(Object.entries(out).sort());
}

if (process.argv.includes('--sellar')) {
  fs.writeFileSync(path.join(AQUI, 'HUELLAS.json'), JSON.stringify(huellas(AQUI), null, 2) + '\n');
  console.log('huellas anotadas');
  process.exit(0);
}
const anotadas = JSON.parse(fs.readFileSync(path.join(AQUI, 'HUELLAS.json'), 'utf8'));
let mal = 0;
const comparar = (dir) => {
  const h = huellas(dir);
  const distintos = [...new Set([...Object.keys(h), ...Object.keys(anotadas)])].filter((k) => h[k] !== anotadas[k]);
  if (distintos.length) { mal++; console.error(`SEPARADA  ${dir}: ${distintos.join(', ')}`); }
  else console.log(`igual     ${dir} (${Object.keys(h).length} archivos)`);
};
comparar(AQUI);
for (const d of [CANONICA, ...COPIAS]) if (fs.existsSync(d) && path.resolve(d) !== AQUI) comparar(d);
process.exit(mal ? 1 : 0);
