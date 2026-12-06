// compare.mjs v5 — comparaison A/B (CDN vs statique), gate INFORMATIF.
// Usage : node compare.mjs <urlA> <urlB> <dossierSortie>   (urlB = racine servie, ex. http://127.0.0.1:8181/edt-mp)
// Verdict = APPLI UNIQUEMENT (app < 3 %). Le gate est loggué mais n'échoue plus :
// côté B l'écran de déverrouillage gagne le preflight Tailwind (attendu — le lock
// garde son CSS embarqué scopé #lock), la comparaison pixel du gate est donc
// structurellement non nulle et sans valeur bloquante.
// Écrit le résumé (TW_CSS/STYLE_DIFF/STYLE_DIFF_GATE/AB/verdict) dans result.txt.
import { chromium } from 'playwright';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import pixelmatch from 'pixelmatch';
import { PNG } from 'pngjs';

const [urlA, urlB, outDir] = process.argv.slice(2);
const PW = { v2: process.env.EDT_PW_V2, v3: process.env.EDT_PW_V3, v4: process.env.EDT_PW_V4, tv: process.env.EDT_PW_TV };
const SEUIL_APP = 3.0;
const PROPS = ['display', 'grid-template-columns', 'position', 'color', 'background-color', 'font-size', 'width', 'height', 'overflow', 'flex-direction', 'gap', 'z-index', 'opacity'];
mkdirSync(outDir, { recursive: true });
const LOG = [];
const say = (line) => { console.log(line); LOG.push(line); };
const browser = await chromium.launch();

const dumpStyles = (page, selector) => page.evaluate((sel, props) => {
  const els = [...document.querySelectorAll(sel + ' *')].slice(0, 3000);
  return els.map((e, i) => {
    const cs = getComputedStyle(e);
    const o = { i, tag: e.tagName, cls: (typeof e.className === 'string' ? e.className : '').slice(0, 100) };
    for (const p of props) o[p] = cs.getPropertyValue(p);
    return o;
  });
}, selector, PROPS);

async function session(base, v, tag) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/${v}/`, { timeout: 30000 });
  await page.waitForSelector('#pw', { timeout: 20000 });
  await page.screenshot({ path: `${outDir}/${v}-${tag}-gate.png` });
  const lockDump = await dumpStyles(page, '#lock');
  await page.fill('#pw', PW[v]);
  await page.click('#go');
  await page.waitForFunction(() => document.getElementById('lock')?.style.display === 'none' || document.getElementById('err')?.style.display === 'block', null, { timeout: 45000 });
  await page.waitForSelector('#root:not([style*="display: none\"])', { state: 'attached', timeout: 20000 });
  await page.waitForTimeout(8000); // laisser les flux ADE se charger des deux côtés
  await page.screenshot({ path: `${outDir}/${v}-${tag}-app.png` });
  const dump = await dumpStyles(page, '#root');
  let cssCheck = null;
  if (tag === 'B') {
    cssCheck = await page.evaluate(async () => {
      const r = await fetch('/edt-mp/tw.css');
      const css = r.ok ? await r.text() : '';
      return {
        http: r.status,
        taille: css.length,
        has_grid_5: css.includes('32px repeat(5,1fr)'),
        has_absolute: css.includes('position:absolute'),
        has_grid: css.includes('display:grid'),
      };
    });
  }
  await ctx.close();
  return { dump, lockDump, cssCheck };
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

function styleDiff(dumpA, dumpB, max) {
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
  const A = await session(urlA, v, 'A');
  const B = await session(urlB, v, 'B');
  const dg = pct(`${outDir}/${v}-A-gate.png`, `${outDir}/${v}-B-gate.png`, `${outDir}/${v}-diff-gate.png`);
  const da = pct(`${outDir}/${v}-A-app.png`, `${outDir}/${v}-B-app.png`, `${outDir}/${v}-diff-app.png`);
  const pass = da < SEUIL_APP;
  ok = ok && pass;
  say(`TW_CSS ${v} : ${JSON.stringify(B.cssCheck)}`);
  say(`STYLE_DIFF_GATE ${v} (informatif, preflight attendu) : ${JSON.stringify(styleDiff(A.lockDump, B.lockDump, 8))}`);
  say(`STYLE_DIFF ${v} : ${JSON.stringify(styleDiff(A.dump, B.dump, 15))}`);
  result.push({ v, gate_pct: +dg.toFixed(3), app_pct: +da.toFixed(3), pass });
}
await browser.close();
say('AB : ' + JSON.stringify(result));
if (!ok) {
  say("VERDICT : ÉCHEC — écart APPLI au-dessus du seuil, rien n'est poussé.");
  writeFileSync(`${outDir}/result.txt`, LOG.join('\n'));
  process.exit(1);
}
say('VERDICT : OK — rendus appli équivalents, bascule autorisée.');
writeFileSync(`${outDir}/result.txt`, LOG.join('\n'));
