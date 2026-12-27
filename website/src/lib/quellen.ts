// Offizielle Quellen, die mehrere Seiten verwenden
type Quelle = [name: string, url: string];
const RIS = 'https://ris.bka.gv.at/NormDokument.wxe?Abfrage=Bundesnormen&Gesetzesnummer=';

export const Q = {
  gewerbeordnung: ['RIS – Gewerbeordnung, § 2 (Ausnahmen)', `${RIS}10007517&Paragraf=2`],
  ustg11: ['RIS – Umsatzsteuergesetz, § 11 (Rechnungen)', `${RIS}10004873&Paragraf=11`],
  ustg6: ['RIS – Umsatzsteuergesetz, § 6 Abs. 1 Z 27 (Kleinunternehmer)', `${RIS}10004873&Paragraf=6`],
  urheberrecht: ['RIS – Urheberrechtsgesetz, § 24 (Werknutzungsbewilligung und Werknutzungsrecht)', `${RIS}10001848&Paragraf=24`],
  neueSelbstaendige: ['WKO – Neue Selbständige', 'https://www.wko.at/sozialversicherung/neue-selbstaendige'],
  ausnahmeGsvg: ['WKO – Sozialversicherung der Kleinunternehmer (Ausnahme auf Antrag)', 'https://www.wko.at/sozialversicherung/sozialversicherung-kleinunternehmer'],
  technikverleih: ['WKO – Infoblatt Organisation von Veranstaltungen (Vermietung von Licht- und Tonanlagen)', 'https://www.wko.at/stmk/tourismus-freizeitwirtschaft/freizeit-sportbetriebe/infoblatt-organisation-von-veranstaltungen.pdf'],
  fotografie: ['WKO – Berufsfotografie (freies Gewerbe)', 'https://wko.at/noe/fotografen'],
  privatunterricht: ['WKO – Merkblatt Privatunterricht', 'https://www.wko.at/noe/tourismus-freizeitwirtschaft/freizeit-sportbetriebe/merkblatt-privatunterricht'],
  fitness: ['WKO – Infopapier Fitnesstrainer, Personaltrainer, Privatunterricht', 'https://www.wko.at/oe/fitnessbetriebe/fitnesstrainer.pdf'],
  betriebsausgaben: ['WKO – Broschüre Betriebsausgaben', 'https://www.wko.at/oe/steuern/betriebsausgaben-gewinnermittlung-broschuere.pdf'],
  einnahmenAusgaben: ['WKO – Broschüre Einnahmen-Ausgaben-Rechnung', 'https://www.wko.at/oe/steuern/einnahmen-ausgabenrechnung-broschuere.pdf'],
  oeffi: ['WKO – Öffi-Ticket als Betriebsausgabe', 'https://www.wko.at/sbg/news/wie-kann-man-kosten-fuer-ein-oeffi-ticket-als-betriebsausgabe'],
  registrierkasse: ['USP – Registrierkassenpflicht', 'https://www.usp.gv.at/themen/steuern-finanzen/steuerliche-rechte-und-pflichten/registrierkassen.html'],
  reisen: ['WKO – Geschäftsreisen von Unternehmer:innen (Tagesgeld)', 'https://www.wko.at/steuern/geschaeftsreisen-unternehmen'],
  akm: ['WKO – Musik in der Gastronomie (AKM)', 'https://www.wko.at/wien/tourismus-freizeitwirtschaft/gastronomie/gastro-musik.pdf'],
  rechnung: ['WKO – Erfordernisse einer Rechnung', 'https://www.wko.at/steuern/rechnung-richtig-ausstellen'],
  kleinunternehmer: ['WKO – Kleinunternehmerregelung (Umsatzsteuer)', 'https://www.wko.at/steuern/kleinunternehmerregelung-umsatzsteuer'],
} satisfies Record<string, Quelle>;
