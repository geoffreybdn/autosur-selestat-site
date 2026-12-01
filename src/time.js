// Toutes les dates métier sont en heure de Paris, stockées en 'YYYY-MM-DD' et 'HH:MM'.
const TZ = 'Europe/Paris';

const partsFmt = new Intl.DateTimeFormat('en-CA', {
  timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

function parisParts(ms) {
  const o = {};
  for (const p of partsFmt.formatToParts(new Date(ms))) o[p.type] = p.value;
  return o;
}

export function parisNow() {
  const p = parisParts(Date.now());
  return { date: `${p.year}-${p.month}-${p.day}`, minutes: +p.hour * 60 + +p.minute };
}

export const toMin = (t) => {
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + m;
};
export const fromMin = (m) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

export const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(s + 'T00:00:00Z'))
  && new Date(s + 'T00:00:00Z').toISOString().startsWith(s);
export const isTime = (s) => typeof s === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(s);

const utc = (d) => { const [y, m, day] = d.split('-').map(Number); return Date.UTC(y, m - 1, day); };
export const addDays = (d, n) => new Date(utc(d) + n * 86400000).toISOString().slice(0, 10);
export const diffDays = (a, b) => Math.round((utc(b) - utc(a)) / 86400000);
/** 1 = lundi … 7 = dimanche */
export const isoWeekday = (d) => ((new Date(utc(d)).getUTCDay() + 6) % 7) + 1;
export const mondayOf = (d) => addDays(d, 1 - isoWeekday(d));

export const DAY_NAMES = ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'];

const longFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
const shortFmt = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
export const fmtDateLong = (d) => longFmt.format(new Date(utc(d)));
export const fmtDateShort = (d) => shortFmt.format(new Date(utc(d)));
export const fmtDateNum = (d) => d.split('-').reverse().join('/');

/** '08:00' -> '8h', '13:30' -> '13h30' */
export const fmtHour = (t) => {
  const [h, m] = t.split(':');
  return `${Number(h)}h${m === '00' ? '' : m}`;
};

/** Convertit une heure locale de Paris en timestamp UTC (gère l'heure d'été). */
export function parisToUtcMs(date, minutes) {
  const offsetAt = (ms) => {
    const p = parisParts(ms);
    return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute) - ms) / 60000;
  };
  const [y, m, d] = date.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, 0, minutes);
  let res = guess - offsetAt(guess) * 60000;
  const off2 = offsetAt(res);
  res = guess - off2 * 60000;
  return res;
}

export const euros = (cents) =>
  (cents / 100).toLocaleString('fr-FR', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 }) + ' €';
