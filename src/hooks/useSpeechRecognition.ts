import { useCallback, useEffect, useRef, useState } from 'react';

// Web Speech API – in TypeScript noch nicht enthalten; nur das, was Klaro braucht
interface RecognitionResultEvent {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  start(): void;
  stop(): void;
  abort(): void;
  onresult: ((e: RecognitionResultEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  onaudiostart: (() => void) | null;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const ERRORS: Record<string, string> = {
  'not-allowed': 'Klaro darf das Mikrofon nicht verwenden. Erlaube den Zugriff in den Browser-Einstellungen oder tipp den Befehl.',
  'service-not-allowed': 'Die Spracherkennung ist in diesem Browser nicht erlaubt. Tipp den Befehl bitte.',
  'no-speech': 'Ich habe nichts gehört. Versuch es noch einmal.',
  'audio-capture': 'Kein Mikrofon gefunden.',
  network: 'Die Spracherkennung braucht eine Internetverbindung.',
};

export const NOTHING_HEARD =
  'Ich habe nichts verstanden. Tipp noch einmal aufs Mikrofon – oder verwende das Mikrofon auf deiner Tastatur.';

/** Kommt nach dem Einschalten des Mikrofons so lange kein Text, hängt die Erkennung (passiert in Safari am iPhone). */
export const SILENCE_MS = 7000;
/** Längstens so lange zuhören – ein Befehl ist ein Satz. */
export const MAX_LISTEN_MS = 30000;
/** So lange auf das Ende der vorigen Erkennung warten, bevor eine neue startet. */
export const END_WAIT_MS = 1000;

interface Session {
  onResult: (e: RecognitionResultEvent) => void;
  onError: (error: string) => void;
  onAudioStart: () => void;
  onEnd: () => void;
}

/**
 * Eine Erkennung für die ganze Seite. Safari am iPhone kommt durcheinander, wenn eine neue Erkennung startet, bevor die
 * vorige ganz zu Ende ist – dann zeigt es „nimmt auf“, liefert aber keinen Text mehr. Darum: immer erst das Ende
 * abwarten (onend), dann neu starten. Meldet sich eine Erkennung nach abort()/stop() nicht innerhalb von END_WAIT_MS,
 * wird sie verworfen (beim nächsten Mal eine frische) – so bleibt nie etwas auf „hört zu“ hängen.
 */
const engine = {
  instance: null as Recognition | null,
  running: false,
  session: null as Session | null,
  pending: null as (() => void) | null,
  pendingSession: null as Session | null,
  /** Rückfallebene, falls onend nach abort()/stop() ausbleibt */
  endTimer: undefined as ReturnType<typeof setTimeout> | undefined,
  /** Nach einer hängenden Erkennung beim nächsten Mal eine frische nehmen */
  stale: false,
  /** abort() ist schon unterwegs – nicht noch einmal (ein zweites könnte sonst die nächste Erkennung treffen) */
  aborting: false,
};

/** Ende der laufenden Erkennung – per onend oder, wenn das ausbleibt, über die Rückfallebene. */
function finishRunning() {
  clearTimeout(engine.endTimer);
  engine.endTimer = undefined;
  engine.running = false;
  engine.aborting = false;
  const s = engine.session;
  engine.session = null;
  s?.onEnd();
  const next = engine.pending;
  engine.pending = null;
  engine.pendingSession = null;
  next?.();
}

function armEndTimer(ms: number) {
  if (engine.endTimer !== undefined) return;
  engine.endTimer = setTimeout(() => {
    engine.endTimer = undefined;
    if (!engine.running) return;
    engine.stale = true; // meldet sich nicht – verwerfen
    finishRunning();
  }, ms);
}

/** Laufende Erkennung ohne Ergebnis beenden; die zugehörige Sitzung gilt sofort als beendet. */
function abortRunning() {
  if (!engine.running) return;
  const s = engine.session;
  engine.session = null; // späte Ergebnisse nach dem Abbrechen nicht mehr ausliefern
  s?.onEnd();
  if (!engine.aborting) {
    engine.aborting = true;
    try {
      engine.instance?.abort();
    } catch {
      engine.stale = true;
    }
  }
  armEndTimer(END_WAIT_MS);
}

/** Laufende Erkennung beenden, das bis dahin Gesagte aber noch auswerten (Knopf „Fertig“). */
function stopRunning() {
  if (!engine.running || engine.aborting) return;
  try {
    engine.instance?.stop();
  } catch {
    engine.stale = true;
  }
  // Das letzte Ergebnis darf etwas dauern – danach auf jeden Fall beenden
  armEndTimer(END_WAIT_MS * 2);
}

function instance(Ctor: RecognitionCtor): Recognition {
  if (engine.instance && !engine.stale) return engine.instance;
  const old = engine.instance;
  if (old) old.onresult = old.onerror = old.onaudiostart = old.onend = null; // wurde schon abgebrochen
  const r = new Ctor();
  r.lang = 'de-AT';
  r.interimResults = true;
  r.continuous = false;
  r.onresult = (e) => engine.instance === r && engine.session?.onResult(e);
  r.onerror = (e) => engine.instance === r && engine.session?.onError(e.error);
  r.onaudiostart = () => engine.instance === r && engine.session?.onAudioStart();
  r.onend = () => engine.instance === r && engine.running && finishRunning();
  engine.instance = r;
  engine.stale = false;
  engine.running = false;
  return r;
}

/** Startet eine Erkennung – läuft noch eine, wird sie beendet und erst danach gestartet. */
function begin(Ctor: RecognitionCtor, session: Session): boolean {
  const go = () => {
    const r = instance(Ctor);
    engine.session = session;
    engine.running = true;
    engine.aborting = false;
    try {
      r.start();
      return true;
    } catch {
      // „already started“ o. Ä.: beim nächsten Mal frisch anlegen
      engine.running = false;
      engine.session = null;
      engine.stale = true;
      return false;
    }
  };
  if (!engine.running) return go();
  // Wartet schon eine andere Sitzung auf den Start, ist sie hiermit erledigt
  const waiting = engine.pendingSession;
  engine.pendingSession = session;
  engine.pending = () => {
    if (!go()) {
      session.onError('start-failed');
      session.onEnd();
    }
  };
  if (waiting && waiting !== session) waiting.onEnd();
  abortRunning();
  return true;
}

/** Nur für Tests: Zustand zurücksetzen. */
export function resetSpeechEngine() {
  clearTimeout(engine.endTimer);
  Object.assign(engine, { instance: null, running: false, session: null, pending: null, pendingSession: null, endTimer: undefined, stale: false, aborting: false });
}

/** Erkennung dieser Sitzung beenden – ohne Ergebnis. Wartet sie noch auf ihren Start, startet sie gar nicht. */
function abortSession(s: Session) {
  if (engine.pendingSession === s) {
    // Die vorige läuft noch aus (samt Rückfallebene); starten soll danach nichts mehr
    engine.pending = null;
    engine.pendingSession = null;
    return s.onEnd();
  }
  if (engine.session !== s) return s.onEnd();
  abortRunning();
}

/**
 * Spracheingabe über den Browser (Chrome: Google, Safari: Apple). Liefert den erkannten Text laufend über
 * onText; `supported` ist false in Browsern ohne Spracherkennung (z. B. Firefox) – dann bleibt das Tippen.
 * `listening` gilt ab start(), `hearing` erst, wenn das Mikrofon wirklich aufnimmt (vorher fragt der Browser
 * ggf. noch nach der Erlaubnis).
 */
export function useSpeechRecognition(onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const [hearing, setHearing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;
  const mine = useRef<Session | null>(null);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const supported = recognitionCtor() !== null;

  const clearTimers = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };

  const stop = useCallback(() => {
    const s = mine.current;
    if (!s) return;
    if (engine.session === s) stopRunning();
    else abortSession(s); // wartet noch auf den Start – dann gar nicht erst zuhören
  }, []);

  // Abbrechen ohne Ergebnis (z. B. weil die Person doch tippt)
  const cancel = useCallback(() => {
    if (mine.current) abortSession(mine.current);
  }, []);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    clearTimers();
    let finalText = '';
    let gotText = false;
    let ended = false;
    const session: Session = {
      onResult: (e) => {
        let interim = '';
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const res = e.results[i]!;
          if (res.isFinal) finalText += res[0].transcript;
          else interim += res[0].transcript;
        }
        const text = (finalText + interim).trim();
        if (text) gotText = true;
        onTextRef.current(text);
      },
      onError: (code) => {
        if (code === 'aborted') return;
        if (code === 'no-speech') engine.stale = true;
        setError(ERRORS[code] ?? 'Die Spracherkennung hat nicht geklappt. Tipp den Befehl bitte.');
      },
      onAudioStart: () => {
        if (ended || engine.session !== session) return;
        setHearing(true);
        // Mikrofon läuft, aber es kommt nichts an → hängt; abbrechen und beim nächsten Mal frisch anlegen
        timers.current.push(
          setTimeout(() => {
            if (gotText || ended || engine.session !== session) return;
            engine.stale = true;
            setError(NOTHING_HEARD);
            abortRunning();
          }, SILENCE_MS),
        );
      },
      onEnd: () => {
        if (ended) return;
        ended = true;
        clearTimers();
        if (mine.current === session) mine.current = null;
        setListening(false);
        setHearing(false);
      },
    };
    mine.current = session;
    // Erst starten (beendet ggf. die vorige Erkennung samt deren Zustand), dann den neuen Zustand setzen
    const ok = begin(Ctor, session);
    if (!ok) {
      session.onEnd();
      setError('Die Spracherkennung hat nicht geklappt. Tipp noch einmal aufs Mikrofon.');
      return;
    }
    setError(null);
    setHearing(false);
    setListening(true);
    timers.current.push(setTimeout(() => engine.session === session && stopRunning(), MAX_LISTEN_MS));
  }, []);

  // Beim Schließen des Assistenten nicht weiter zuhören
  useEffect(
    () => () => {
      clearTimers();
      if (mine.current) abortSession(mine.current);
    },
    [],
  );

  return { supported, listening, hearing, error, start, stop, cancel };
}
