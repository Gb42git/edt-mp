// compare.mjs v2 — comparaison A/B (CDN vs statique) : captures + styles calculés.
// Usage : node compare.mjs <urlA> <urlB> <dossierSortie>
// Étapes par variante : déverrouillage, capture gate + app, DUMP des styles
// calculés de tous les éléments (des deux côtés), puis :
//   1. diff pixel (gate < 0,5 %, app < 3 %)
//   2. diff des styles calculés → imprimé dans le log (propriétés divergentes)
// Code 0 uniquement si tous les écarts pixel sont sous les seuils.
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

const [urlA, urlB, outDir] = process.argv.slice(2);
const PW = { v2: process.env.EDT_PW_V2, v3: process.env.EDT_PW_V3, v4: process.env.EDT_PW_V4, tv: process.env.EDT_PW_TV };
const SEUILS = { gate: 0.5, app: 3.0 };
const PROPS = ['display', 'grid-template-columns', 'position', 'color', 'background-color', 'font-size', 'font-weight', 'width', 'height', 'overflow', 'flex-direction', 'gap', 'padding', 'margin', 'border-color', 'z-index', 'opacity'];
mkdirSync(outDir, { recursive: true });
const browser = await chromium.launch();

async function session(base, v, tag) {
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
  const dump = await page.evaluate((props) => {
    const els = [...document.querySelectorAll('*')].slice(0, 3000);
    return els.map((e, i) => {
      const cs = getComputedStyle(e);
      const o = { i, tag: e.tagName, cls: (typeof e.className === 'string' ? e.className : '').slice(0, 100) };
      for (const p of props) o[p] = cs.getPropertyValue(p);
      return o;
    });
  }, PROPS);
  await ctx.close();
  return dump;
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

function styleDiff(dumpA, dumpB, max = 12) {
  const out = [];
  if (dumpA.length !== dumpB.length) out.push({ attention: `nombre d'éléments différent : A=${dumpA.length} B=${dumpB.length}` });
  const n = Math.min(dumpA.length, dumpB.length);
  for (let i = 0; i < n && out.length < max; i++) {
    const a = dumpA[i], b = dumpB[i];
    if (a.tag !== b.tag) { out.push({ i, divergence: `tag A=${a.tag} B=${b.tag}` }); continue; }
    const props = {};
    for (const p of PROPS) if (a[p] !== b[p]) props[p] = [a[p], b[p]];
    if (Object.keys(props).length) out.push({ i, tag: a.tag, cls: a.cls, props });
  }
  return out;
}

const result = [];
let ok = true;
for (const v of Object.keys(PW)) {
  const dA = await session(urlA, v, 'A');
  const dB = await session(urlB, v, 'B');
  const dg = pct(`${outDir}/${v}-A-gate.png`, `${outDir}/${v}-B-gate.png`, `${outDir}/${v}-diff-gate.png`);
  const da = pct(`${outDir}/${v}-A-app.png`, `${outDir}/${v}-B-app.png`, `${outDir}/${v}-diff-app.png`);
  const pass = dg < SEUILS.gate && da < SEUILS.app;
  ok = ok && pass;
  console.log(`STYLE_DIFF ${v} : ${JSON.stringify(styleDiff(dA, dB))}`);
  result.push({ v, gate_pct: +dg.toFixed(3), app_pct: +da.toFixed(3), pass });
}
await browser.close();
console.log('AB : ' + JSON.stringify(result));
if (!ok) { console.error("AB : ÉCHEC — écart visuel au-dessus des seuils, rien n'est poussé."); process.exit(1); }
console.log('AB : OK — rendus équivalents, bascule autorisée.');
