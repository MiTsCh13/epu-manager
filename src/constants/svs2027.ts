// SVS-Werte 2027 (GSVG/FSVG)
// Hier steht nur, was sich gegenüber 2026 ändert – alles andere gilt unverändert weiter (geprüft am 26.12.2026).
// Quellen:
// - BGBl. II Nr. 386/2026 vom 23.12.2026: § 48 GSVG (Höchstbeitragsgrundlage), § 74 Abs. 1 Z 1 ASVG (Unfallversicherung)
// - § 27 GSVG, Fassung 1.1.2027: PV 18,5 %, KV 6,8 % (unverändert)
// - svs.at „Neuerungen zum 1. Jänner 2027“: Geringfügigkeitsgrenze = Mindestbeitragsgrundlage 551,10 € (unverändert)
// - wko.at „Neuerungen für EPU 2027“: Selbständigenvorsorge 1,53 %, Umsatzgrenzen 55.000 €/60.500 € (unverändert)
import { SVS_2026, type SvsValues } from './svs2026';

export const SVS_2027: SvsValues = {
  ...SVS_2026,
  year: 2027,
  incomeTaxThreshold: 13846, // Tarifstufe 1, Wert 2027
  maxBasisMonthly: 8645,
  accidentFixed: 162.6, // 13,55 €/Monat
  reserveFixed: 162.6,
};
