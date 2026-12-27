# Anleitung: Wöchentlicher Blogbeitrag (für die Claude-Routine)

Diese Datei ist die verbindliche Arbeitsanweisung für die wöchentliche Routine. Änderungen am Ablauf hier vornehmen –
der Prompt der Routine verweist nur auf diese Datei.

## Grenzen (immer einhalten)

- **Nur diese Dateien anlegen oder ändern:** `website/src/content/blog/<slug>.md` (neu) und `website/redaktion/themen.md`.
  Kein App-Code, keine Supabase-Dateien, keine Konfiguration, keine Abhängigkeiten.
- **Nie auf `main` pushen, nie mergen, nie `npm run release`.** Ergebnis ist immer ein Pull Request; veröffentlicht wird
  erst, wenn Michael ihn gelesen und gemergt hat.
- Keine Secrets, keine Produktionsdaten, keine personenbezogenen Daten.
- Wenn schon ein offener Pull Request mit dem Label/Branch `blog/` existiert, der noch nicht gemergt ist: trotzdem den
  nächsten Beitrag schreiben (eigener Branch), aber im PR-Text darauf hinweisen.

## Ablauf

1. `CLAUDE.md` im Projekt und diese Datei lesen. Alle bestehenden Beiträge in `website/src/content/blog/` lesen –
   sie sind das Vorbild für Ton, Aufbau und Länge.
2. In `website/redaktion/themen.md` das **oberste Thema unter „Offen“** nehmen. Prüfen, dass es dazu noch keinen
   Beitrag gibt (Dateinamen und Titel in `website/src/content/blog/`). Falls doch: nächstes Thema.
3. **Recherche in Primärquellen** – nur diese gelten als Beleg:
   - USP (usp.gv.at), BMF (bmf.gv.at), RIS (ris.bka.gv.at), SVS (svs.at), WKO (wko.at), Österreichische Gesundheitskasse/
     Finanzamt-Seiten auf gv.at.
   - Andere Seiten (Steuerberater-Blogs, Zeitungen) höchstens als Hinweis, wo man suchen soll – nie als Beleg.
   - Jeden Betrag, jede Grenze, jeden Prozentsatz und jede Frist für das **aktuelle Jahr** belegen. Wenn sich ein Wert
     zum Jahreswechsel ändert und der neue schon feststeht, beide nennen.
   - Lässt sich etwas nicht eindeutig belegen: weglassen oder allgemein formulieren – und im PR-Text unter „Offene
     Fragen“ aufführen. Nie raten.
4. **Beitrag schreiben** als `website/src/content/blog/<slug>.md`:
   - `slug`: kurz, Kleinbuchstaben, Bindestriche, Umlaute ausgeschrieben (ae/oe/ue/ss), passend zum Suchbegriff.
   - Frontmatter genau so:
     ```yaml
     ---
     title: '…'            # max. ca. 65 Zeichen, enthält den wichtigsten Suchbegriff
     description: '…'      # 140–160 Zeichen, beantwortet kurz die Frage
     date: JJJJ-MM-TT      # heutiges Datum
     checked: 'Monat JJJJ' # Monat der Quellenprüfung, z. B. 'Dezember 2026'
     related:              # 2–3 thematisch passende Beiträge für „Weiterlesen“ (Dateiname ohne .md)
       - anderer-slug
     ---
     ```
   - Sprache: Deutsch (Österreich), **„du“**, einfache Sätze, kein Fachbegriff ohne Erklärung. Schreibweise
     „selbstständig“ (mit zwei s-t).
   - Länge: ca. 700–1.200 Wörter. Aufbau: kurze Einleitung mit der Antwort in 2–3 Sätzen, dann `##`-Abschnitte,
     mindestens ein **konkretes Rechenbeispiel** mit runden Zahlen, wo es passt eine Tabelle, am Ende „Kurz
     zusammengefasst“ als Liste.
   - **Interne Links:** im Fließtext auf zwei bis vier passende Beiträge oder Seiten der Website verlinken, mit sprechendem
     Linktext (nicht „hier“). Autor, Datum, Vorschaubild und strukturierte Daten setzt die Seitenvorlage selbst.
   - `updated: JJJJ-MM-TT` nur bei späteren inhaltlichen Änderungen setzen, nicht bei neuen Beiträgen.
   - Quellen im Text verlinken (direkt auf die Seite der Behörde, nicht nur auf die Startseite).
   - Am Ende ein kurzer, unaufdringlicher Absatz zu Klaro (siehe „Klaro-Bezug“ in der Themenliste) mit Link auf
     `https://app.alles-klaro.at`. Nichts versprechen, was Klaro nicht kann – im Zweifel im Code unter `src/` nachsehen.
   - Ganz am Ende eine Liste **„Offizielle Quellen:“** wie in den bestehenden Beiträgen. Den Hinweis „keine
     Steuerberatung“ und den Rechtsstand fügt die Seitenvorlage automatisch ein – nicht in den Beitrag schreiben.
   - Keine erfundenen Erfahrungsberichte, Zitate oder Statistiken.
5. **Selbst prüfen:** Jede Zahl im Text noch einmal mit der Quelle vergleichen. Rechenbeispiele nachrechnen.
6. **Bauen:** `cd website && npm ci && npm run build` – muss ohne Fehler durchlaufen.
7. **Themenliste aktualisieren:** Das Thema aus „Offen“ nach „In Prüfung“ verschieben, mit Slug und Datum. Wenn dir
   bei der Recherche gute neue Themen einfallen: bis zu zwei unten bei „Offen“ ergänzen (gleiches Format).
   Außerdem aufräumen: Jeden Eintrag unter „In Prüfung“, dessen Beitrag schon in `main` liegt (Datei in
   `website/src/content/blog/` auf `main` vorhanden), nach „Veröffentlicht“ verschieben – Format wie dort:
   `slug` – Kurztitel (Monat JJJJ des Merges).
8. **Branch, Commit, Pull Request:**
   - Branch `blog/<slug>`, Commit-Nachricht auf Deutsch, z. B. `Blog: Steuer-Fristen für Selbstständige`.
   - PR-Titel: `Blog: <Titel>`.
   - PR-Text enthält:
     - **Kurzfassung** (2–3 Sätze, worum es geht, Zielsuchbegriff)
     - **Faktencheck-Tabelle:** Aussage/Wert → Quelle (Link) → geprüft am
     - **Offene Fragen** (oder „keine“)
     - Hinweis: „Vorschau-Link von Vercel unten im PR. Zum Veröffentlichen mergen.“

## Wenn etwas schiefgeht

Wenn der Build fehlschlägt oder die Recherche zu unsicher ist: trotzdem einen PR als **Draft** öffnen und im Text genau
beschreiben, was fehlt. Nichts auf `main`.
