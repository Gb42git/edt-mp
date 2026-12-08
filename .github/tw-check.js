#!/usr/bin/env node
// ===== ⑥-bis / SUITE 168g : GARDE-FOU tw.css — « toute classe utilisée existe dans tw.css » =====
// COMBO C (acté en discussion) : la GÉNÉRATION de tw.css reste un acte rare hors ligne
// (suite 166z) ; ce script est le CONTRÔLE DE DÉRIVE, léger et sans dépendance :
//   - il extrait les listes de classes des bundles publiés (v2/v3/v4/tv/app.js) ;
//   - pour chaque token de classe, il exige le sélecteur correspondant dans tw.css
//     (.hover\:foo:hover, .text-\[11px\], .border-slate-700\/60, .px-2\.5 …).
// Déployé en 3 endroits : (1) pipeline local AVANT publication (build-clear.sh),
// (2) miroir ci-public/ (sources privées), (3) CI publique (.github/tw-check.js)
// qui vérifie ce qui est RÉELLEMENT servi — aucune config exposée, aucun Tailwind.
//
// Usage : node tw-check.js <tw.css> <app.js> [<app.js> …]
// Sortie : liste des classes manquantes (fichier × classe) ; exit 1 si ≠ 0.

'use strict';
const fs = require('fs');

// ---- 1. Lecture et normalisation ----
const twPath = process.argv[2];
const bundles = process.argv.slice(3);
if (!twPath || bundles.length === 0) {
  console.error('Usage : node tw-check.js <tw.css> <app.js> [<app.js> …]');
  process.exit(2);
}
const tw = fs.readFileSync(twPath, 'utf8');

// Échappement CSS façon Tailwind : tout caractère non alphanumérique (hors - et _) est préfixé d'un backslash.
function escSelector(cls) {
  let out = '';
  for (const ch of cls) {
    if (/[A-Za-z0-9_-]/.test(ch)) out += ch;
    else out += '\\' + ch;
  }
  return out;
}

// ---- 2. Ancres : un littéral est une LISTE DE CLASSES si TOUS ses tokens ont une
// gueule de classe ET qu'au moins un token est manifestement Tailwind (ancre).
// Ça exclut le prose français (phrases, libellés) sans enumerer le monde.
// PIÈGE (trouvé en recette) : ancrer par simple préfixe matchait « blocked » via
// « block » (valeur d'état de synchro, pas une classe) → les préfixes exigent un
// '-' APRÈS, et les mots-clefs (flex, grid, hidden…) sont en correspondance EXACTE. ----
const VARIANTS_RE = /^([a-z0-9-]+:)+/;
const PREFIXES = ['text','bg','border','rounded','px','py','pt','pb','pl','pr','p','m','mx','my','mt','mb','ml','mr','gap','gap-x','gap-y','w','h','min','max','font','items','justify','self','shadow','z','top','bottom','left','right','inset','grid-cols','grid-rows','col-span','col-start','col-end','row-span','row-start','row-end','flex','space','opacity','leading','tracking','transition','duration','ease','delay','scale','rotate','translate','skew','origin','cursor','select','overflow','overflow-x','overflow-y','object','aspect','whitespace','break','list','placeholder','accent','ring','divide','outline','fill','stroke','decoration','underline-offset','order','basis','grow','shrink','place','content','columns','will','scroll','snap','resize','pointer-events','align','backdrop','mix-blend','filter','isolation','sr','not'];
const WORDS = new Set(['flex','grid','hidden','block','inline','inline-block','inline-flex','inline-grid','flow-root','table','absolute','relative','fixed','sticky','static','italic','not-italic','underline','overline','line-through','truncate','uppercase','lowercase','capitalize','transform','transition','container','contents','visible','invisible','collapse','resize','appearance','antialiased','subpixel-antialiased','isolated','list-item','sr-only','underline']);
function isAnchor(tok) {
  const base = tok.replace(VARIANTS_RE, '');
  if (WORDS.has(base)) return true;
  // Correspondance exacte réservée aux préfixes qui SONT des utilitaires seuls
  // (p, m, w, h, grow, shrink) — sinon « object » (typeof x==="object") passait.
  const STANDALONE = new Set(['p', 'm', 'w', 'h', 'grow', 'shrink']);
  for (const p of PREFIXES) {
    if (base === p && STANDALONE.has(p)) return true;
    if (base.indexOf(p + '-') === 0) return true;
  }
  return false;
}
// Token « gueule de classe » : jamais d'espace, pas de majuscule en tête, jeu de
// caractères Tailwind plausible (lettres, chiffres, - : / . [ ] ( ) % # ' & , ; = @ ^ ~ + * < > { } | !).
const TOKEN_RE = /^[a-z0-9][a-z0-9:./[\]()%'&*,;=@^~+<>{}|!-]*$/i;
const MIN_TOKEN_LEN = 2;

function isClassList(lit) {
  const toks = lit.split(/\s+/).filter((t) => t.length >= MIN_TOKEN_LEN);
  if (toks.length === 0) return [];
  let ok = true, anchored = false;
  for (const t of toks) {
    if (!TOKEN_RE.test(t)) { ok = false; break; }
    if (isAnchor(t)) anchored = true;
  }
  return ok && anchored ? toks : [];
}

// ---- 3. Extraction des littéraux du bundle ----
// Le bundle compilé porte les classes dans des littéraux "…" (Babel) ; les
// template-literals CSS (THEME_VARS_136, LIGHT_CSS_134) sont exclus par TOKEN_RE/ancrage.
function literals(src) {
  const out = [];
  const re = /"((?:[^"\\\n]|\\.)*)"/g;
  let m;
  while ((m = re.exec(src)) !== null) out.push(m[1]);
  const re2 = /'((?:[^'\\\n]|\\.)*)'/g;
  while ((m = re2.exec(src)) !== null) out.push(m[1]);
  return out;
}

