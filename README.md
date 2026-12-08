# EDT Mesures Physiques — IUT Saint-Étienne

Application web (PWA) de consultation des emplois du temps du département Mesures
Physiques de l'IUT de Saint-Étienne, publiée sur GitHub Pages.

Les données affichées proviennent directement des calendriers anonymes publics du
serveur de planification de l'université (ADE) : l'application ne stocke aucun
agenda, elle les télécharge et les met en forme à chaque consultation.

## Variants

| Chemin | Usage |
|---|---|
| [`v2/`](./v2/) | Version étudiants : affichage hebdomadaire, journée, période, devoirs |
| [`v3/`](./v3/) | Version collègues : ajoute la synthèse par enseignant et le déplacement de créneaux (simulation) |
| [`v4/`](./v4/) | Version complète : ajoute le bilan de charge et l'aide longue |
| [`tv/`](./tv/) | Écran suspendu du département (mode kiosque 1920×1080) |

Chaque page est protégée par une **clé d'accès** (mot de passe) propre à sa
variante, connue de ses utilisateurs.

## Modèle de sécurité assumé

La clé d'accès est un **filtre de confort, pas une mesure de sécurité** : elle
sert à écarter les curieux, pas à protéger des données confidentielles. Les
fichiers (code, feuilles de style) sont servis en clair et l'application
n'embarque **aucune donnée nominative** : les noms d'enseignants, salles et
groupes affichés proviennent uniquement des flux ADE publics, téléchargés à
l'ouverture. Le mot de passe saisi est comparé à une empreinte SHA-256 ; il
n'apparaît jamais dans le dépôt.

## Fonctionnement technique

- **React** servi en fichiers séparés, sans minification (lisibilité du code
  volontairement privilégiée) ; React/ReactDOM locaux dans `vendor/`.
- **Service worker** par variante : réseau prioritaire avec repli cache
  (3 s), mode hors ligne, pré-cache de l'application à l'installation.
- **Données** : les 9 flux ICS (une par promotion) sont listés dans
  `feeds-2026-2027.json` ; l'onglet « Flux » de chaque variante permet de les
  recharger. Pour une nouvelle année, publier un `feeds-<année>.json` au même
  format : l'application le lit automatiquement à partir du 1er août.
- Les préférences utilisateur (favoris, filtres, saisies) sont conservées dans
  le `localStorage` du navigateur, cloisonnées par variante.

## Contrôles automatiques

Une CI de garde (`.github/workflows/guard.yml`) vérifie à chaque push :
aucun blob chiffré ni champ nominatif ni e-mail dans les fichiers publiés,
taille des fichiers < 1 Mo, cohérence des bundles référencés, et un smoke test
de chargement/déverrouillage des 4 variantes.

Le workflow `tw-gen` régénère `tw.css` (Tailwind v3 épinglé) à partir des
bundles publiés et de la safelist dérivée de `config-*.json`, après passage
de la garde `tw-check` ; il commette automatiquement le fichier régénéré
uniquement s'il change.

## Licence et usage

Code fourni tel quel à des fins de démonstration ; les données de
l'université restent la propriété de leurs auteurs.
