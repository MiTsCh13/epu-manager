import type { InvoicePrefill } from '@/lib/assistant';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';
import { ArrowLeft, ExternalLink, Eye, Plus, Send, Trash2 } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useClients } from '@/hooks/useClients';
import { useProducts } from '@/hooks/useProducts';
import { useTemplates } from '@/hooks/useTemplates';
import { closingTextFor, normalizeTemplate } from '@/lib/invoiceTemplates';
import { DEFAULT_NUMBER_FORMAT, nextInvoiceNumber } from '@/lib/invoiceNumbers';
import { useUsedInvoiceNumbers } from '@/hooks/useUsedInvoiceNumbers';
import { useUnsavedChangesGuard } from '@/hooks/useUnsavedChangesGuard';
import { invoiceErrorMessage } from '@/hooks/useInvoices';
import { supabase } from '@/lib/supabase';
import { yearOfDate } from '@/lib/taxYears';
import { getAccessState } from '@/lib/subscription';
import {
  addDays,
  hasFormErrors,
  parseLineItems,
  toISODate,
  validateInvoiceForm,
  type InvoiceFormErrors,
  formatDate,
} from '@/lib/invoices';
import { formatDecimalInput, formatEuro } from '@/lib/money';
import { calculateInvoiceTotals, isSimplifiedForKleinunternehmer, validateInvoiceUStG11 } from '@/lib/tax';
import type { ClientFormData } from '@/lib/validation';
import { lineToProductForm, type ProductFormData } from '@/lib/products';
import { KLEINUNTERNEHMER_NOTE, VAT_RATES } from '@/constants/tax2026';
import { countryName } from '@/constants/countries';
import { PageWrapper } from '@/components/layout/PageWrapper';
import { ClientFormModal } from '@/components/clients/ClientForm';
import { ProductFormModal } from '@/components/products/ProductForm';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field, Select } from '@/components/ui/Field';
import { PlaceholderText } from '@/components/templates/TemplateFields';
import { Modal } from '@/components/ui/Modal';
import { UnsavedChangesModal } from '@/components/ui/UnsavedChangesModal';
import { Term } from '@/components/ui/Tooltip';
import { LineItemsEditor, newRow, type LineItemRow } from './LineItemsEditor';
import { PdfPreviewModal } from './PdfPreviewModal';
import type { Invoice, InvoicePaymentMethod, LineItem, VatRate } from '@/types';
import { uid } from '@/lib/uid';

interface FormState {
  clientId: string;
  invoiceNumber: string;
  numberTouched: boolean;
  invoiceDate: string;
  dueDate: string;
  dueTouched: boolean;
  payment: InvoicePaymentMethod;
  serviceFrom: string;
  serviceTouched: boolean;
  serviceTo: string;
  isPeriod: boolean;
  rows: LineItemRow[];
  vatRate: VatRate;
  templateId: string; // '' = noch keine gewählt (neue Rechnung, Vorlagen laden noch)
  templateTouched: boolean; // selbst gewählt → Kundenwechsel ändert sie nicht mehr
  intro: string;
  notes: string;
  footer: string;
  // Selbst geänderte Texte überschreibt ein Vorlagenwechsel nicht
  touched: { intro: boolean; notes: boolean; footer: boolean };
}

function initialState(invoice: Invoice | null, isKU: boolean, prefill?: InvoicePrefill | null): FormState {
  const today = toISODate(new Date());
  if (!invoice) {
    return {
      clientId: prefill?.clientId ?? '',
      invoiceNumber: '',
      numberTouched: false,
      invoiceDate: today,
      dueDate: addDays(today, 14),
      dueTouched: false,
      payment: 'transfer',
      serviceFrom: prefill?.serviceDate ?? today,
      serviceTouched: !!prefill?.serviceDate,
      serviceTo: '',
      isPeriod: false,
      // Vom Assistenten: Positionen übernehmen
      rows: prefill?.rows.length ? prefill.rows.map((r) => ({ ...newRow(), ...r })) : [newRow()],
      vatRate: isKU ? 0 : 20,
      templateId: '',
      templateTouched: false,
      intro: '',
      notes: '',
      footer: '',
      touched: { intro: false, notes: false, footer: false },
    };
  }
  const items = (invoice.line_items as unknown as LineItem[]) ?? [];
  return {
    clientId: invoice.client_id ?? '',
    invoiceNumber: invoice.invoice_number,
    numberTouched: true,
    invoiceDate: invoice.invoice_date,
    dueDate: invoice.due_date ?? '',
    dueTouched: true,
    payment: invoice.payment_method === 'cash' ? 'cash' : 'transfer',
    serviceFrom: invoice.service_date_from ?? invoice.invoice_date,
    serviceTouched: true,
    serviceTo: invoice.service_date_to ?? '',
    isPeriod: !!invoice.service_date_to,
    rows: items.length
      ? items.map((i) => ({
          key: uid(),
          description: i.description,
          quantity: formatDecimalInput(i.quantity),
          unit_price: formatDecimalInput(i.unit_price),
          unit: i.unit ?? '',
        }))
      : [newRow()],
    vatRate: Number(invoice.vat_rate) as VatRate,
    templateId: invoice.template_id ?? '',
    templateTouched: true,
    intro: invoice.intro_text ?? '',
    notes: invoice.notes ?? '',
    footer: invoice.footer_text ?? '',
    touched: { intro: true, notes: true, footer: true },
  };
}

