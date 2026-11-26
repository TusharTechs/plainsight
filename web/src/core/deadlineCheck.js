// "Double-check my deadline": a deterministic, on-device recount of the deadline using the letter's
// OWN counting rule (e.g. "within three (3) days ... excluding Saturdays, Sundays and judicial holidays").
// No model is involved, so a prompt-injection line can't change it.

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const WORDNUM = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, fourteen: 14, fifteen: 15, twenty: 20, thirty: 30, sixty: 60 };

// Court holidays used for counting. Federal holidays (observed dates) plus California judicial holidays
// (Lincoln's Birthday, Cesar Chavez Day, Native American Day, day after Thanksgiving). Shown to the user.
const FEDERAL = {
  '2026-01-01': "New Year's Day", '2026-01-19': 'Martin Luther King Jr. Day', '2026-02-16': "Presidents' Day", '2026-05-25': 'Memorial Day',
  '2026-06-19': 'Juneteenth', '2026-07-03': 'Independence Day (observed)', '2026-09-07': 'Labor Day', '2026-10-12': 'Columbus Day',
  '2026-11-11': 'Veterans Day', '2026-11-26': 'Thanksgiving', '2026-12-25': 'Christmas',
  '2027-01-01': "New Year's Day", '2027-01-18': 'Martin Luther King Jr. Day', '2027-02-15': "Presidents' Day", '2027-05-31': 'Memorial Day',
  '2027-06-18': 'Juneteenth (observed)', '2027-07-05': 'Independence Day (observed)', '2027-09-06': 'Labor Day', '2027-10-11': 'Columbus Day',
  '2027-11-11': 'Veterans Day', '2027-11-25': 'Thanksgiving', '2027-12-24': 'Christmas (observed)', '2027-12-31': "New Year's Day (observed)",
};
const CALIFORNIA = {
  '2026-02-12': "Lincoln's Birthday", '2026-03-31': 'Cesar Chavez Day', '2026-09-25': 'Native American Day', '2026-11-27': 'Day after Thanksgiving',
  '2027-02-12': "Lincoln's Birthday", '2027-03-31': 'Cesar Chavez Day', '2027-09-24': 'Native American Day', '2027-11-26': 'Day after Thanksgiving',
};
export const holidaysFor = (region) => (region === 'California' ? { ...FEDERAL, ...CALIFORNIA } : FEDERAL);

export const iso = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const parseISO = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || ''); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };

function parseWrittenDate(s) {
  const m = /\b(january|february|march|april|may|june|july|august|september|october|november|december)\s+(\d{1,2}),?\s+(20\d\d)\b/i.exec(s);
  return m ? new Date(+m[3], MONTHS.indexOf(m[1].toLowerCase()), +m[2]) : null;
}

const DATE = '([a-z]+\\.? \\d{1,2},? 20\\d\\d|\\d{1,2}/\\d{1,2}/20\\d\\d)';
const parseAnyDate = (s) => {
  const m = /^(\d{1,2})\/(\d{1,2})\/(20\d\d)$/.exec(s.trim());
  return m ? new Date(+m[3], +m[1] - 1, +m[2]) : parseWrittenDate(s.replace('.', ''));
};
// The rule must count from the notice or from service ("within 3 days after service of this notice",
// "10 court days after ... are served on you"). Other "you have N days" sentences (e.g. "to report
// changes") are not deadline rules and are ignored.
const SERVICE = /\bafter (?:service|being served|you (?:are|were) served)|\bare served\b|\bserved (?:on|upon) you\b|\bof (?:service of )?this notice\b|\bafter (?:the )?(?:date of )?(?:this )?notice\b/i;

