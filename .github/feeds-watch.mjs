#!/usr/bin/env node
// feeds-watch.mjs — SUITE 175 : SURVEILLANCE DES FLUX ICS (rotation ADE sur 3 ans).
// Contexte (consigné au journal) : les URLs ICS d'ADE restent valables plusieurs
// années (rotation tournante sur 3 ans : l'année N-2 sort quand l'administration
// n'en a plus besoin — DATE INCONNUE). Une rotation peut donc casser un flux EN
// PLEIN SEMESTRE, sans prévenir. Ce script, lancé par le cron du workflow :
//   1. teste le fichier flux de l'année scolaire COURANTE uniquement (les années
//      passées sont normalement parties — les tester crée de fausses alertes ;
//      la trace des années écoulées = archives locales edt2-arch, pas ADE) ;
//   2. vérifie chaque URL : réponse HTTP ok + corps contenant BEGIN:VCALENDAR
//      (même critère que le bouton ↻ ICS de l'onglet Flux) ;
//   3. flux cassé → le run passe ROUGE et une ISSUE (label feeds-watch) est
//      ouverte/mise à jour : impossible à rater. Flux réparé → l'issue se
//      FERME TOUTE SEULE au run suivant.
// Dépannage immédiat sans publication : onglet Flux ▸ remplacement d'URL par
// flux (mécanisme edt2-feed-urls, suite 154) ; correction durable : éditer
// flux/feeds-mp-<année>.json et pousser (le run suivant repasse vert).
// Aucun secret : les URLs testées sont celles du fichier flux, déjà public.
import { readFileSync, existsSync } from 'node:fs';

const REPO = process.env.GITHUB_REPOSITORY || 'Gb42git/edt-mp';
const TOK = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
const LABEL = 'feeds-watch';
const api = (path, opts = {}) => fetch('https://api.github.com' + path, {
  ...opts,
  headers: { 'User-Agent': 'feeds-watch', Authorization: 'token ' + TOK, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(opts.headers || {}) },
});

// ---- 1. Année scolaire courante (même convention que l'appli : bascule au 1er août) ----
const now = new Date();
const y = now.getMonth() >= 7 ? now.getFullYear() : now.getFullYear() - 1;
const yearLabel = y + '-' + (y + 1);
const feedsPath = 'flux/feeds-mp-' + yearLabel + '.json';

// ---- 2. Test des flux (fetch avec timeout, pas d'attente infinie sur ADE) ----
const failures = [];
if (!existsSync(feedsPath)) {
  failures.push({ name: '(fichier)', err: 'ABSENT : ' + feedsPath + ' — le fichier flux de l année courante n est pas publié (geste A3 de la rentrée)' });
} else {
  const feeds = JSON.parse(readFileSync(feedsPath, 'utf8')).flux || [];
  for (const f of feeds) {
    if (!f.url) continue;
    try {
      const ctl = new AbortController();
      const t = setTimeout(() => ctl.abort(), 15000);
      const res = await fetch(f.url, { signal: ctl.signal, redirect: 'follow' });
      clearTimeout(t);
      if (!res.ok) { failures.push({ name: f.name, err: 'HTTP ' + res.status + ' ' + res.statusText }); continue; }
      const body = await res.text();
      if (!body.includes('BEGIN:VCALENDAR')) failures.push({ name: f.name, err: 'réponse sans BEGIN:VCALENDAR (' + body.slice(0, 80).replace(/\s+/g, ' ') + '…)' });
      else console.log('OK   ' + f.name);
    } catch (e) { failures.push({ name: f.name, err: 'injoignable : ' + (e.name === 'AbortError' ? 'timeout 15 s' : e.message) }); }
  }
}

const stamp = now.toISOString().slice(0, 16).replace('T', ' ');
const sig = failures.map((f) => f.name).sort().join(',');
const bodyLines = failures.map((f) => '- **' + f.name + '** : ' + f.err).join('\n');

// ---- 3. Gestion de l'issue (ouverte si cassé, fermée toute seule si réparé) ----
const issues = await (await api('/repos/' + REPO + '/issues?labels=' + LABEL + '&state=open')).json();
const open = Array.isArray(issues) && issues[0] ? issues[0] : null;

if (failures.length) {
  console.log('FAIL : ' + failures.length + ' flux en erreur (' + sig + ')');
  if (!open) {
    await api('/repos/' + REPO + '/issues', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title: '⚠ feeds-watch : flux ICS en erreur (' + failures.length + ')', body: 'Rotation ADE probable (les URLs tournent sur 3 ans, à date inconnue — journal suite 175).\n\n' + stamp + ' :\n' + bodyLines + '\n\n**Dépannage immédiat** : onglet Flux ▸ remplacer l URL du flux (sans publication).\n**Correction durable** : éditer `' + feedsPath + '` et pousser — cette issue se fermera toute seule.\n<!-- sig: ' + sig + ' -->', labels: [LABEL] }) });
    console.log('issue OUVERTE (label ' + LABEL + ')');
  } else if (!(open.body || '').includes('<!-- sig: ' + sig + ' -->')) {
    await api('/repos/' + REPO + '/issues/' + open.number + '/comments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: '♻ ' + stamp + ' — état changé :\n' + bodyLines + '\n<!-- sig: ' + sig + ' -->' }) });
    console.log('issue mise à jour (état changé)');
  } else console.log('issue déjà ouverte, état inchangé — pas de commentaire');
  process.exit(1); // run ROUGE : la casse est visible même sans regarder les issues
} else {
  console.log('OK : tous les flux de ' + yearLabel + ' répondent (' + stamp + ')');
  if (open) {
    await api('/repos/' + REPO + '/issues/' + open.number + '/comments', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ body: '✅ ' + stamp + ' — tous les flux répondent à nouveau (BEGIN:VCALENDAR). Issue fermée automatiquement par feeds-watch.' }) });
    await api('/repos/' + REPO + '/issues/' + open.number, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ state: 'closed', state_reason: 'completed' }) });
    console.log('issue FERMÉE automatiquement');
  }
  process.exit(0);
}
