import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { ExpenseFormModal, type ExpenseEntry } from '@/components/expenses/ExpenseForm';
import { GLOSSARY } from '@/constants/glossary';
import type { Asset, Expense } from '@/types';

vi.mock('@/lib/supabase', () => ({ supabase: {} }));
vi.mock('@/contexts/AuthContext', () => ({ useAuth: () => ({ user: null, profileFor: () => null }) }));

const ok = async () => ({ error: null });
const render = (entry: ExpenseEntry) =>
  renderToStaticMarkup(
    <ExpenseFormModal
      open
      entry={entry}
      onClose={() => undefined}
      onSaveExpense={ok}
      onSaveAsset={ok}
      onDeleteExpense={ok}
      onDeleteAsset={ok}
    />,
  );

const asset = (category_label: string) =>
  ({ category_label, amount: 1500, amount_net: null, useful_life_years: 3, purchase_date: '2026-03-10', description: 'Lizenz', receipt_url: null }) as Asset;
const expense = { category_label: 'Büro & Software', amount: 1500, amount_net: null, expense_date: '2026-03-10', description: 'Jahresabo', receipt_url: null } as Expense;

describe('Ausgabenformular bei Anlagen', () => {
  it.each(['Büro & Software', 'Sonstige Ausgaben'])('%s verteilt: Kennzahl 9130 und Hinweis zur Inbetriebnahme', (label) => {
    const html = render({ kind: 'asset', asset: asset(label) });
    expect(html).toContain('Kennzahl 9130 · Abschreibungen auf das Anlagevermögen');
    expect(html).not.toContain('Kennzahl 9230');
    expect(html).toContain('aria-describedby="asset-date-hint"');
    expect(html).toMatch(/id="asset-date-hint"[^>]*>[^<]*Inbetriebnahme/);
  });

  it('sofort abgesetzt: Kennzahl 9230, kein Hinweis zur Inbetriebnahme', () => {
    const html = render({ kind: 'expense', expense });
    expect(html).toContain('Kennzahl 9230 · Übrige Betriebsausgaben');
    expect(html).not.toContain('asset-date-hint');
  });

  it('Glossar: Halbjahresregel hängt an der Nutzung, nicht am Kauf', () => {
    expect(GLOSSARY.abschreibung.text).toContain('Inbetriebnahme');
    expect(GLOSSARY.abschreibung.text).toContain('Nutzt du es erst ab Juli');
    expect(GLOSSARY.abschreibung.text).not.toContain('Kaufst du ab Juli');
  });
});
