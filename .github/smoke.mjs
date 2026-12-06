// smoke.mjs — smoke test Playwright du site public (phase 1 sécurité).
// Pour chaque variante : page chargée, déverrouillage OK, 0 erreur console applicative,
// bundle rendu. Les mots de passe viennent des SECRETS du dépôt (jamais du code).
// Usage : BASE=http://localhost:8179 node .github/smoke.mjs
//         (mots de passe : EDT_PW_V2, EDT_PW_V3, EDT_PW_V4, EDT_PW_TV)
import { chromium } from 'playwright';

const BASE = process.env.BASE || 'http://localhost:8179';
const VARIANTS = [
  { seg: 'v2', pw: process.env.EDT_PW_V2 },
  { seg: 'v3', pw: process.env.EDT_PW_V3 },
  { seg: 'v4', pw: process.env.EDT_PW_V4 },
  { seg: 'tv', pw: process.env.EDT_PW_TV },
];
const failures = [];

if (VARIANTS.some((v) => !v.pw)) {
  const missing = VARIANTS.filter((v) => !v.pw).map((v) => 'EDT_PW_' + v.seg.toUpperCase()).join(', ');
  console.error(`SMOKE : ÉCHEC — secrets manquants : ${missing} (Settings ▸ Secrets and variables ▸ Actions)`);
  process.exit(1);
}

const browser = await chromium.launch();
for (const { seg, pw } of VARIANTS) {
  const page = await browser.newPage();
  const consoleErrs = [];
  page.on('console', (msg) => {
    // Les échecs de RESSOURCES réseau (CDN, flux ADE) sont signalés à part :
    // ils dépendent de l'état du réseau du runner, pas du code publié.
    if (msg.type() === 'error' && !/^Failed to load resource/i.test(msg.text())) consoleErrs.push(msg.text());
  });
  page.on('pageerror', (err) => consoleErrs.push('PAGEERROR : ' + err.message));
  try {
    await page.goto(`${BASE}/${seg}/`, { waitUntil: 'domcontentloaded', timeout: 30000 });
    const title = await page.title();
    if (!/Accès|EDT/.test(title)) failures.push(`${seg} : titre de page inattendu « ${title} »`);
    await page.fill('#pw', pw);
    await page.click('#go');
    // Issue du déverrouillage : SUCCÈS (lock masqué) ou REFUS (message d'erreur affiché).
    // Un refus signifie que la valeur du secret EDT_PW_<seg> ne correspond pas à la
    // clé d'accès attendue (espace/retour à la ligne collé, mauvaise valeur…).
    await page.waitForFunction(() => document.getElementById('lock').style.display === 'none' || document.getElementById('err').style.display === 'block', { timeout: 45000 });
    const refused = await page.evaluate(() => document.getElementById('err').style.display === 'block');
    if (refused) {
      const msg = await page.evaluate(() => document.getElementById('err').textContent.trim());
      failures.push(`${seg} : DÉVERROUILLAGE REFUSÉ (« ${msg} ») — vérifier la valeur exacte du secret EDT_PW_${seg.toUpperCase()}`);
      continue;
    }
    // attached (et non visible) : la scène kiosk tv est intégralement en position:fixed,
    // #root garde une bounding box vide bien que l'app soit rendue — la visibilité
    // Playwright ne signifie donc rien ici, seule la présence dans le DOM compte.
    await page.waitForSelector('#root:not([style*="display: none"])', { state: 'attached', timeout: 20000 });
    const lockHidden = await page.evaluate(() => document.getElementById('lock').style.display === 'none');
    if (!lockHidden) failures.push(`${seg} : écran d'accès toujours visible après déverrouillage`);
    const appTitle = await page.title();
    if (!/EDT/.test(appTitle)) failures.push(`${seg} : titre applicatif non posé après boot (« ${appTitle} »)`);
    if (consoleErrs.length) failures.push(`${seg} : ${consoleErrs.length} erreur(s) console — ${consoleErrs.slice(0, 3).join(' | ')}`);
    if (!failures.length) console.log(`SMOKE ${seg} : OK (chargée, déverrouillée, 0 erreur console applicative)`);
  } catch (e) {
    failures.push(`${seg} : ${e.message.split('\n')[0]}`);
  } finally {
    await page.close();
  }
}
await browser.close();

if (failures.length) {
  console.error('SMOKE : ÉCHEC — ' + failures.length + ' problème(s) :');
  for (const f of failures) console.error('  ✗ ' + f);
  process.exit(1);
}
console.log('SMOKE : OK — 4/4 variantes chargées, déverrouillées, 0 erreur console applicative.');
