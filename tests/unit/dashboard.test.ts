import { describe, expect, it } from 'vitest';
import { findCategoryById } from '@/constants/expenseCategories';
import { chartExpenses, openInvoicesSummary, topCategories } from '@/lib/dashboard';
import { expenseTotals } from '@/lib/expenses';

describe('openInvoicesSummary', () => {
  it('zählt gesendete + überfällige, ignoriert Entwürfe und bezahlte', () => {
    expect(
      openInvoicesSummary(
        [
          { status: 'sent', due_date: '2026-10-10', total: 890 },
          { status: 'sent', due_date: '2026-08-19', total: 2280 },
          { status: 'overdue', due_date: '2026-08-01', total: 100 },
          { status: 'draft', due_date: null, total: 1200 },
          { status: 'paid', due_date: '2026-01-01', total: 4200 },
        ],
        '2026-10-03',
      ),
    ).toEqual({ count: 3, total: 3270, overdueCount: 2 });
  });
});

describe('topCategories', () => {
  const e = (label: string, v: number) => ({ category_label: label, deductible_amount: v, amount: v });
  it('≤ N Kategorien unverändert', () => {
    expect(topCategories([e('A', 10), e('B', 20)])).toEqual([
      { label: 'B', total: 20 },
      { label: 'A', total: 10 },
    ]);
  });
  it('Rest als „Weitere“', () => {
    const r = topCategories([e('A', 60), e('B', 50), e('C', 40), e('D', 30), e('E', 20), e('F', 10), e('G', 5.5)]);
    expect(r).toHaveLength(6);
    expect(r[5]).toEqual({ label: 'Weitere', total: 15.5 });
  });
});

describe('chartExpenses: Büromöbel höchstens 300 € pro Kalenderjahr (ab 2027)', () => {
  const label = findCategoryById('bueromoebel')!.label;
  const e = (expense_date: string, v: number, category_label = label) => ({ category_label, amount: v, deductible_amount: v as number | null, expense_date });
  const chart = (rows: ReturnType<typeof e>[], from: string) => {
    const r = chartExpenses(rows, from);
    return { capped: r.furnitureCapped, data: topCategories(r.rows) };
  };

  it('kappt wie die Jahressumme', () => {
    const rows = [e('2027-03-01', 250), e('2027-02-01', 250), e('2027-02-01', 1000, 'Büro & Software')];
    const { capped, data } = chart(rows, '2027-01-01');
    expect(capped).toBe(true);
    expect(data).toEqual([{ label: 'Büro & Software', total: 1000 }, { label, total: 300 }]);
    const year = expenseTotals(rows.map((r) => ({ ...r, is_bewirtung: false, reimbursed: false })), 2027);
    expect(data.reduce((s, d) => s + d.total, 0)).toBe(year.deductible);
  });

  it('Käufe vor dem Zeitraum verbrauchen die Grenze mit', () => {
    expect(chart([e('2027-02-01', 200), e('2027-06-01', 200)], '2027-05-01')).toEqual({ capped: true, data: [{ label, total: 100 }] });
    expect(chart([e('2027-02-01', 300), e('2027-06-01', 200)], '2027-05-01')).toEqual({ capped: true, data: [] });
    // Zu viel war nur der Kauf davor: im Zeitraum fehlt nichts
    expect(chart([e('2027-02-01', 800), e('2027-06-01', 50, 'Porto')], '2027-05-01')).toEqual({ capped: false, data: [{ label: 'Porto', total: 50 }] });
  });

  it('Zeitraum über den Jahreswechsel: 2026 unverändert, danach je Jahr 300 €', () => {
    expect(chart([e('2026-12-01', 500), e('2027-01-10', 400)], '2026-11-01').data).toEqual([{ label, total: 800 }]);
    expect(chart([e('2027-12-01', 400), e('2028-01-10', 400)], '2027-11-01').data).toEqual([{ label, total: 600 }]);
  });

  it('ohne deductible_amount zählt der Betrag; genau 300 € ist nicht gekappt', () => {
    expect(chart([{ ...e('2027-02-01', 400), deductible_amount: null }], '2027-01-01').data).toEqual([{ label, total: 300 }]);
    expect(chart([e('2027-02-01', 300)], '2027-01-01').capped).toBe(false);
  });
});
