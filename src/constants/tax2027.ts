// Steuerwerte 2027 – nur was sich gegenüber 2026 ändert. Unverändert und für 2027 geprüft (26.12.2026): Pauschalsätze und
// Umsatzgrenzen, Grundfreibetrag, geringwertige Wirtschaftsgüter, Halbjahres-AfA, Tages- und Nächtigungsgeld,
// Kleinunternehmergrenze. Beim Kilometergeld nennt das BMF keine Änderung. Diese Werte stehen weiter in tax2026.ts.
import type { TaxYearValues } from './tax2026';

export const TAX_2027: TaxYearValues = {
  year: 2027,
  // § 33 Abs. 1 EStG iVm Inflationsanpassungsverordnung 2027, BGBl. II Nr. 260/2026
  incomeTaxBrackets: [
    { upTo: 13846, rate: 0 },
    { upTo: 22491, rate: 0.2 },
    { upTo: 37285, rate: 0.3 },
    { upTo: 71960, rate: 0.4 },
    { upTo: 107236, rate: 0.48 },
    { upTo: 1000000, rate: 0.5 },
    { upTo: Infinity, rate: 0.55 },
  ],
  // Abgeschafft für Wirtschaftsjahre ab 1.1.2027 (Budgetbegleitgesetz 2027-2028, BGBl. I Nr. 62/2026; § 124b Z 495 EStG).
  // Ergonomische Büromöbel bis 300 € im Jahr bleiben absetzbar (§ 4 Abs. 4 Z 8 EStG), aber nicht neben einer Pauschalierung (§ 17 EStG).
  arbeitsplatzpauschale: null,
};
