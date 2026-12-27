// Fachbegriffe in einfacher Sprache – für Tooltips (<Term>) im gesamten UI.
import { formatEuro } from '@/lib/money';
import { BUEROMOEBEL_LIMIT } from './tax2026';
import { svsValues, taxValues } from './yearValues';

/** Texte mit Werten, die sich jährlich ändern, sind Funktionen des Jahres. */
interface GlossaryEntry {
  term: string;
  text: string | ((year: number) => string);
}

export const GLOSSARY = {
  svs: {
    term: 'SVS',
    text: 'Die Sozialversicherung der Selbständigen. Sie kümmert sich um deine Kranken-, Pensions- und Unfallversicherung – und schickt dir dafür vierteljährlich eine Vorschreibung.',
  },
  nachbemessung: {
    term: 'Nachbemessung',
    text: 'Die SVS verrechnet zuerst vorläufige Beiträge. Sobald dein Einkommensteuerbescheid da ist, rechnet sie mit deinem echten Gewinn nach – war er höher, kommt eine Nachzahlung.',
  },
  pauschalierung: {
    term: 'Pauschalierung',
    text: 'Statt jede Ausgabe einzeln zu sammeln, ziehst du einfach einen fixen Prozentsatz deiner Einnahmen als Ausgaben ab. Weniger Aufwand – lohnt sich, wenn du wenige echte Ausgaben hast.',
  },
  kuPauschalierung: {
    term: 'Kleinunternehmerpauschalierung',
    text: 'Für Kleinunternehmer (bis 55.000 € Umsatz): 20 % der Einnahmen gelten als Ausgaben bei Dienstleistungsbetrieben (z. B. IT, Fotografie, Design, Werbung, Beratung, Unterricht), 45 % bei allen anderen (z. B. Handel, Handwerk, Produktion). Welche Betriebe als Dienstleistung gelten, legt eine Verordnung fest.',
  },
  basisPauschalierung: {
    term: 'Basispauschalierung',
    text: 'Für alle bis 420.000 € Umsatz: 15 % der Einnahmen gelten als Ausgaben. Für Beratung, Vorträge, Unterricht, schriftstellerische oder wissenschaftliche Tätigkeit nur 6 %.',
  },
  euer: {
    term: 'Einnahmen-Ausgaben-Rechnung (EÜR)',
    text: 'Du erfasst alle Einnahmen und alle Ausgaben einzeln. Gewinn = Einnahmen minus Ausgaben. Lohnt sich, wenn du viele echte Ausgaben hast.',
  },
  kleinunternehmer: {
    term: 'Kleinunternehmer',
    text: 'Liegt dein Umsatz bei höchstens 55.000 € im Jahr (und war er auch im Vorjahr nicht höher), musst du keine Umsatzsteuer verrechnen. Dafür darfst du dir auch keine Vorsteuer zurückholen. Überschreitest du die Grenze um höchstens 10 %, bleibst du heuer noch Kleinunternehmer, ab dem nächsten Jahr nicht mehr.',
  },
  uid: {
    term: 'UID-Nummer',
    text: 'Deine Umsatzsteuer-Identifikationsnummer (z. B. ATU12345678). Brauchst du, wenn du Umsatzsteuer verrechnest oder mit Firmen im EU-Ausland arbeitest. Beantragst du über FinanzOnline.',
  },
  ustg11: {
    term: '§ 11 UStG',
    text: 'Der Paragraf im Umsatzsteuergesetz, der festlegt, was auf einer Rechnung stehen muss – z. B. Name, Anschrift, Datum, Rechnungsnummer und Leistung. Klaro achtet darauf für dich.',
  },
  gsvg: {
    term: 'Gewerbetreibend (GSVG)',
    text: 'Du hast ein Gewerbe angemeldet und bist damit Mitglied der Wirtschaftskammer (z. B. IT-Dienstleistung, Fotografie, Grafikdesign, Handel). Bei der SVS bist du ab dem ersten Euro versichert.',
  },
  neueSelbstaendige: {
    term: 'Neue Selbstständige',
    text: (year) => `Du arbeitest selbstständig ohne Gewerbe (z. B. Vortragende, Psychotherapeut:innen, Journalist:innen, Künstler:innen). Bei der SVS bist du erst ab ${formatEuro(svsValues(year).registrationThreshold)} Einkünften im Jahr versichert.`,
  },
  iban: {
    term: 'IBAN',
    text: 'Deine Kontonummer für Überweisungen (beginnt in Österreich mit AT). Sie steht auf deinen Rechnungen, damit Kund:innen bezahlen können.',
  },
  grundfreibetrag: {
    term: 'Grundfreibetrag',
    text: '15 % deines Gewinns (bis 33.000 € Gewinn, also max. 4.950 €) sind automatisch steuerfrei – ohne dass du dafür etwas investieren musst.',
  },
  absetzbar: {
    term: 'absetzbar',
    text: 'Absetzbare Ausgaben ziehst du von deinen Einnahmen ab – dadurch sinkt dein Gewinn und damit Steuer und SVS. Manche Ausgaben zählen nur zur Hälfte (z. B. Geschäftsessen).',
  },
  berechnungsbasis: {
    term: 'Berechnungsbasis',
    text: (year) => `Der Betrag, von dem die SVS deine Beiträge berechnet: deine Einkünfte laut Steuerbescheid plus die Pensions- und Krankenversicherungsbeiträge, die du im Jahr vorgeschrieben bekommen hast. Mindestens ${formatEuro(svsValues(year).minBasisMonthly * 12, true)}, höchstens ${formatEuro(svsValues(year).maxBasisMonthly * 12, true)} im Jahr.`,
  },
  kleinstunternehmer: {
    term: 'Ausnahme von der Pflichtversicherung',
    text: (year) => `Kleinstunternehmerregelung für Gewerbetreibende: Liegt dein Umsatz unter ${formatEuro(svsValues(year).exemptionRevenueLimit, true)} und dein Gewinn unter ${formatEuro(svsValues(year).registrationThreshold)} im Jahr, kannst du dich auf Antrag bei der SVS von Kranken- und Pensionsversicherung befreien lassen. Die Unfallversicherung zahlst du weiter. Überschreitest du eine Grenze, wirst du rückwirkend pflichtversichert.`,
  },
  einkuenfte: {
    term: 'Einkünfte',
    text: 'So heißt dein steuerpflichtiger Gewinn im Steuerbescheid: Umsatz minus Ausgaben, SVS-Beiträge und Grundfreibetrag. Auf diesen Betrag rechnen Finanzamt und SVS.',
  },
  vorlaeufig: {
    term: 'vorläufig',
    text: 'Die SVS kennt deine Einkünfte erst aus dem Steuerbescheid. Bis dahin verrechnet sie jedes Quartal einen vorläufigen Betrag: in den ersten drei Jahren den Mindestbeitrag, danach nach deinen Einkünften von vor drei Jahren.',
  },
  endgueltig: {
    term: 'endgültig',
    text: 'Der Betrag, den die SVS nach deinem Steuerbescheid für das Jahr festlegt. Die Differenz zum vorläufigen Betrag zahlst du nach oder bekommst sie gutgeschrieben.',
  },
  vorauszahlung: {
    term: 'Einkommensteuer-Vorauszahlung',
    text: 'Nach einem Steuerbescheid mit Einkommensteuer verlangt das Finanzamt die Steuer für die Folgejahre vierteljährlich im Voraus (15.2., 15.5., 15.8., 15.11.). Sie ist keine Betriebsausgabe und senkt deinen Gewinn nicht.',
  },
  arbeitsplatzpauschale: {
    term: 'Arbeitsplatzpauschale',
    text: (year) => {
      const app = taxValues(year).arbeitsplatzpauschale;
      return app
        ? `Ein fixer Betrag, den du absetzen kannst, wenn du von zu Hause arbeitest: ${formatEuro(app.gross, true)} im Jahr. Hast du daneben ein Gehalt über ${formatEuro(app.otherIncomeLimit, true)} aus einem Job außer Haus, sind es ${formatEuro(app.klein, true)}. Du brauchst keine Belege, Klaro zieht ihn automatisch ab – auch bei Pauschalierung.${taxValues(year + 1).arbeitsplatzpauschale ? '' : ` ${year} gibt es ihn zum letzten Mal.`}`
        : `Ein fixer Betrag fürs Arbeiten zu Hause. Den gab es bis 2026, ab 2027 ist er abgeschafft. Ergonomische Büromöbel (z. B. Schreibtisch, Drehstuhl) kannst du weiter absetzen: höchstens ${formatEuro(BUEROMOEBEL_LIMIT, true)} im Jahr und nur bei Einnahmen-Ausgaben-Rechnung.`;
    },
  },
  kilometergeld: {
    term: 'Kilometergeld',
    text: 'Fährst du beruflich mit deinem eigenen Fahrzeug, setzt du pro Kilometer einen fixen Betrag ab – statt Sprit, Service und Versicherung einzeln: Auto 0,50 €, Motorrad, Moped und Fahrrad 0,25 €. Höchstens für 30.000 km im Jahr. Notiere jede Fahrt (Datum, Strecke, Zweck, Kilometer).',
  },
  gesamtAbsetzbar: {
    term: 'Gesamt absetzbar',
    text: (year) =>
      `Alles, was deinen Gewinn senkt: deine Ausgaben (bzw. bei Pauschalierung der Pauschalsatz plus was zusätzlich zählt), die Abschreibung von Geräten${taxValues(year).arbeitsplatzpauschale ? ', deine SVS-Beiträge und die Arbeitsplatzpauschale' : ' und deine SVS-Beiträge'}.`,
  },
  abschreibung: {
    term: 'Abschreibung',
    text: 'Ein Gerät über 1.000 €, das du mehrere Jahre nutzt, setzt du nicht auf einmal ab. Der Kaufpreis wird gleichmäßig auf die Nutzungsdauer verteilt, z. B. ein Laptop um 1.500 € auf 3 Jahre mit je 500 €. Los geht es, sobald du das Gerät beruflich nutzt (Inbetriebnahme), nicht schon mit dem Kauf. Nutzt du es erst ab Juli, zählt im ersten Jahr nur die Hälfte. Im Steuerformular heißt das AfA (Kennzahl 9130).',
  },
  vorschreibung: {
    term: 'Vorschreibung',
    text: 'Die Rechnung der SVS, die du jedes Quartal bekommst (Ende Februar, Mai, August, November). Sie basiert zunächst auf einer Schätzung – daher die spätere Nachbemessung.',
  },
} satisfies Record<string, GlossaryEntry>;

export type GlossaryKey = keyof typeof GLOSSARY;

/** Erklärung mit den Werten des Jahres. */
export function glossaryText(key: GlossaryKey, year: number): string {
  const { text }: GlossaryEntry = GLOSSARY[key];
  return typeof text === 'function' ? text(year) : text;
}