/** Reads the counting rule and the start date from the letter's own text. Returns null if there isn't one. */
export function findRule(text) {
  const flat = text.replace(/\s+/g, ' ');
  const re = /\b(?:within|you have|have)\s+(?:([a-z]+)\s*)?\(?(\d{1,3})?\)?\s*(court|business|calendar)?\s*days?\b/gi;
  for (const m of flat.matchAll(re)) {
    const n = m[2] ? +m[2] : WORDNUM[(m[1] || '').toLowerCase()];
    if (!n) continue;
    const end = flat.indexOf('.', m.index + m[0].length);
    const sentence = flat.slice(m.index, end < 0 ? m.index + 260 : Math.min(end + 1, m.index + 300)).toLowerCase();
    if (!SERVICE.test(sentence)) continue;
    const kind = m[3]?.toLowerCase() === 'court' || /judicial holidays|court holidays/.test(sentence) ? 'court'
      : m[3]?.toLowerCase() === 'business' || /excluding saturdays|excluding weekends/.test(sentence) ? 'business' : 'calendar';
    const startLabel = new RegExp(`\\b(date served|served on|date of service)\\s*:?\\s*${DATE}`, 'i').exec(flat)
      || new RegExp(`\\b(date of notice|notice date|dated)\\s*:?\\s*${DATE}`, 'i').exec(flat);
    const start = startLabel ? parseAnyDate(startLabel[2]) : null;
    // No start date printed (a real summons never says when it was served): the app asks the person.
    return { n, kind, start: start ? iso(start) : null, startLabel: startLabel?.[1] || null, afterService: /serv/.test(sentence) };
  }
  return null;
}

/** Counts n days after start, skipping weekends and/or holidays per the rule. Returns the day-by-day trail. */
export function countDeadline(rule, region) {
  const holidays = holidaysFor(region);
  const days = [];
  const d = parseISO(rule.start);
  let counted = 0;
  const closed = (x) => { const dow = x.getDay(); return dow === 0 || dow === 6 || !!holidays[iso(x)]; };
  while (counted < rule.n && days.length < 120) {
    d.setDate(d.getDate() + 1);
    const key = iso(d), holiday = holidays[key];
    const skip = rule.kind !== 'calendar' && closed(d);
    if (!skip) counted++;
    days.push({ date: key, skipped: skip ? (holiday ? 'holiday' : 'weekend') : null, holidayName: holiday || null, count: skip ? null : counted });
  }
  // Calendar-day periods that end on a weekend or court holiday move to the next court day
  // (e.g. Cal. Code Civ. Proc. 12a; similar rules apply in most courts).
  while (rule.kind === 'calendar' && days.length && closed(d) && days.length < 130) {
    const last = days.at(-1); last.skipped = holidays[last.date] ? 'holiday' : 'weekend'; last.rolled = true;
    d.setDate(d.getDate() + 1);
    days.push({ date: iso(d), skipped: closed(d) ? (holidays[iso(d)] ? 'holiday' : 'weekend') : null, holidayName: holidays[iso(d)] || null, count: closed(d) ? null : counted });
  }
  return { deadline: days.at(-1)?.date ?? null, days };
}

/** Compares the letter's stated deadline with its own rule. */
export function doubleCheck(rawText, statedDeadline, region) {
  const rule = findRule(rawText);
  if (!rule?.start || !statedDeadline) return null;
  const { deadline, days } = countDeadline(rule, region);
  if (!deadline) return null;
  const status = deadline === statedDeadline ? 'match' : deadline > statedDeadline ? 'letter-earlier' : 'letter-later';
  return { rule, computed: deadline, stated: statedDeadline, status, days };
}

/** For papers with a counting rule but no start date: count from the day the person says they got them. */
export function deadlineFromService(rawText, servedIso, region) {
  const rule = findRule(rawText);
  if (!rule || !servedIso) return null;
  const r = { ...rule, start: servedIso, startLabel: 'served' };
  const { deadline, days } = countDeadline(r, region);
  return deadline ? { rule: r, computed: deadline, stated: deadline, status: 'match', days, fromService: true } : null;
}
