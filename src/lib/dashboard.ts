// Dashboard-Kennzahlen: Monatsumsatz, offene Rechnungen, Top-Ausgabenkategorien
import { BUEROMOEBEL_LIMIT } from '@/constants/tax2026';
import { isCappedFurniture, sumByCategory } from './expenses';
import { getDisplayStatus } from './invoices';
import { round2 } from './money';

/** Offene (gesendete) Rechnungen: Anzahl, Summe, davon überfällig. */
export function openInvoicesSummary(
  invoices: readonly { status: string; due_date: string | null; total: number }[],
  today: string,
): { count: number; total: number; overdueCount: number } {
  let count = 0;
  let total = 0;
  let overdueCount = 0;
  for (const inv of invoices) {
    const s = getDisplayStatus(inv, today);
    if (s !== 'sent' && s !== 'overdue') continue;
    count++;
    total += Number(inv.total);
    if (s === 'overdue') overdueCount++;
  }
  return { count, total: round2(total), overdueCount };
}

type ChartExpense = { category_label: string; amount: number; deductible_amount: number | null; expense_date: string };

/**
 * Ausgaben fürs Diagramm ab `from`. Büromöbel zählen wie in der Jahressumme höchstens 300 € pro Kalenderjahr (ab 2027),
 * der Reihe nach ab dem ersten Kauf. `expenses` muss deshalb am 1. Jänner des Jahres von `from` beginnen.
 */
export function chartExpenses<T extends ChartExpense>(expenses: readonly T[], from: string): { rows: T[]; furnitureCapped: boolean } {
  const left = new Map<number, number>(); // Jahr → noch absetzbare Büromöbel
  const rows: T[] = [];
  let furnitureCapped = false;
  for (const e of [...expenses].sort((a, b) => a.expense_date.localeCompare(b.expense_date))) {
    const inRange = e.expense_date >= from;
    const year = Number(e.expense_date.slice(0, 4));
    if (!isCappedFurniture(e.category_label, year)) {
      if (inRange) rows.push(e);
      continue;
    }
    const full = e.deductible_amount ?? e.amount;
    const rest = left.get(year) ?? BUEROMOEBEL_LIMIT;
    const counted = round2(Math.min(full, rest));
    left.set(year, round2(rest - counted));
    if (!inRange) continue;
    if (counted < full) furnitureCapped = true;
    if (counted > 0) rows.push({ ...e, deductible_amount: counted });
  }
  return { rows, furnitureCapped };
}

/** Top-N-Kategorien; der Rest wird zu „Weitere“ zusammengefasst (nie mehr als N+1 Segmente). */
export function topCategories(
  expenses: readonly { category_label: string; deductible_amount: number | null; amount: number }[],
  n = 5,
): { label: string; total: number }[] {
  const all = sumByCategory(expenses);
  if (all.length <= n) return all;
  const rest = round2(all.slice(n).reduce((s, c) => s + c.total, 0));
  return [...all.slice(0, n), { label: 'Weitere', total: rest }];
}
