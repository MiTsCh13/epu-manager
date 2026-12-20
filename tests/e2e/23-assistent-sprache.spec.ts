// Flow 23: Assistent – Sprache mehrmals hintereinander (Safari am iPhone nachgestellt) und Abbrechen/Schließen,
// während Klaro nachdenkt.
import type { Page } from '@playwright/test';
import { completeProfile, createUser, expect, login, test } from './support';

/**
 * Nachgestellte Spracherkennung mit dem Verhalten von Safari am iPhone: Startet eine neue Erkennung, bevor die vorige
 * ganz zu Ende ist (onend), nimmt sie scheinbar auf, liefert aber nie Text. Nach abort() kommt onend erst verzögert.
 * Gesprochen wird der Reihe nach, was in window.__phrases steht; window.__stuckNext lässt die nächste hängen.
 */
function fakeSpeech() {
  type W = Window & { __phrases: string[]; __stuckNext: boolean; __deadNext: boolean; __micBusy: boolean; webkitSpeechRecognition: unknown; SpeechRecognition: unknown };
  const w = window as unknown as W;
  w.__phrases = [];
  w.__stuckNext = false;
  w.__deadNext = false;
  w.__micBusy = false;
  class FakeRecognition {
    lang = '';
    interimResults = false;
    continuous = false;
    onresult: ((e: unknown) => void) | null = null;
    onerror: ((e: { error: string }) => void) | null = null;
    onend: (() => void) | null = null;
    onaudiostart: (() => void) | null = null;
    private active = false;
    private timers: ReturnType<typeof setTimeout>[] = [];
    start() {
      if (this.active) throw new Error('already started');
      this.active = true;
      if (w.__deadNext) {
        // reagiert auf gar nichts mehr – auch nicht auf abort()/stop()
        w.__deadNext = false;
        this.dead = true;
        this.timers.push(setTimeout(() => this.onaudiostart?.(), 100));
        return;
      }
      const stuck = w.__micBusy || w.__stuckNext;
      w.__stuckNext = false;
      w.__micBusy = true;
      this.timers.push(setTimeout(() => this.onaudiostart?.(), 100));
      if (stuck) return; // „nimmt auf“, aber es kommt nie etwas
      this.timers.push(
        setTimeout(() => {
          const phrase = w.__phrases.shift();
          if (!phrase) return;
          this.onresult?.({ resultIndex: 0, results: [Object.assign([{ transcript: phrase }], { isFinal: true })] });
          this.timers.push(setTimeout(() => this.finish(), 100));
        }, 900),
      );
    }
    private finish(error?: string) {
      if (!this.active) return;
      this.timers.forEach(clearTimeout);
      this.timers = [];
      this.active = false;
      w.__micBusy = false;
      if (error) this.onerror?.({ error });
      this.onend?.();
    }
    stop() {
      if (this.dead) return;
      setTimeout(() => this.finish(), 50);
    }
    private aborting = false;
    private dead = false;
    abort() {
      if (this.dead) return;
      // Safari meldet das Ende erst verzögert; ein zweites abort() ändert nichts
      if (!this.active || this.aborting) return;
      this.aborting = true;
      setTimeout(() => {
        this.aborting = false;
        this.finish('aborted');
      }, 300);
    }
  }
  // Chrome hat inzwischen auch die Variante ohne Präfix – beide ersetzen
  w.webkitSpeechRecognition = FakeRecognition;
  w.SpeechRecognition = FakeRecognition;
}

async function setup(page: Page, cleanupName: string, cleanup: Parameters<typeof createUser>[1]) {
  const { email, client } = await createUser(cleanupName, cleanup);
  await completeProfile(client);
  await page.addInitScript(fakeSpeech);
  const requests: string[] = [];
  await page.route('**/functions/v1/assistant', async (route) => {
    const text = (route.request().postDataJSON() as { text: string }).text;
    requests.push(text);
    await route.fulfill({ json: { result: { action: 'unknown', trip: null, invoice: null, message: `Verstanden: ${text}` } } });
  });
  await login(page, email);
  await page.goto('/');
  return requests;
}

const speak = (page: Page, ...phrases: string[]) =>
  page.evaluate((p) => (window as unknown as { __phrases: string[] }).__phrases.push(...p), phrases);

test('Sprache mehrmals hintereinander – auch nach Schließen und sofortigem Wieder-Öffnen', async ({ page, cleanup }) => {
  const requests = await setup(page, 'assistent-sprache', cleanup);
  const fab = page.getByRole('button', { name: /Assistent/ });
  const dialog = page.getByRole('dialog', { name: 'Was soll Klaro tun?' });

  // 1. Öffnen → hört gleich zu → nach dem Sprechen wird automatisch gesendet
  await speak(page, 'Fahrt von Linz nach Wien');
  await fab.click();
  await expect(dialog.getByText('Verstanden: Fahrt von Linz nach Wien')).toBeVisible();

  // 2. Noch einmal über das Mikrofon
  await speak(page, 'Fahrt nach Graz');
  await dialog.getByRole('button', { name: 'Befehl sprechen' }).click();
  await expect(dialog.getByText('Verstanden: Fahrt nach Graz')).toBeVisible();

  // 3. Schließen, während Klaro noch zuhört, und sofort wieder öffnen – die alte Erkennung ist noch nicht zu Ende
  await page.evaluate(() => ((window as unknown as { __phrases: string[] }).__phrases = []));
  await dialog.getByRole('button', { name: 'Befehl sprechen' }).click();
  await expect(dialog.getByText('Ich höre zu')).toBeVisible();
  await dialog.getByRole('button', { name: 'Schließen' }).click();
  await speak(page, 'Rechnung für Café Sonne');
  await fab.click();
  await expect(dialog.getByText('Verstanden: Rechnung für Café Sonne')).toBeVisible();
  expect(requests).toEqual(['Fahrt von Linz nach Wien', 'Fahrt nach Graz', 'Rechnung für Café Sonne']);
});

