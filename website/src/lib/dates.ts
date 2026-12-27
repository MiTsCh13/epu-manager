// Datum aus dem Frontmatter ist Mitternacht UTC – daher UTC, damit überall derselbe Tag herauskommt
const fmt = new Intl.DateTimeFormat('de-AT', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** 6. Dezember 2026 */
export const formatDate = (d: Date): string => fmt.format(d);
/** 2026-12-06 (für <time> und JSON-LD) */
export const isoDate = (d: Date): string => d.toISOString().slice(0, 10);
