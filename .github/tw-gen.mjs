#!/usr/bin/env node
// tw-gen.mjs — SUITE 174 (palier 2, P2-c, SPEC v1 §6 — point 4 du §10 ACTÉ : commit auto).
// Régénère tw.css dans le runner GitHub Actions (réseau disponible, tailwindcss
// installé par le workflow), à partir de :
//   - content : les 4 bundles publiés + les 4 index.html (classes statiques) ;
//   - safelist : la seule classe DYNAMIQUE de l'appli, grid-cols-[32px_repeat(N,1fr)],
//     dérivée des config-*.json de la racine (N ∈ 1..maxFeuillesParPromo + marge).
// ORDRE DE GARDE : tw-check (168g) tourne SUR LE FICHIER GÉNÉRÉ AVANT TOUT COMMIT —
// si une classe utilisée manque, le workflow ÉCHOUE et rien ne bouge.
// Le commit n'a lieu QUE si tw.css change réellement (pas de boucle infinie).
// Ce fichier vit en miroir dans le privé (ci-public/tw-gen.mjs) : publier les deux.
import { readFileSync, writeFileSync, readdirSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';

const VARIANTS = ['v2', 'v3', 'v4', 'tv'];

// ---- 1. Safelist dérivée de toutes les config-*.json de la racine (union des N) ----
let maxN = 0;
const configs = readdirSync('.').filter((f) => /^config-.*\.json$/.test(f));
if (!configs.length) { console.error('tw-gen ÉCHEC : aucun fichier config-*.json à la racine'); process.exit(1); }
for (const cfgPath of configs) {
  const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
  const promos = cfg.promos || {};
  const tw = cfg.tw || {};
  let maxLeaves = 0;
  for (const k of Object.keys(promos)) {
    const tp = ((promos[k].chips || []).find((c) => c.label === 'TP') || {}).items;
    const n = Array.isArray(tp) && tp.length ? tp.length : 0;
    if (n > maxLeaves) maxLeaves = n;
  }
  if (Number.isInteger(tw.maxFeuillesParPromo) && tw.maxFeuillesParPromo !== maxLeaves) {
    console.error('tw-gen ÉCHEC : ' + cfgPath + ' incohérent (tw.maxFeuillesParPromo=' + tw.maxFeuillesParPromo + ' ≠ recalcul ' + maxLeaves + ') — re-générer la config');
    process.exit(1);
  }
  const n = (tw.maxFeuillesParPromo || maxLeaves) + (Number.isInteger(tw.marge) ? tw.marge : 0);
  console.log('safelist : ' + cfgPath + ' → maxFeuilles=' + maxLeaves + ' + marge → N ≤ ' + n);
  if (n > maxN) maxN = n;
}
if (maxN < 1) { console.error('tw-gen ÉCHEC : safelist vide (tw.marge/maxFeuilles illisibles)'); process.exit(1); }
const safelist = [];
for (let n = 1; n <= maxN; n++) safelist.push('grid-cols-[32px_repeat(' + n + ',1fr)]');

// ---- 2. Config Tailwind éphémère (content = ce qui est réellement servi) ----
const content = [];
for (const v of VARIANTS) {
  for (const f of ['index.html', 'app.js']) if (existsSync(v + '/' + f)) content.push(v + '/' + f);
}
writeFileSync('tailwind.gen.config.cjs', 'module.exports = { content: ' + JSON.stringify(content) + ', safelist: ' + JSON.stringify(safelist) + ' };\n');
writeFileSync('tw.gen.input.css', '@tailwind base;\n@tailwind components;\n@tailwind utilities;\n');

// ---- 3. Génération (moteur épinglé, même version que la boucle 166z) ----
execSync('npx tailwindcss -c tailwind.gen.config.cjs -i tw.gen.input.css -o tw.gen.css --minify', { stdio: 'inherit' });

// ---- 4. GARDE AVANT COMMIT : tw-check sur le fichier généré (168g, ordre acté) ----
execSync('node .github/tw-check.js tw.gen.css ' + VARIANTS.map((v) => v + '/app.js').join(' '), { stdio: 'inherit' });

// ---- 5. Commit automatique SI (et seulement si) tw.css change ----
if (!existsSync('tw.css') || readFileSync('tw.css', 'utf8') !== readFileSync('tw.gen.css', 'utf8')) {
  execSync('mv tw.gen.css tw.css');
  execSync('git config user.name "github-actions[bot]"');
  execSync('git config user.email "41898282+github-actions[bot]@users.noreply.github.com"');
  execSync('git add tw.css');
  execSync('git commit -m "tw-gen : tw.css régénéré (safelist dérivée de config-*.json, garde tw-check OK)"');
  execSync('git push');
  console.log('tw-gen : tw.css régénéré ET COMMITÉ.');
} else {
  console.log('tw-gen : tw.css déjà à jour — aucun commit.');
}
