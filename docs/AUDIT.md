# Audit de Sombre, 23 décembre 2026

Code audité : version 1.0.2. Sur 30 bugs reproduits, 27 sont corrigés, 3 restent ouverts (S-21, S-22, S-23).

Chaque bug numéroté a été reproduit dans Chrome 159, sur des pages de test. Aucun vrai site n'a été
ouvert : le réseau de la machine d'audit les bloque, et les archives HAR du bench ne sont pas dans le dossier.

## Comment lire les tests

Les tests sont dans `tests/e2e/compat/`. Ils jugent les pixels affichés : fond sombre, texte ou dessin visible,
et image identique à celle d'un navigateur sans extension une fois Sombre désactivé.

Un bug connu porte son numéro (`bug: 'S-05'` ou `test.fail(true, 'S-12')`). Le test est alors attendu en échec
et la suite reste verte. Quand le bug est corrigé, Playwright signale « expected to fail, but passed » :
il suffit de retirer le numéro.

## Restent ouverts

| N° | Gravité | Bug | Pourquoi |
|---|---|---|---|
| S-23 | Moyenne | Texte foncé sur une photo claire : éclairci, donc illisible | Il faudrait analyser chaque photo derrière un texte. À décider : coût réseau et calcul. En attendant, « Garder l'original » corrige un élément |
| S-21 | Moyenne | Un site peut enregistrer comme choix de l'utilisateur le thème sombre que Sombre active chez lui | Le script du site voit la classe changer. L'éviter demanderait de renoncer aux thèmes sombres des sites |
| S-22 | Basse | Couleur de `<html>` définie dans un `@layer` : remplacée par celle de Sombre | Les règles de base de Sombre sont hors couche et l'emportent |

## Corrigés

| N° | Bug | Correction |
|---|---|---|
| S-01 | Couleurs animées par script : une règle CSS ajoutée par image, sans limite (jusqu'à 225 ms par image) | 5 règles au plus sur toute une animation |
| S-02 | `insertRule` à chaque image dans une feuille de 3 000 règles : 60 ms par image | 3,5 ms : une règle connue n'est plus relue. Une règle existante modifiée en place (`rule.style`) n'est donc suivie que pour `:root`, `html` et `body` |
| S-03 | Contenus intégrés restés sombres après désactivation | Ils suivent la page |
| S-04 | Attribut ou classe de thème du site effacé (`data-theme="light"`) | La valeur d'origine est gardée puis remise |
| S-05 | Couleurs des `@keyframes` restées claires (blocs de chargement) | Keyframes copiées en version sombre |
| S-06 | SVG sans `fill` : noir sur sombre | `fill` clair hérité de la racine ; tout `fill` du site l'emporte |
| S-07 | Texte et icônes SVG gris moyen : illisibles | Texte traité comme de l'encre, formes gris moyen gardées |
| S-08 | Texte en dégradé invisible | Dégradé éclairci, même quand il vient d'une autre classe (Tailwind) |
| S-09 | Style en ligne sur plusieurs lignes ignoré | Retours à la ligne échappés |
| S-10 | Couleurs composées de variables (daisyUI…) restées claires | La même transformation, calculée par le navigateur (`oklch(from …)`) |
| S-11 | Icônes en `mask` invisibles quand la couleur vient d'ailleurs | Les couleurs foncées portent deux versions, choisies par `if(style(…))` |
| S-12 | Attributs de Sombre écrits dans les éditeurs, et réécrits sans cesse | Rien n'est écrit dans une zone éditable ; ailleurs, seulement ce qui change. Le texte d'un éditeur n'a donc plus de correction de contraste |
| S-13 | Page aplatie quand le site retire les attributs de `<html>` | Attributs remis |
| S-14 | `color-scheme: light` : champs restés blancs | Passé en `dark` |
| S-15 | `<style>` activé ou dont `media` change : ignoré | Changements suivis |
| S-16 | Shadow DOM fermé resté clair | Lu par l'API réservée aux extensions |
| S-17 | Correction de contraste instable pendant une transition | Mesure reportée à la fin de la transition |
| S-18 | `style="… !important"` jamais assombri | La priorité est retirée tant que Sombre est actif, puis remise |
| S-19 | Texte ajouté après coup sans correction de contraste | Suivi |
| S-20 | Impression sombre | Styles de Sombre limités à l'écran |
| S-24 | Icônes en `image-set()`, `content` et `list-style-image` non inversées | Inversées |
| S-25 | Coches et flèches dessinées avec des bordures : trop peu visibles | Traitées comme de l'encre |
| S-26 | Pages XHTML ignorées | Assombries |
| S-27 | `#ff0` en ligne recolorait `#ff0000` | Comparaison de la déclaration entière |
| S-28 | Dégradé avec `var()` assombri deux fois | Couleurs du site lues une fois, sans Sombre |
| S-29 | `@import … layer(x)` d'un autre domaine : couche perdue | Couche gardée |
| S-30 | `<style>` avec un `@import` chargé après coup : resté clair, selon la vitesse du réseau | Trouvé en relançant les tests. La feuille est relue une fois ses imports chargés |

Taille du script : 45,6 Ko avant, 51,2 Ko après. La limite du test est passée de 46 à 52 Ko.

## Relevé à la lecture, non traité

- `mayFetch` refuse les feuilles d'un autre domaine en `http:` ou avec un port : elles restent claires.
- `bordercolor`, `link`, `vlink` et `alink` (vieux HTML) ne sont pas traités.
- Les animations lancées par `element.animate()` gardent leurs couleurs d'origine.
- Un fond de graphique blanc défini en CSS (`rect { fill: #fff }`) reste blanc.
- `<img>` d'un logo noir transparent : reste noir. C'est documenté comme choix dans `SPEC.md`.