test('Hängt die Erkennung, kommt ein Hinweis – und der nächste Versuch klappt', async ({ page, cleanup }) => {
  const requests = await setup(page, 'assistent-sprache-haengt', cleanup);
  await page.evaluate(() => ((window as unknown as { __stuckNext: boolean }).__stuckNext = true));
  await page.getByRole('button', { name: /Assistent/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Was soll Klaro tun?' });
  await expect(dialog.getByText('Ich habe nichts verstanden.')).toBeVisible({ timeout: 12_000 });
  await expect(dialog.getByText('Ich höre zu')).toBeHidden();

  await speak(page, 'Fahrt nach Salzburg');
  await dialog.getByRole('button', { name: 'Befehl sprechen' }).click();
  await expect(dialog.getByText('Verstanden: Fahrt nach Salzburg')).toBeVisible();
  expect(requests).toEqual(['Fahrt nach Salzburg']);
});

test('Während Klaro nachdenkt: abbrechen und korrigieren oder schließen', async ({ page, cleanup }) => {
  const { email, client } = await createUser('assistent-abbrechen', cleanup);
  await completeProfile(client);
  await page.addInitScript(fakeSpeech); // nicht die echte Erkennung des Browsers starten
  const requests: string[] = [];
  await page.route('**/functions/v1/assistant', async (route) => {
    const text = (route.request().postDataJSON() as { text: string }).text;
    requests.push(text);
    const answer = () => route.fulfill({ json: { result: { action: 'unknown', trip: null, invoice: null, message: `Verstanden: ${text}` } } });
    // Die erste Antwort kommt erst nach 3 Sekunden – da ist sie schon abgebrochen
    if (requests.length === 1) setTimeout(() => void answer().catch(() => {}), 3000);
    else await answer();
  });
  await login(page, email);
  await page.goto('/');
  await page.getByRole('button', { name: /Assistent/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Was soll Klaro tun?' });

  // Vertippt → abbrechen, Text korrigieren, neu senden; die alte Antwort kommt später und wird ignoriert
  await dialog.getByLabel('Dein Befehl').fill('Fahrt nach Gratz');
  await dialog.getByRole('button', { name: 'Senden' }).click();
  await expect(dialog.getByText('Klaro denkt nach')).toBeVisible();
  await dialog.getByRole('button', { name: 'Abbrechen' }).click();
  await expect(dialog.getByText('Klaro denkt nach')).toBeHidden();
  await dialog.getByLabel('Dein Befehl').fill('Fahrt nach Graz');
  await dialog.getByRole('button', { name: 'Senden' }).click();
  await expect(dialog.getByText('Verstanden: Fahrt nach Graz')).toBeVisible();
  await page.waitForTimeout(3500); // die alte Antwort ist inzwischen angekommen
  await expect(dialog.getByText('Verstanden: Fahrt nach Gratz')).toBeHidden();

  // Schließen geht auch, während Klaro nachdenkt
  await page.route('**/functions/v1/assistant', () => new Promise(() => {})); // antwortet nie
  await dialog.getByLabel('Dein Befehl').fill('Fahrt nach Linz');
  await dialog.getByRole('button', { name: 'Senden' }).click();
  await expect(dialog.getByText('Klaro denkt nach')).toBeVisible();
  await dialog.getByRole('button', { name: 'Schließen' }).click();
  await expect(dialog).toBeHidden();
});

test('Meldet sich die Erkennung gar nicht mehr, bleibt Klaro nicht auf „hört zu“ hängen', async ({ page, cleanup }) => {
  const requests = await setup(page, 'assistent-sprache-taub', cleanup);
  await page.evaluate(() => ((window as unknown as { __deadNext: boolean }).__deadNext = true));
  await page.getByRole('button', { name: /Assistent/ }).click();
  const dialog = page.getByRole('dialog', { name: 'Was soll Klaro tun?' });
  await expect(dialog.getByText('Ich habe nichts verstanden.')).toBeVisible({ timeout: 12_000 });
  await expect(dialog.getByText('Ich höre zu')).toBeHidden();
  await expect(dialog.getByRole('button', { name: 'Befehl sprechen' })).toBeVisible();

  // Nächster Versuch mit einer frischen Erkennung
  await speak(page, 'Fahrt nach Wels');
  await dialog.getByRole('button', { name: 'Befehl sprechen' }).click();
  await expect(dialog.getByText('Verstanden: Fahrt nach Wels')).toBeVisible();
  expect(requests).toEqual(['Fahrt nach Wels']);
});
