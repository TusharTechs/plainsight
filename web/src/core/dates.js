const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];

export function parseISO(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
  return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null;
}

export function daysUntil(iso, now = new Date()) {
  const d = parseISO(iso); if (!d) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.round((d - today) / 86400000);
}

export const formatLong = (iso, locale = 'en-US') => {
  const d = parseISO(iso); return d ? d.toLocaleDateString(locale, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }) : '';
};

// Find the OCR lines that state this date, trying the ways letters usually write it.
export function linesForDate(iso, lines) {
  const d = parseISO(iso); if (!d) return [];
  const month = MONTHS[d.getMonth()], day = d.getDate(), y = d.getFullYear();
  const mm = String(d.getMonth() + 1), dd = String(day);
  const norm = (s) => s.toLowerCase().replace(/[,.]/g, ' ').replace(/\s+/g, ' ');
  const patterns = [
    `${month} ${day} ${y}`, `${month.slice(0, 3)} ${day} ${y}`, `${day} ${month} ${y}`,
    `${mm}/${dd}/${y}`, `${mm.padStart(2, '0')}/${dd.padStart(2, '0')}/${y}`, `${mm}/${dd}/${String(y).slice(2)}`,
  ];
  const hits = lines.filter((l) => patterns.some((p) => norm(l.text).includes(p)));
  if (hits.length) return hits;
  return lines.filter((l) => norm(l.text).includes(`${month} ${day}`)); // year missing or misread by OCR
}

// Calendar reminder (.ics) for the day before the deadline. Contains no personal details.
export function reminderIcs(iso, title) {
  const d = parseISO(iso); if (!d) return null;
  const remind = new Date(d); remind.setDate(d.getDate() - 1);
  const f = (x) => `${x.getFullYear()}${String(x.getMonth() + 1).padStart(2, '0')}${String(x.getDate()).padStart(2, '0')}`;
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Plainsight//EN', 'BEGIN:VEVENT',
    `UID:${Date.now()}@plainsight`, `DTSTAMP:${f(new Date())}T000000Z`,
    `DTSTART;VALUE=DATE:${f(remind)}`, `DTEND;VALUE=DATE:${f(d)}`,
    `SUMMARY:${title}`, 'BEGIN:VALARM', 'TRIGGER:-PT0M', 'ACTION:DISPLAY', `DESCRIPTION:${title}`, 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
