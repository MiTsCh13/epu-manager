// SVS- und Steuerwerte je Kalenderjahr. Neues Jahr: svsJJJJ.ts und taxJJJJ.ts anlegen und hier eintragen.
import { SVS_2026, type SvsValues } from './svs2026';
import { SVS_2027 } from './svs2027';
import { TAX_2026, type TaxYearValues } from './tax2026';
import { TAX_2027 } from './tax2027';

const YEARS: readonly { year: number; svs: SvsValues; tax: TaxYearValues }[] = [
  { year: 2026, svs: SVS_2026, tax: TAX_2026 },
  { year: 2027, svs: SVS_2027, tax: TAX_2027 },
];

/** Letztes Jahr, für das Klaro eigene Werte kennt. */
export const LATEST_VALUES_YEAR = YEARS.at(-1)!.year;

/** Werte des Jahres. Davor gelten die ältesten, danach die letzten bekannten Werte (siehe hasValuesFor). */
const forYear = (year: number) => [...YEARS].reverse().find((y) => y.year <= year) ?? YEARS[0]!;

export const svsValues = (year: number): SvsValues => forYear(year).svs;
export const taxValues = (year: number): TaxYearValues => forYear(year).tax;

/** false = Klaro rechnet für dieses Jahr nur vorläufig mit den letzten bekannten Werten. */
export const hasValuesFor = (year: number): boolean => year <= LATEST_VALUES_YEAR;
