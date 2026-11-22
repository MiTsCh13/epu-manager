import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { MailCheck } from 'lucide-react';
import { requestPasswordReset } from '@/lib/authLinks';
import { isValidEmail } from '@/lib/validation';
import { AuthLayout } from '@/components/auth/AuthLayout';
import { Alert } from '@/components/ui/Alert';
import { Button } from '@/components/ui/Button';
import { Field } from '@/components/ui/Field';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!isValidEmail(email)) return setError('Bitte gib eine gültige E-Mail-Adresse ein.');
    setLoading(true);
    setError(null);
    const resetError = await requestPasswordReset(email);
    setLoading(false);
    if (resetError) return setError(resetError);
    setSent(true);
  }

  if (sent) {
    return (
      <AuthLayout title="Schau in dein Postfach">
        <div className="space-y-4 text-center">
          <MailCheck className="mx-auto h-12 w-12 text-primary" aria-hidden="true" />
          {/* Bewusst neutral: wir verraten nicht, ob es zu dieser Adresse ein Konto gibt */}
          <p className="text-slate-700">
            Wenn es zu <strong>{email.trim()}</strong> ein Klaro-Konto gibt, haben wir dir einen Link geschickt, mit dem
            du ein neues Passwort festlegen kannst. Der Link gilt eine Stunde.
          </p>
          <div className="rounded-lg bg-slate-50 p-4 text-left text-sm text-slate-600 ring-1 ring-slate-200">
            <p className="font-medium text-slate-800">Keine E-Mail bekommen?</p>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>Warte ein paar Minuten und schau auch im Spam- oder Werbung-Ordner nach.</li>
              <li>Prüf, ob die Adresse oben richtig geschrieben ist.</li>
              <li>Vielleicht hast du dich mit einer anderen E-Mail-Adresse registriert – probier sie aus.</li>
            </ul>
          </div>
          <div className="flex flex-col items-center gap-2">
            <button
              type="button"
              onClick={() => setSent(false)}
              className="text-sm font-semibold text-primary hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            >
              Andere Adresse eingeben
            </button>
            <Link to="/login" className="text-sm font-semibold text-primary hover:underline">
              Zur Anmeldung
            </Link>
          </div>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Passwort vergessen?" subtitle="Kein Problem – wir schicken dir einen Link für ein neues Passwort.">
      <form onSubmit={handleSubmit} className="space-y-4" noValidate>
        {error && <Alert type="critical">{error}</Alert>}
        <Field
          label="E-Mail"
          type="email"
          autoComplete="email"
          inputMode="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <Button type="submit" fullWidth loading={loading}>
          Link schicken
        </Button>
      </form>
      <p className="mt-6 text-center text-sm text-slate-600">
        Doch wieder eingefallen?{' '}
        <Link to="/login" className="font-semibold text-primary hover:underline">
          Anmelden
        </Link>
      </p>
    </AuthLayout>
  );
}