// ---- 4. Allowlist documentée : classes CUSTOM (non-Tailwind) légitimes ----
const ALLOW = new Set([
  // Classes custom de l'app, stylées dans les <style> INLINE (THEME_VARS_136 /
  // LIGHT_CSS_134 / kiosk) : elles n'ont RIEN à faire dans tw.css.
  'cq-case', 'cq-hor', 'cq-sub', 'cq-titre', // container queries écran TV (kiosk 95)
  'infos141e',                                // bloc infos colonné (141e)
]);

// ---- 5. Vérification ----
const missing = new Map(); // "fichier Classe" -> classe
let nLits = 0, nToks = 0;
const seen = new Set();
for (const b of bundles) {
  const src = fs.readFileSync(b, 'utf8');
  const lits = literals(src);
  nLits += lits.length;
  for (const lit of lits) {
    for (const tok of isClassList(lit)) {
      const key = b + ' ' + tok;
      if (seen.has(key)) continue;
      seen.add(key);
      if (ALLOW.has(tok)) continue;
      nToks++;
      const needle = '.' + escSelector(tok);
      if (tw.indexOf(needle) === -1) {
        if (!missing.has(tok)) missing.set(tok, []);
        missing.get(tok).push(b);
      }
    }
  }
}

const miss = [...missing.entries()].sort((x, y) => (x[0] < y[0] ? -1 : 1));
console.log('tw-check : ' + bundles.length + ' bundle(s), ' + nLits + ' littéraux, ' + nToks + ' classes distinctes vérifiées');
if (miss.length === 0) {
  console.log('tw-check OK : 0 classe manquante — tw.css couvre tout ce qui est utilisé');
  process.exit(0);
}
for (const [cls, files] of miss) {
  const ff = [...new Set(files.map((f) => f.split('/').slice(-2).join('/')))].join(', ');
  console.log('MANQUANTE : .' + cls + '  [' + ff + ']');
}
console.log('tw-check ÉCHEC : ' + miss.length + ' classe(s) absentes de ' + twPath);
console.log('  → soit la classe est nouvelle (régénérer tw.css, suite 166z), soit elle est custom (allowlist documentée du script).');
process.exit(1);
