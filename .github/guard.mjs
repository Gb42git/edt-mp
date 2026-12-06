#!/usr/bin/env node
// guard.mjs — CI de garde du site public (phase 1 sécurité).
// Échoue si un fichier publié contient :
//   - un blob chiffré historique (const DATA="…") ;
//   - un champ "teacher":"<valeur>" (données nominatives) ;
//   - une adresse e-mail ;
//   - un littéral base64 géant (>= 50 000 caractères : blob chiffré/données embarquées) ;
//   - un flux ICS embarqué (BEGIN:VCALENDAR) ;
//   - ou un fichier de plus de 1 Mo (aucun fichier du site ne doit dépasser ce seuil).
// Vérifie aussi que chaque variante (v2/v3/v4/tv) référence bien un bundle existant.
// Usage : node .github/guard.mjs [racine du site, défaut "."]
import { readdirSync, statSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = process.argv[2] || '.';
const MAX_BYTES = 1024 * 1024; // 1 Mo
const VARIANTS = ['v2', 'v3', 'v4', 'tv'];
const errors = [];

const walk = (dir, out = []) => {
  for (const name of readdirSync(dir)) {
    // .github/ est la CONFIGURATION de la CI, pas du contenu du site : ses scripts
    // citent légitimement les motifs interdits (ex. la chaîne de détection elle-même)
    // et ne doivent pas être analysés comme des données publiées.
    if (name === '.git' || name === 'node_modules' || name === '.github') continue;
    const p = join(dir, name);
    const st = statSync(p);
    if (st.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
};

const files = walk(ROOT);

// 1. Contenu interdit + taille
for (const f of files) {
  const size = statSync(f).size;
  if (size > MAX_BYTES) errors.push(`TAILLE : ${f} fait ${size} octets (> 1 Mo)`);
  if (size > 8 * 1024 * 1024) continue; // binaire énorme : pas de lecture texte
  let txt;
  try { txt = readFileSync(f, 'utf8'); } catch { continue; }
  if (typeof txt !== 'string') continue;
  if (txt.includes('const DATA="')) errors.push(`BLOB CHIFFRÉ (const DATA=") : ${f}`);
  const teacher = txt.match(/"teacher"\s*:\s*"[^"]+"/);
  if (teacher) errors.push(`CHAMP "teacher" AVEC VALEUR (${teacher[0].slice(0, 40)}…) : ${f}`);
  const email = txt.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/);
  if (email) errors.push(`E-MAIL (${email[0]}) : ${f}`);
  const b64 = txt.match(/[A-Za-z0-9+/]{50000,}={0,2}/);
  if (b64) errors.push(`LITTÉRAL BASE64 GÉANT (${b64[0].length} caractères) : ${f}`);
  // Le code du parseur ICS cite légitimement BEGIN:VCALENDAR/VEVENT (1 à 6 fois) :
  // un FLUX réel embarqué contient des dizaines d'événements. Seuil : 10 VEVENT.
  const vevents = (txt.match(/BEGIN:VEVENT/g) ?? []).length;
  if (vevents >= 10) errors.push(`FLUX ICS EMBARQUÉ (${vevents} VEVENT) : ${f}`);
}

// 2. Chaque index.html référence un bundle existant (index + pré-cache SW)
for (const v of VARIANTS) {
  const idx = join(ROOT, v, 'index.html');
  if (!existsSync(idx)) { errors.push(`VARIANTE ${v} : index.html absent`); continue; }
  const html = readFileSync(idx, 'utf8');
  const m = html.match(/app-\d{8}-\d{4}\.js/);
  if (!m) { errors.push(`VARIANTE ${v} : aucun bundle app-<stamp>.js référencé dans index.html`); continue; }
  if (!existsSync(join(ROOT, v, m[0]))) errors.push(`VARIANTE ${v} : bundle référencé ${m[0]} ABSENT du dépôt`);
  const sw = join(ROOT, v, 'sw.js');
  if (existsSync(sw)) {
    const swTxt = readFileSync(sw, 'utf8');
    if (!swTxt.includes(m[0])) errors.push(`VARIANTE ${v} : sw.js ne pré-cache pas le bundle ${m[0]}`);
  } else {
    errors.push(`VARIANTE ${v} : sw.js absent`);
  }
  if (!existsSync(join(ROOT, v, 'app.js'))) errors.push(`VARIANTE ${v} : app.js (copie liens directs) absent`);
}

if (errors.length) {
  console.error('GUARDE : ÉCHEC — ' + errors.length + ' problème(s) :');
  for (const e of errors) console.error('  ✗ ' + e);
  process.exit(1);
}
console.log('GUARDE : OK — ' + files.length + ' fichiers scannés, aucune donnée interdite, 4 variantes cohérentes.');