/** Neue Rechnung bzw. Entwurf bearbeiten. Ausgestellte Rechnungen zeigt InvoiceDetail. */
export function InvoiceEditor({ invoice, prefill }: { invoice: Invoice | null; prefill?: InvoicePrefill | null }) {
  const navigate = useNavigate();
  const { profile, profileFor } = useAuth();
  // Kleinunternehmer-Status im Jahr der Leistung (UStR Rz 995: im Kalenderjahr ausgeführte Umsätze) – wie in der DB:
  // Ende des Leistungszeitraums, sonst Leistungsdatum, sonst Rechnungsdatum
  const kuIn = (date: string | null | undefined) => profileFor(yearOfDate(date))?.is_kleinunternehmer ?? true;
  const [form, setForm] = useState<FormState>(() =>
    initialState(invoice, kuIn(invoice?.service_date_to ?? invoice?.service_date_from ?? invoice?.invoice_date ?? prefill?.serviceDate), prefill),
  );
  const isKU = kuIn((form.isPeriod && form.serviceTo) || form.serviceFrom || form.invoiceDate);
  // Neue Selbstständige stellen Honorarnoten aus, Gewerbetreibende Rechnungen. Entwürfe folgen dem aktuellen Profil.
  const isHonorarnote = profile?.business_type === 'neue_selbstaendige';
  const expired = !!profile && getAccessState(profile).kind === 'expired';
  const { clients, loading: clientsLoading, create: createClient } = useClients();

  const { products, create: createProduct, markUsed } = useProducts();
  // „Als Produkt speichern“: welche Position, vorbefüllt mit ihren Werten
  const [productDraft, setProductDraft] = useState<{ rowKey: string; form: ProductFormData } | null>(null);
  const { templates, defaultTemplate } = useTemplates();
  const [errors, setErrors] = useState<InvoiceFormErrors>({});
  const [ustErrors, setUstErrors] = useState<string[]>([]);
  const [ustWarnings, setUstWarnings] = useState<string[]>([]);
  const [saving, setSaving] = useState<'draft' | 'sent' | 'delete' | 'pdf' | 'leave' | null>(null);

  // Ungespeicherte Änderungen: Klaro füllt beim Öffnen einiges selbst aus (Nummer, Vorlage, Texte) – das zählt nicht.
  // Maßgeblich ist der Stand bei der ersten eigenen Eingabe; danach gilt jede Abweichung davon als ungespeichert.
  const snapshot = JSON.stringify(form);
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const baseline = useRef(snapshot);
  // Vom Assistenten vorausgefüllt: Das ist schon Inhalt, der verloren ginge
  const interacted = useRef(!!prefill);
  const leaving = useRef(false); // nach Ausstellen/Löschen: ohne Rückfrage weiter
  useEffect(() => {
    if (!interacted.current) baseline.current = snapshot;
  }, [snapshot]);
  const markInteracted = () => {
    interacted.current = true;
  };
  // Klicks zählen nur auf Bedienelementen (Position hinzufügen, Pfeile, Bar/Überweisung …) – nicht Antippen zum Scrollen
  const markClick = (e: { target: EventTarget }) => {
    if ((e.target as Element).closest('button, [role=radio], a')) markInteracted();
  };
  // Gespeichert wird der Stand beim Klick – was währenddessen noch getippt wird, bleibt ungespeichert
  const markSaved = (snap: string) => {
    baseline.current = snap;
  };
  const isDirty = () => !leaving.current && interacted.current && snapshotRef.current !== baseline.current;
  const blocker = useUnsavedChangesGuard(isDirty, isDirty());
  const [confirmIssue, setConfirmIssue] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [clientModal, setClientModal] = useState(false);
  const [preview, setPreview] = useState<Invoice | null>(null);

  const set = (patch: Partial<FormState>) => setForm((f) => ({ ...f, ...patch }));

  // Leistung in ein Jahr mit anderem Kleinunternehmer-Status verschoben → passenden USt-Satz vorschlagen
  const lastKU = useRef(isKU);
  useEffect(() => {
    if (lastKU.current === isKU) return;
    lastKU.current = isKU;
    // Kleinunternehmer rechnen ohne USt (Satz egal); zurück zur USt-Pflicht: 20 % nur statt 0 %, gewählte 10/13 % bleiben
    if (!isKU) setForm((f) => (f.vatRate === 0 ? { ...f, vatRate: 20 } : f));
  }, [isKU]);

  // Vergebene Nummern laden → nächste fortlaufende Nummer im Format aus den Einstellungen vorschlagen
  const used = useUsedInvoiceNumbers(!invoice);
  const numberFormat = profile?.invoice_number_format ?? DEFAULT_NUMBER_FORMAT;
  const numberDate = form.invoiceDate || toISODate(new Date());
  useEffect(() => {
    if (!used || form.numberTouched) return;
    set({ invoiceNumber: nextInvoiceNumber(numberFormat, numberDate, used.numbers, used.formats) });
    // Wurde schon vor dem Laden der Nummer geprüft, die Fehlermeldung wieder ausblenden
    setErrors((e) => ({ ...e, invoiceNumber: undefined }));
  }, [used, form.numberTouched, numberFormat, numberDate]);

  const lineItems = useMemo(() => parseLineItems(form.rows), [form.rows]);
  const totals = useMemo(
    () => calculateInvoiceTotals({ lineItems, vatRate: form.vatRate, isKleinunternehmer: isKU }),
    [lineItems, form.vatRate, isKU],
  );
  const client = clients.find((c) => c.id === form.clientId) ?? null;
  const template = templates.find((t) => t.id === form.templateId) ?? defaultTemplate;
  const paymentDays = normalizeTemplate(template?.settings).payment.days;

  /** Vorlage übernehmen: Texte (solange nicht selbst geändert) und Zahlungsziel (solange nicht selbst gesetzt). */
  function applyTemplate(id: string, f: FormState, touched = f.templateTouched): Partial<FormState> {
    const t = templates.find((x) => x.id === id);
    if (!t) return {};
    const s = normalizeTemplate(t.settings);
    return {
      templateId: id,
      templateTouched: touched,
      ...(!f.touched.intro && { intro: s.intro }),
      ...(!f.touched.notes && { notes: closingTextFor(s, f.payment) }),
      ...(!f.touched.footer && { footer: s.footer.text }),
      ...(!f.dueTouched && f.invoiceDate && { dueDate: addDays(f.invoiceDate, s.payment.days) }),
    };
  }

  // Neue Rechnung: sobald Vorlagen (und Kunden) geladen sind, die Vorlage des Kunden bzw. den Standard übernehmen
  useEffect(() => {
    if (invoice || !defaultTemplate) return;
    setForm((f) => {
      if (f.templateTouched) return f;
      const wanted = clients.find((c) => c.id === f.clientId)?.template_id ?? defaultTemplate.id;
      return wanted === f.templateId ? f : { ...f, ...applyTemplate(wanted, f, false) };
    });
    // applyTemplate liest nur `templates` – über defaultTemplate und templates.length abgedeckt
  }, [invoice, defaultTemplate, templates.length, clients]);

  function onClientChange(clientId: string) {
    const c = clients.find((x) => x.id === clientId);
    // Vorlage des Kunden, sonst Standard – außer man hat selbst eine gewählt
    const id = !form.templateTouched ? (c?.template_id ?? defaultTemplate?.id) : undefined;
    set({ clientId, ...(id && id !== form.templateId && applyTemplate(id, form)) });
  }

  /** Überweisung ↔ bar: „Text unten“ wechselt mit, solange er noch der Vorschlag der Vorlage ist. */
  function onPaymentChange(payment: InvoicePaymentMethod) {
    if (payment === form.payment) return;
    const s = normalizeTemplate(template?.settings);
    const unchanged = !form.touched.notes || form.notes.trim() === closingTextFor(s, form.payment).trim();
    set({
      payment,
      ...(unchanged && { notes: closingTextFor(s, payment), touched: { ...form.touched, notes: false } }),
      ...(payment === 'transfer' && !form.dueDate && form.invoiceDate && { dueDate: addDays(form.invoiceDate, paymentDays), dueTouched: false }),
    });
  }

  function onInvoiceDateChange(date: string) {
    set({
      invoiceDate: date,
      ...(!form.dueTouched && date && { dueDate: addDays(date, paymentDays) }),
      ...(!form.serviceTouched && { serviceFrom: date }),
    });
  }

  function payload(status: 'draft' | 'sent') {
    const cash = form.payment === 'cash';
    return {
      client_id: form.clientId || null,
      invoice_number: form.invoiceNumber.trim(),
      invoice_date: form.invoiceDate,
      due_date: cash ? null : form.dueDate || null,
      payment_method: form.payment,
      service_date_from: form.serviceFrom || null,
      service_date_to: form.isPeriod && form.serviceTo ? form.serviceTo : null,
      is_honorarnote: isHonorarnote,
      line_items: lineItems as unknown as Invoice['line_items'],
      vat_rate: totals.vatRate,
      subtotal: totals.subtotal,
      vat_amount: totals.vatAmount,
      total: totals.total,
      template_id: form.templateId || null,
      intro_text: form.intro.trim() || null,
      notes: form.notes.trim() || null,
      footer_text: form.footer.trim() || null,
      // Bar bezahlt: mit dem Ausstellen gleich bezahlt, Zahlungseingang am Rechnungsdatum
      status: status === 'sent' && cash ? 'paid' : status,
      paid_at: status === 'sent' && cash ? form.invoiceDate : null,
    };
  }

  function validateForm(): boolean {
    const e = validateInvoiceForm({
      invoiceNumber: form.invoiceNumber,
      invoiceDate: form.invoiceDate,
      dueDate: form.payment === 'cash' ? '' : form.dueDate,
      serviceFrom: form.serviceFrom,
      serviceTo: form.isPeriod ? form.serviceTo : '',
      items: form.rows,
    });
    setErrors(e);
    return !hasFormErrors(e);
  }

  /** Speichert und liefert die gespeicherte Zeile (null bei Fehler). */
  async function persist(status: 'draft' | 'sent'): Promise<Invoice | null> {
    const data = payload(status);
    const { data: saved, error } = invoice
      ? await supabase.from('invoices').update(data).eq('id', invoice.id).select().single()
      : await supabase.from('invoices').insert(data).select().single();
    if (error) {
      toast.error(invoiceErrorMessage(error, 'Die Rechnung konnte nicht gespeichert werden.'));
      return null;
    }
    void markUsed(form.rows.flatMap((r) => (r.productId ? [r.productId] : [])));
    return saved;
  }

  async function save(status: 'draft' | 'sent') {
    setSaving(status);
    const snap = snapshotRef.current;
    const saved = await persist(status);
    setSaving(null);
    if (!saved) return;
    markSaved(snap);
    if (status === 'sent') leaving.current = true;
    if (status === 'draft') {
      toast.success('Entwurf gespeichert');
      if (!invoice) navigate(`/rechnungen/${saved.id}`, { replace: true });
    } else {
      toast.success(form.payment === 'cash' ? `${form.invoiceNumber} ausgestellt und als bar bezahlt verbucht` : `${form.invoiceNumber} ausgestellt`);
      navigate(`/rechnungen/${saved.id}`, { replace: true, state: { refreshed: Date.now() } });
    }
  }

  /** Entwurf speichern und PDF-Vorschau (mit Wasserzeichen „ENTWURF“) öffnen. */
  async function handlePreview() {
    setUstErrors([]);
    if (!validateForm()) return;
    setSaving('pdf');
    const snap = snapshotRef.current;
    const saved = await persist('draft');
    setSaving(null);
    if (saved) {
      markSaved(snap);
      setPreview(saved);
    }
  }

  function handleSaveDraft() {
    setUstErrors([]);
    if (validateForm()) void save('draft');
  }

  function handleIssue() {
    if (!validateForm()) {
      setUstErrors([]);
      return;
    }
    // Kunde gewählt, aber (noch) nicht geladen: Land und Anschrift sind unbekannt – nicht als „ohne Kunde“ prüfen
    if (form.clientId && !client) {
      toast.error(clientsLoading ? 'Dein Kunde wird noch geladen. Bitte versuch es gleich noch einmal.' : 'Der Kunde konnte nicht geladen werden. Bitte lade die Seite neu.');
      return;
    }
    const check = validateInvoiceUStG11({
      issuer: {
        name: profile?.business_name || profile?.full_name,
        address: profile?.address,
        zip_code: profile?.zip_code,
        city: profile?.city,
        uid_number: profile?.uid_number,
        iban: profile?.iban,
        isKleinunternehmer: isKU,
      },
      recipient: client,
      invoiceNumber: form.invoiceNumber,
      invoiceDate: form.invoiceDate,
      serviceDate: form.serviceFrom,
      lineItems,
      total: totals.total,
    });
    setUstErrors(check.errors);
    setUstWarnings(check.warnings);
    if (check.valid) setConfirmIssue(true);
    else window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  async function handleDelete() {
    if (!invoice) return;
    setSaving('delete');
    const { data, error } = await supabase.from('invoices').delete().eq('id', invoice.id).eq('status', 'draft').select('id');
    setSaving(null);
    if (error || data.length === 0) {
      toast.error('Der Entwurf konnte nicht gelöscht werden.');
      return;
    }
    toast.success('Entwurf gelöscht');
    leaving.current = true;
    navigate('/rechnungen', { replace: true });
  }

  async function handleCreateClient(data: ClientFormData): Promise<boolean> {
    const result = await createClient(data);
    if (result.error !== null) {
      toast.error(result.error);
      return false;
    }
    onClientChange(result.data.id);
    toast.success(`${result.data.name} angelegt`);
    return true;
  }

  const docLabel = isHonorarnote ? 'Honorarnote' : 'Rechnung';
  const clientOptions = [
    { value: '', label: clientsLoading ? 'Kunden werden geladen …' : 'Kunde auswählen …' },
    ...clients.map((c) => ({ value: c.id, label: c.name })),
  ];
  const clientAddress = client && [client.address, [client.zip_code, client.city].filter(Boolean).join(' '), client.country !== 'AT' ? countryName(client.country) : '']
    .filter(Boolean)
    .join(', ');

  /** Aus dem Fenster „Änderungen nicht gespeichert“: als Entwurf speichern, dann die Seite verlassen. */
  async function saveBeforeLeaving(): Promise<boolean> {
    setUstErrors([]);
    if (!validateForm()) {
      toast.error('Bitte ergänze zuerst die rot markierten Angaben.');
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return false;
    }
    setSaving('leave');
    const snap = snapshotRef.current;
    const saved = await persist('draft');
    setSaving(null);
    if (!saved) return false;
    markSaved(snap);
    toast.success('Entwurf gespeichert');
    return true;
  }

  return (
    // Erste eigene Eingabe merken (Tippen, auch Einfügen oder Autofill, Bedienelemente) – siehe „Ungespeicherte Änderungen“ oben
    <div className="contents" onClickCapture={markClick} onInputCapture={markInteracted} onChangeCapture={markInteracted}>
    <PageWrapper
      title={invoice ? `Entwurf ${invoice.invoice_number}` : `Neue ${docLabel}`}
      description="Klaro prüft alle Pflichtangaben nach § 11 UStG, bevor du die Rechnung ausstellst."
      actions={
        <Link to="/rechnungen" className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-sm font-medium text-slate-600 hover:bg-slate-100">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Alle Rechnungen
        </Link>
      }
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          handleSaveDraft();
        }}
        className="space-y-6 pb-[calc(6rem+env(safe-area-inset-bottom))] lg:pb-0"
      >
        {expired && (
          <Alert type="warning" title="Deine Testphase ist abgelaufen">
            Entwürfe kannst du weiter bearbeiten. Zum Ausstellen brauchst du{' '}
            <Link to="/einstellungen" className="font-semibold underline">
              Klaro Pro
            </Link>
            .
          </Alert>
        )}

        {ustErrors.length > 0 && (
          <Alert type="critical" title="Bevor du die Rechnung ausstellen kannst, fehlt noch:">
            <ul className="list-disc space-y-0.5 pl-5">
              {ustErrors.map((e) => (
                <li key={e}>{e}</li>
              ))}
            </ul>
            {ustErrors.some((e) => e.startsWith('Dein') || e.startsWith('Deine') || e.startsWith('IBAN')) && (
              <p className="mt-2">
                Deine eigenen Angaben ergänzt du in den{' '}
                <Link to="/einstellungen" className="font-semibold underline">
                  Einstellungen
                </Link>
                .
              </p>
            )}
          </Alert>
        )}

        {/* Kunde */}
        <section className="space-y-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200 sm:p-6">
          {isHonorarnote && (
            <p className="text-xs text-slate-500">
              Als Neue:r Selbstständige:r heißt dein Dokument <strong className="font-medium text-slate-700">Honorarnote</strong>.
              Rechtlich ist es eine Rechnung, es gelten dieselben Regeln.
            </p>
          )}

          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <Select
              className="flex-1"
              label="Kunde"
              value={form.clientId}
              options={clientOptions}
              onChange={(e) => onClientChange(e.target.value)}
            />
            <Button variant="secondary" icon={<Plus className="h-4 w-4" />} onClick={() => setClientModal(true)}>
              Neuer Kunde
            </Button>
          </div>
          {client && (
            <p className="text-sm text-slate-600">
              {clientAddress ||
                (isSimplifiedForKleinunternehmer(isKU, client.country) ? (
                  'Keine Adresse hinterlegt.'
                ) : (
                  <span className="text-amber-700">Keine Adresse hinterlegt – bei Rechnungen über 400 € Pflicht.</span>
                ))}
              {client.uid_number && <span className="text-slate-500"> · {client.uid_number}</span>}
            </p>
          )}
        </section>

        {invoice?.reopened_at && (
          <Alert type="info" title={`Diese ${docLabel} war schon ausgestellt`}>
            Bessere aus, was nicht passt. Prüf auch Rechnungsdatum und „Zahlbar bis“: Sie ändern sich nicht von selbst.
          </Alert>
        )}

        {/* Nummer + Daten */}
        <section className="grid gap-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200 sm:grid-cols-2 sm:p-6 lg:grid-cols-3">
          <Field
            label={isHonorarnote ? 'Honorarnoten-Nummer' : 'Rechnungsnummer'}
            value={form.invoiceNumber}
            error={errors.invoiceNumber}
            // Zurückgeholt: Die Nummer war schon vergeben und bleibt – sonst entstünde eine Lücke
            readOnly={!!invoice?.reopened_at}
            hint={invoice?.reopened_at ? 'Bleibt gleich, weil diese Nummer schon vergeben war.' : 'Fortlaufend vergeben – du kannst sie anpassen.'}
            onChange={(e) => set({ invoiceNumber: e.target.value, numberTouched: true })}
          />
          <Field
            label="Rechnungsdatum"
            type="date"
            value={form.invoiceDate}
            error={errors.invoiceDate}
            onChange={(e) => onInvoiceDateChange(e.target.value)}
          />
          <fieldset>
            <legend className="mb-1 text-sm font-medium text-slate-700">Bezahlung</legend>
            <div className="flex rounded-lg bg-slate-100 p-1" role="radiogroup" aria-label="Bezahlung">
              {(
                [
                  ['transfer', 'Überweisung'],
                  ['cash', 'Bar bezahlt'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={value}
                  type="button"
                  role="radio"
                  aria-checked={form.payment === value}
                  onClick={() => onPaymentChange(value)}
                  className={`min-h-[36px] flex-1 rounded-md px-3 text-sm font-medium ${
                    form.payment === value ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {form.payment === 'cash' && (
              <p className="mt-1 text-xs text-slate-500">Gilt beim Ausstellen als bezahlt am Rechnungsdatum – ohne Zahlungsaufforderung auf der Rechnung.</p>
            )}
          </fieldset>
          {form.payment === 'transfer' && (
            <Field
              label="Zahlbar bis"
              type="date"
              value={form.dueDate}
              error={errors.dueDate}
              hint={`Laut Vorlage: ${paymentDays} Tage`}
              onChange={(e) => set({ dueDate: e.target.value, dueTouched: true })}
            />
          )}
          <div className="sm:col-span-2 lg:col-span-3">
            <div className="mb-2 flex items-center gap-2">
              <span className="text-sm font-medium text-slate-700">Leistungsdatum</span>
              <label className="ml-auto inline-flex cursor-pointer items-center gap-2 text-sm text-slate-600">
                <input
                  type="checkbox"
                  className="h-4 w-4 rounded border-slate-300 text-primary focus:ring-primary"
                  checked={form.isPeriod}
                  onChange={(e) => set({ isPeriod: e.target.checked })}
                />
                Zeitraum
              </label>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                label={form.isPeriod ? 'Von' : 'Tag der Leistung'}
                type="date"
                value={form.serviceFrom}
                hint="Pflichtangabe: wann du die Leistung erbracht hast."
                onChange={(e) => set({ serviceFrom: e.target.value, serviceTouched: true })}
              />
              {form.isPeriod && (
                <Field
                  label="Bis"
                  type="date"
                  value={form.serviceTo}
                  error={errors.serviceTo}
                  onChange={(e) => set({ serviceTo: e.target.value })}
                />
              )}
            </div>
          </div>
        </section>

        {/* Positionen */}
        <section className="rounded-2xl bg-white p-4 ring-1 ring-slate-200 sm:p-6">
          <h2 className="mb-3 text-base font-semibold text-slate-900">Positionen</h2>
          <LineItemsEditor
            rows={form.rows}
            onChange={(rows) => set({ rows })}
            errors={errors.itemErrors}
            listError={errors.items}
            products={products}
            onSaveProduct={(row) => setProductDraft({ rowKey: row.key, form: lineToProductForm(row) })}
          />

          <div className="mt-6 flex flex-col gap-4 border-t border-slate-100 pt-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="sm:max-w-xs">
              {isKU ? (
                <Alert type="info">
                  <Term k="kleinunternehmer">Als Kleinunternehmer</Term> verrechnest du keine USt. Auf der Rechnung steht
                  automatisch: „{KLEINUNTERNEHMER_NOTE}“
                </Alert>
              ) : (
                <Select
                  label="Umsatzsteuer"
                  value={String(form.vatRate)}
                  options={VAT_RATES.map((r) => ({ value: String(r), label: `${r} %` }))}
                  onChange={(e) => set({ vatRate: Number(e.target.value) as VatRate })}
                />
              )}
            </div>
            <dl className="w-full space-y-1 text-sm sm:w-72">
              <div className="flex justify-between text-slate-600">
                <dt>Summe netto</dt>
                <dd className="tabular-nums">{formatEuro(totals.subtotal)}</dd>
              </div>
              <div className="flex justify-between text-slate-600">
                <dt>USt {totals.vatRate} %</dt>
                <dd className="tabular-nums">{formatEuro(totals.vatAmount)}</dd>
              </div>
              <div className="flex justify-between border-t border-slate-200 pt-2 text-base font-semibold text-slate-900">
                <dt>Gesamt</dt>
                <dd className="tabular-nums" data-testid="invoice-total">
                  {formatEuro(totals.total)}
                </dd>
              </div>
            </dl>
          </div>
        </section>

        {/* Vorlage + Texte */}
        <section className="space-y-4 rounded-2xl bg-white p-4 ring-1 ring-slate-200 sm:p-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            {templates.length > 1 ? (
              <Select
                className="flex-1"
                label="Vorlage"
                value={form.templateId || defaultTemplate?.id || ''}
                options={templates.map((t) => ({ value: t.id, label: t.is_default ? `${t.name} (Standard)` : t.name }))}
                hint={client?.template_id && client.template_id === form.templateId ? `Die Vorlage für ${client.name}.` : undefined}
                onChange={(e) => set(applyTemplate(e.target.value, form, true))}
              />
            ) : (
              <p className="flex-1 text-sm text-slate-600">
                Aussehen laut Vorlage <strong className="font-medium text-slate-900">{template?.name ?? 'Standard'}</strong>.
              </p>
            )}
            {template && (
              <Link
                to={`/vorlagen/${template.id}`}
                target="_blank"
                rel="noopener"
                title="Öffnet in einem neuen Tab – deine Rechnung bleibt hier offen"
                className="inline-flex min-h-[44px] items-center gap-1 text-sm font-semibold text-primary hover:underline"
              >
                Vorlage gestalten
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            )}
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            <PlaceholderText
              id="inv-intro"
              title="Text oben"
              rows={3}
              placeholder="z. B. Hiermit stelle ich folgende Leistungen in Rechnung:"
              hint="Steht über den Positionen."
              value={form.intro}
              onChange={(intro) => set({ intro, touched: { ...form.touched, intro: true } })}
            />
            <PlaceholderText
              id="inv-notes"
              title="Text unten"
              rows={3}
              placeholder={form.payment === 'cash' ? 'z. B. Der Rechnungsbetrag wurde bar bezahlt und dankend erhalten.' : 'z. B. Vielen Dank für Ihren Auftrag!'}
              hint={
                form.payment === 'cash'
                  ? 'Steht unter den Positionen – bei Barzahlung der Bar-Text aus der Vorlage.'
                  : 'Steht unter den Positionen. Die Platzhalter setzt Klaro beim Erstellen der PDF ein.'
              }
              value={form.notes}
              onChange={(notes) => set({ notes, touched: { ...form.touched, notes: true } })}
            />
          </div>
          <PlaceholderText
            id="inv-footer"
            title="Fußzeile"
            rows={2}
            placeholder="z. B. Firmenbuch, Gerichtsstand"
            hint="Erscheint ganz unten auf der Rechnung."
            value={form.footer}
            onChange={(footer) => set({ footer, touched: { ...form.touched, footer: true } })}
          />
        </section>

        {/* Aktionen – am Handy fixiert über der Bottom-Navigation */}
        <div className="fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-10 border-t border-slate-200 bg-white/95 px-4 py-3 backdrop-blur lg:static lg:border-0 lg:bg-transparent lg:p-0">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-2 lg:justify-end">
            {invoice && (
              <Button
                variant="ghost"
                className="text-red-600 hover:bg-red-50 hover:text-red-700"
                icon={<Trash2 className="h-4 w-4" />}
                onClick={() => setConfirmDelete(true)}
                disabled={!!saving}
              >
                <span className="hidden sm:inline">Entwurf löschen</span>
                <span className="sr-only sm:hidden">Entwurf löschen</span>
              </Button>
            )}
            <Button
              variant="ghost"
              icon={<Eye className="h-4 w-4" />}
              loading={saving === 'pdf'}
              disabled={!!saving}
              onClick={() => void handlePreview()}
              title="Entwurf speichern und PDF-Vorschau öffnen"
            >
              <span className="hidden sm:inline">Vorschau</span>
              <span className="sr-only sm:hidden">Vorschau</span>
            </Button>
            <Button
              type="submit"
              variant="secondary"
              className="flex-1 whitespace-nowrap lg:flex-none"
              loading={saving === 'draft'}
              disabled={!!saving}
              aria-label="Entwurf speichern"
            >
              {/* Am Handy kurz, damit beide Knöpfe nebeneinander Platz haben */}
              <span className="sm:hidden">Speichern</span>
              <span className="hidden sm:inline">Entwurf speichern</span>
            </Button>
            <Button className="flex-1 whitespace-nowrap lg:flex-none" icon={<Send className="h-4 w-4" />} onClick={handleIssue} disabled={!!saving || expired}>
              Ausstellen
            </Button>
          </div>
        </div>
      </form>

      <PdfPreviewModal
        invoice={preview}
        onClose={() => {
          // Neue Rechnung: nach dem ersten Speichern zur Entwurfs-URL wechseln
          if (!invoice && preview) navigate(`/rechnungen/${preview.id}`, { replace: true });
          setPreview(null);
        }}
      />

      <ClientFormModal open={clientModal} client={null} onClose={() => setClientModal(false)} onSubmit={handleCreateClient} />

      <Modal
        open={confirmIssue}
        onClose={() => saving !== 'sent' && setConfirmIssue(false)}
        size="sm"
        title={`${docLabel} ausstellen?`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmIssue(false)} disabled={saving === 'sent'}>
              Abbrechen
            </Button>
            <Button loading={saving === 'sent'} onClick={() => void save('sent')}>
              Jetzt ausstellen
            </Button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-slate-700">
          <p>
            <strong>{form.invoiceNumber}</strong> an <strong>{client?.name ?? 'ohne Kunde'}</strong> über{' '}
            <strong>{formatEuro(totals.total)}</strong>, Rechnungsdatum <strong>{formatDate(form.invoiceDate)}</strong>
            {form.dueDate && form.payment !== 'cash' && (
              <>
                , zahlbar bis <strong>{formatDate(form.dueDate)}</strong>
              </>
            )}
            {form.payment === 'cash' ? ', bar bezahlt – wird gleich als bezahlt verbucht.' : '.'}
          </p>
          <p>
            Solange du die {docLabel} niemandem gegeben hast, kannst du sie noch zurück zum Entwurf holen. Danach korrigierst du
            Fehler mit einer Stornorechnung: einer Gegenrechnung, die sie aufhebt.
          </p>
          {ustWarnings.map((w) => (
            <Alert key={w} type="warning">
              {w}
            </Alert>
          ))}
        </div>
      </Modal>

      <ProductFormModal
        key={productDraft?.rowKey ?? 'none'}
        open={!!productDraft}
        product={null}
        initial={productDraft?.form}
        others={products}
        onClose={() => setProductDraft(null)}
        onSubmit={async (data) => {
          const result = await createProduct(data);
          if (result.error !== null) {
            toast.error(result.error);
            return false;
          }
          // Position mit dem neuen Produkt verbinden (Text bleibt, wie er ist)
          const rowKey = productDraft?.rowKey;
          setForm((f) => ({ ...f, rows: f.rows.map((r) => (r.key === rowKey ? { ...r, productId: result.data.id } : r)) }));
          toast.success(`${result.data.name} gespeichert – beim nächsten Mal einfach auswählen`);
          return true;
        }}
      />

      <Modal
        open={confirmDelete}
        onClose={() => saving !== 'delete' && setConfirmDelete(false)}
        size="sm"
        title="Entwurf löschen?"
        footer={
          <>
            <Button variant="secondary" onClick={() => setConfirmDelete(false)} disabled={saving === 'delete'}>
              Abbrechen
            </Button>
            <Button variant="danger" loading={saving === 'delete'} onClick={() => void handleDelete()}>
              Löschen
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-700">Der Entwurf {invoice?.invoice_number} wird endgültig gelöscht.</p>
        {invoice?.reopened_at && (
          <p className="mt-2 text-sm text-slate-700">
            Diese Nummer war schon ausgestellt. Gibt es bereits spätere Rechnungen, entsteht beim Löschen eine Lücke in deinen
            Nummern. Besser: ausbessern und wieder ausstellen.
          </p>
        )}
      </Modal>

      <UnsavedChangesModal
        blocker={blocker}
        text={`Du hast an dieser ${docLabel} etwas geändert, das noch nicht gespeichert ist.`}
        saveLabel="Als Entwurf speichern"
        saving={saving === 'leave'}
        onSave={saveBeforeLeaving}
      />
    </PageWrapper>
    </div>
  );
}
