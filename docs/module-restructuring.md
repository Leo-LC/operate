# Restructuration des modules — decision doc

> Écrit le 29/12 depuis les working notes. Un module = une décision, une session.
> Chaque section : **objectif**, **options** (pour/contre), **reco**, **effort**.
> Les décisions se prennent ici, les sessions d'implémentation partent de la section.

## Ordre de passage proposé

| # | Décision | Effort | Pourquoi cet ordre |
|---|----------|--------|--------------------|
| 1 | Directory + Employees | M | Décide de la forme du référentiel — Payments/Deposits/Attendance en dépendent |
| 2 | Attendance + Scheduling | M | Dépend de la décision Directory (les employés viennent du référentiel) |
| 3 | Finance (shop-settings, recurring-costs) | S | Nettoyage local, débloque Payments |
| 4 | Payments | M | Dépend de Finance (où vit le module) |
| 5 | Loyverse-export + Shift & Sales | M | Familiar POS à consolider d'un bloc |
| 6 | Accounting 2027 | XL | Le plus gros ; part sur des fondations stables (Finance, Directory) |
| 7 | Brand | S | Indépendant — se glisse n'importe où |
| 8 | Wiki | M | Indépendant — démarrage de contenu |
| 9 | Projects | S | Terminer le kanban existant |
| 10 | Customer Insights + mailing | M | Indépendant |
| 11 | Documents + Animals | M | Indépendant |

---

## 1. Directory + Employees (fusion)

**Note d'origine** : « Regrouper un module Directory avec employees, partenaires, shops… » · « Fusionner avec le Directory ? peser le pour et le contre ».

**État actuel** : deux modules qui parlent des mêmes personnes. `/directory` = contacts (copy-email, fiches), `/employees` = RH (salaires, acomptes, `employee_payment_records` utilisés par Payments et daily-profit).

**Options**
- **A. Fusion : un module « People »** avec des tabs (Équipe / Partenaires / Contacts). Un seul référentiel de personnes, les salaires restent une tab.
  - ✅ une seule source de vérité ; plus de doublons contacts/employés
  - ❌ grosse migration de données si les deux tables fusionnent ; permissions à revoir (RH visible par qui ?)
- **B. Rester deux modules, croiser les liens** (un employé linké à sa fiche Directory).
  - ✅ coût quasi nul
  - ❌ deux listes à maintenir, la confusion reste

**Reco** : **A**, en deux temps — d'abord l'UI fusionnée (tabs sur les données existantes, aucune migration), la fusion des tables plus tard si besoin. Effort M.

---

## 2. Attendance + Scheduling

**Note d'origine** : « Supprimer, regrouper avec une lecture seule dans scheduling (à renommer) > uniformiser un système google sheets v1, operate v2 » · scheduling/annual : « voir si ça a un intérêt ou si on uniformise juste les google sheets > pull data pour lecture seule ».

**État actuel** : `/attendance` pointe sur des sheets ; `/scheduling` aussi ; le « annual » ajoute une vue annuelle. Trois surfaces pour deux jobs.

**Options**
- **A. Scheduling devient le module unique (lecture seule)** : pull des Google Sheets (shifts + pointage), vue semaine/année, plus aucune écriture operate. `/attendance` disparaît (redirection).
  - ✅ un seul endroit, zéro double saisie,« operate v2 » honnête (lecture)
  - ❌ plus de modification depuis operate (retour aux sheets pour éditer)
- **B. Garder les deux, juste retirer l'édition d'attendance.**
  - ✅ plus rapide
  - ❌ la confusion reste

