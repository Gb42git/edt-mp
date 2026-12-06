// patch-gates.mjs — bascule CDN Tailwind → CSS statique (one-shot 166y).
// Usage : node patch-gates.mjs <racine>   (modifie les 4 gates + 4 sw.js SUR PLACE)
// Échoue (sans rien écrire) si un motif attendu est introuvable ou multiple.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.argv[2] || '.';
const VARIANTS = ['v2', 'v3', 'v4', 'tv'];
const LINK = '\n  <link rel="stylesheet" href="/edt-mp/tw.css">';
const RETRY = "  if (typeof window !== 'undefined' && !window.tailwind) loadScript(TW_CDN).catch(()=>{});\n";

let n = 0;
for (const v of VARIANTS) {
  const p = join(ROOT, v, 'index.html');
  let t = readFileSync(p, 'utf8');
  const once = (label, from, to = '') => {
    const i = t.indexOf(from);
    if (i < 0 || t.indexOf(from, i + from.length) >= 0) throw new Error(`${v}/index.html : motif « ${label} » introuvable ou multiple`);
    t = t.slice(0, i) + to + t.slice(i + from.length);
    n++;
  };
  once('<head>', '<head>', '<head>' + LINK);
  once('const TW_CDN', "  const TW_CDN = 'https://cdn.tailwindcss.com';\n");
  once('loadScript(TW_CDN)', '  loadScript(TW_CDN).catch(()=>{});\n');
  // bloc commentaire SUITE 162 (course CDN/timeout, désormais sans objet) + retry :
  const c1 = t.indexOf('  // SUITE 162 : au PREMIER rechargement');
  const c2 = t.indexOf(RETRY);
  if (c1 < 0 || c2 < 0 || c2 < c1 || t.indexOf('// SUITE 162', c1 + 5) >= 0) throw new Error(v + '/index.html : bloc 162/retry introuvable ou multiple');
  t = t.slice(0, c1) + t.slice(c2 + RETRY.length);
  n++;
  writeFileSync(p, t);
}
for (const v of VARIANTS) {
  const p = join(ROOT, v, 'sw.js');
  let t = readFileSync(p, 'utf8');
  const from = "'https://cdn.tailwindcss.com'";
  const i = t.indexOf(from);
  if (i < 0 || t.indexOf(from, i + from.length) >= 0) throw new Error(v + '/sw.js : CDN introuvable ou multiple');
  t = t.slice(0, i) + "'/edt-mp/tw.css'" + t.slice(i + from.length);
  writeFileSync(p, t);
  n++;
}
console.log('PATCH : OK — ' + n + ' modifications (4 gates, 4 sw)');
