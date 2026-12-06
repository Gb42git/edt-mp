// compare.mjs — comparaison visuelle A/B des 4 variantes (original CDN vs statique).
// Usage : node compare.mjs <urlA> <urlB> <dossierSortie>
// Sortie : code 0 si tous les écarts sont sous les seuils (gate < 0,5 %, app < 3 %).
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

const [urlA, urlB, outDir] = process.argv.slice(2);
const PW = { v2: process.env.EDT_PW_V2, v3: process.env.EDT_PW_V3, v4: process.env.EDT_PW_V4, tv: process.env.EDT_PW_TV };
const SEUILS = { gate: 0.5, app: 3.0 };
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();

async function shots(base, v, tag) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/${v}/`, { timeout: 30000 });
  await page.waitForSelector('#pw', { timeout: 20000 });
  await page.screenshot({ path: `${outDir}/${v}-${tag}-gate.png` });
  await page.fill('#pw', PW[v]);
  await page.click('#go');
  await page.waitForFunction(() => document.getElementById('lock')?.style.display === 'none' || document.getElementById('err')?.style.display === 'block', null, { timeout: 45000 });
  await page.waitForSelector('#root:not([style*="display: none"])', { state: 'attached', timeout: 20000 });
  await page.waitForTimeout(8000); // laisser les flux ADE se charger des deux côtés
  await page.screenshot({ path: `${outDir}/${v}-${tag}-app.png` });
  await ctx.close();
}

function pct(pa, pb, out) {
  const A = PNG.sync.read(readFileSync(pa));
  const B = PNG.sync.read(readFileSync(pb));
  if (A.width !== B.width || A.height !== B.height) throw new Error(`tailles différentes : ${pa} ${A.width}x${A.height} vs ${pb} ${B.width}x${B.height}`);
  const D = new PNG({ width: A.width, height: A.height });
  const bad = pixelmatch(A.data, B.data, D.data, A.width, A.height, { threshold: 0.1 });
  writeFileSync(out, PNG.sync.write(D));
  return (bad / (A.width * A.height)) * 100;
}

const result = [];
let ok = true;
for (const v of Object.keys(PW)) {
  await shots(urlA, v, 'A');
  await shots(urlB, v, 'B');
  const dg = pct(`${outDir}/${v}-A-gate.png`, `${outDir}/${v}-B-gate.png`, `${outDir}/${v}-diff-gate.png`);
  const da = pct(`${outDir}/${v}-A-app.png`, `${outDir}/${v}-B-app.png`, `${outDir}/${v}-diff-app.png`);
  const pass = dg < SEUILS.gate && da < SEUILS.app;
  ok = ok && pass;
  result.push({ v, gate_pct: +dg.toFixed(3), app_pct: +da.toFixed(3), pass });
}
await browser.close();
console.log('AB : ' + JSON.stringify(result));
if (!ok) { console.error('AB : ÉCHEC — écart visuel au-dessus des seuils, rien n\'est poussé.'); process.exit(1); }
console.log('AB : OK — rendus équivalents, bascule autorisée.');