**Reco** : **A**. Nommer le module « Planning » (FR), tabs Semaine / Année / Pointage (lecture). Effort M. Dépend de la décision 1 (les noms d'employés viennent du référentiel).

---

## 3. Finance — shop-settings + recurring-costs

**Note d'origine** : « 2 modules qui se référencent eux-mêmes dans les tabs. Revoir les infos, l'intérêt, regrouper etc » · « Faire le point sur tous les shops, voir l'intérêt, déplacer ailleurs que dans finance ? »

**État actuel** : deux pages `/finance/*` sous le groupe nav « Reports », avec des tabs qui se référencent mutuellement. Les données alimentent daily-profit (charges fixes) et l'overview Direction.

**Options**
- **A. Fusionner en une seule page « Réglages boutiques »** : un tab par thème (Charges fixes / Coûts mensuels / Infos shop), un sélecteur de shop.
  - ✅ une seule URL, la navigation circulaire disparaît
  - ❌ peu
- **B. Déplacer hors Finance** : les réglages vont dans Admin (c'est de la config), Finance ne garde que la lecture.
  - ✅ sémantique propre : config = Admin
  - ❌ l'owner perd le contexte chiffré autour des réglages

**Reco** : **A** d'abord (fusion UI, S). B peut se faire ensuite sans douleur si l'envie revient. Effort S.

---

## 4. Payments

**Note d'origine** : « Retravailler + lien avec shop settings / recurring costs > déplacer dans finance ? Un lien avec "performances" ? »

**État actuel** : `/payments` paie les employés (`employee_payment_records`), scopé par boutique. Indépendant des réglages Finance.

**Options**
- **A. Déplacer dans Finance** avec les réglages fusionnés (3) : « Finance » = paie + charges + réglages.
  - ✅ tout l'argent sortant au même endroit
  - ❌ nav « Finance » devient fourre-tout
- **B. Rester un module à part, retravailler la UI** (résumé par shop en haut, liens vers réglages).
  - ✅ la paie reste une action d'exploitation, pas de la config
  - ❌ le lien « performances » reste à clarifier

**Reco** : **B** — retravailler la page (bloc par shop : payé ce mois, restant, lien charges), puis juger si le rattachement Finance est encore utile. Effort M.

---

## 5. Loyverse-export + Shift & Sales

**Note d'origine** : « Renommer / retravailler » (export) · « Revoir tout le module Shift & Sales ».

**État actuel** : `/loyverse-export` exporte les écritures POS vers les sheets ; `/shift-sales` (alias `/loyverse-preview`) montre les shifts. Les deux partagent les mêmes données.

**Options**
- **A. Un module « POS »** : tabs Données du jour / Shifts / Export / Mapping. Le sandbox reste à part (debug).
  - ✅ une seule entrée pour toute la chaîne POS
  - ❌ migration des routes existantes (redirections à garder)
- **B. Renommer seulement** : export → « Comptabilisation POS ».
  - ✅ trivial
  - ❌ la séparation artificielle reste

**Reco** : **A**, avec redirections des anciennes routes. Effort M.

---

## 6. Accounting — version 2027

**Note d'origine** : « Complètement remplacer par 2027 new version ».

**Ce qu'on sait** : le module tourne sur la structure daily_entries (miroir des sheets). « 2027 » = une refonte assumée de la saisie (moins de doublon sheet/operate, plus d'automatisation POS).

**Options**
- **A. Refonte complète** : nouveau schéma de saisie, sheets en lecture seule, le POS (write-back Loyverse) devient la source des ventes.
  - ✅ la bonne cible long terme
  - ❌ XL — semaines de travail, migration de données, reprise de l'historique
- **B. Modernisation incrémentale** : garder daily_entries, nettoyer la saisie (sections inutiles), rendre l'import sheet optionnel.
  - ✅ pas de big-bang
  - ❌ la dette sheet-first reste

**Reco** : **B en 2026, A préparé en decision doc dédiée** quand Directory/Finance/POS seront consolidés — les fondations de 2027 dépendent d'elles. Effort XL (A) / M (B).

---

## 7. Brand

**Note d'origine** : « Update Brand complètement ».

**État actuel** : `/brand` affiche la charte (logo, couleurs, usages).

**Reco** : refonte de contenu + visuels (la structure existe). Décider d'abord ce que le module doit contenir en 2027 (charte complète ? assets téléchargeables ?). Effort S. Indépendant.

---

## 8. Wiki

**Note d'origine** : « Commencer à développer ».

**État actuel** : `/wiki` avec le contenu fiscal thaï déjà riche (thai-taxes). La note vise le développement du reste du wiki (procédures internes).

**Reco** : définir la structure des familles d'articles (comme thai-taxes), puis écrire les 3-4 premières procédures (ouverture shop, onboarding employé, routine comptable). Effort M (contenu > code). Indépendant.

---

## 9. Projects

**Note d'origine** : « A terminer / lancer ».

**État actuel** : kanban partagé existant (`/projects`), phase fonctionnelle.

**Reco** : terminer les arêtes (drag & drop manquant ? colonnes ?), puis l'utiliser pour piloter… ce doc. Effort S.

---

## 10. Customer Insights

**Note d'origine** : « Update / improve avec upcoming mailing ».

**État actuel** : lit les réponses du Google Form (sheet), stats + réponses.

**Reco** : ajouter l'export/pipeline vers l'outil de mailing choisi (ou un mailto groupé simple d'abord), et rafraîchir la UI des insights. Effort M. Indépendant.

---

## 11. Documents + Animals

**Note d'origine** : « Update documents / animals » · « Ajouter une tab / section documents (doc par shop, pas par animal ?) ».

**État actuel** : `/documents` (documents globaux) et `/animals` (animaux par shop, documents attachés aux animaux).

**Options**
- **A. Tab « Documents shop » dans Animals** : documents attachés à la boutique (contrats, licences) en plus de ceux par animal.
  - ✅ répond au besoin exact de la note
  - ❌ Animals devient un peu plus gros
- **B. Section documents par shop dans le module Documents** (filtre shop).
  - ✅ Documents reste le hub
  - ❌ moins découvrable depuis Animals

**Reco** : **A** — une tab Documents dans Animals qui liste les documents du shop + ceux des animaux. Effort M.

---

## Récap des notes d'origine couvertes

| Note | Décision |
|------|----------|
| « Regrouper un module Directory… » · « Fusionner avec le Directory ? » | §1 |
| « Supprimer [attendance]… » · scheduling/annual | §2 |
| « 2 modules… regrouper » · « shop settings, déplacer ? » | §3 |
| « Payments… déplacer dans finance ? » | §4 |
| « loyverse-export renommer » · « Revoir Shift & Sales » | §5 |
| « Accounting → 2027 » | §6 |
| « Update Brand complètement » | §7 |
| « Wiki — commencer à développer » | §8 |
| « Projects — à terminer » | §9 |
| « Customer insights + mailing » | §10 |
| « Update documents / animals » | §11 |
| « Supprimer module treasury » | ✅ fait 29/12 |
