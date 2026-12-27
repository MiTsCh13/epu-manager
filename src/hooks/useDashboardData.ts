import { useCallback, useEffect, useState } from 'react';
import { fetchAll } from '@/lib/fetchAll';
import { bookDueRecurring } from '@/lib/recurringSync';
import { supabase } from '@/lib/supabase';
import { chartExpenses } from '@/lib/dashboard';
import type { DateRange } from '@/lib/period';

export interface DashboardInvoice {
  status: string;
  due_date: string | null;
  total: number;
  subtotal: number;
  paid_at: string | null;
}

export interface DashboardExpense {
  category_label: string;
  amount: number;
  deductible_amount: number | null;
  expense_date: string;
}

/** Offene Rechnungen (immer) + Einnahmen (bezahlte Rechnungen, weitere Einnahmen) und Ausgaben im gewählten Zeitraum. */
export function useDashboardData(range: DateRange) {
  const [openInvoices, setOpenInvoices] = useState<DashboardInvoice[]>([]);
  const [paidInRange, setPaidInRange] = useState<DashboardInvoice[]>([]);
  const [expensesInRange, setExpensesInRange] = useState<DashboardExpense[]>([]);
  const [furnitureCapped, setFurnitureCapped] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    await bookDueRecurring(); // automatisch gebuchte Serien-Zahlungen zuerst anlegen
    setError(null);
    const cols = 'status, due_date, total, subtotal, paid_at';
    const [open, paid, inc, exp] = await Promise.all([
      supabase.from('invoices').select(cols).in('status', ['sent', 'overdue']),
      fetchAll((a, b) => supabase.from('invoices').select(cols).eq('status', 'paid').gte('paid_at', `${range.from}T00:00:00`).lte('paid_at', `${range.to}T23:59:59.999`).order('id').range(a, b)),
      fetchAll((a, b) => supabase.from('incomes').select('amount, amount_net, income_date').gte('income_date', range.from).lte('income_date', range.to).order('id').range(a, b)),
      // Ab Jahresbeginn: Die 300-€-Grenze für Büromöbel gilt pro Kalenderjahr, nicht pro Zeitraum
      fetchAll((a, b) => supabase.from('expenses').select('category_label, amount, deductible_amount, expense_date').gte('expense_date', `${range.from.slice(0, 4)}-01-01`).lte('expense_date', range.to).order('id').range(a, b)),
    ]);
    if (open.error || paid.error || inc.error || exp.error) {
      setError('Deine Übersicht konnte nicht geladen werden.');
    } else {
      const num = (i: (typeof open.data)[number]) => ({ ...i, total: Number(i.total), subtotal: Number(i.subtotal) });
      setOpenInvoices(open.data.map(num));
      // Weitere Einnahmen zählen wie bezahlte Rechnungen (Zahlungsdatum, netto)
      const incomes = inc.data.map((i) => ({
        status: 'paid',
        due_date: null,
        total: Number(i.amount),
        subtotal: Number(i.amount_net ?? i.amount),
        paid_at: i.income_date,
      }));
      setPaidInRange([...paid.data.map(num), ...incomes]);
      const chart = chartExpenses(
        exp.data.map((e) => ({
          ...e,
          amount: Number(e.amount),
          deductible_amount: e.deductible_amount === null ? null : Number(e.deductible_amount),
        })),
        range.from,
      );
      setExpensesInRange(chart.rows);
      setFurnitureCapped(chart.furnitureCapped);
    }
    setLoading(false);
  }, [range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load]);

  return { openInvoices, paidInRange, expensesInRange, furnitureCapped, loading, error, reload: load };
}
