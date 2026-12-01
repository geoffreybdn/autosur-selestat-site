import { getCenterRow, getService, scheduleFor, closuresOn, bookingsOn } from './db.js';
import { toMin, fromMin, isoWeekday, addDays, parisNow, DAY_NAMES, fmtHour } from './time.js';

/**
 * Calcule les créneaux d'une journée pour un centre et une prestation.
 * - enforceWindow : applique le délai de prévenance et l'horizon de réservation (public)
 * - excludeId : ignore un RDV existant (déplacement d'un RDV dans l'admin)
 */
export function computeDay({ centerId, serviceId, date, now = parisNow(), enforceWindow = true, excludeId = 0 }) {
  const center = getCenterRow(centerId);
  const service = getService(serviceId);
  if (!center || !service) return { open: false, slots: [] };

  const periods = scheduleFor(centerId).filter((p) => p.weekday === isoWeekday(date));
  if (!periods.length) return { open: false, slots: [] };

  const closures = closuresOn(centerId, date);
  const full = closures.find((c) => !c.start_time);
  if (full) return { open: false, closed: true, reason: full.reason, slots: [] };

  let earliest = -1;
  if (enforceWindow) {
    if (date < now.date || date > addDays(now.date, center.max_days_ahead)) return { open: true, slots: [] };
    if (date === now.date) earliest = now.minutes + center.min_notice_hours * 60;
  }

  const blocked = closures.map((c) => [toMin(c.start_time), toMin(c.end_time)]);
  const taken = bookingsOn(centerId, date, excludeId).map((b) => [toMin(b.start_time), toMin(b.end_time)]);
  const dur = service.duration_min;
  const slots = [];

  for (const p of periods) {
    const ps = toMin(p.start_time);
    const pe = toMin(p.end_time);
    for (let t = ps; t + dur <= pe; t += center.slot_step) {
      if (t < earliest) continue;
      const end = t + dur;
      if (blocked.some(([a, b]) => t < b && end > a)) continue;
      slots.push({ time: fromMin(t), free: fits(taken, t, end, center.lanes) });
    }
  }
  return { open: true, slots };
}

/** Vrai si un RDV [start, end) tient sans dépasser le nombre de lignes de contrôle. */
export function fits(taken, start, end, lanes) {
  const points = [start, ...taken.map(([a]) => a).filter((a) => a > start && a < end)];
  return points.every((x) => taken.filter(([a, b]) => a <= x && x < b).length < lanes);
}

export function freeTimes(args) {
  return computeDay(args).slots.filter((s) => s.free).map((s) => s.time);
}

/** Premier créneau libre dans les N prochains jours. */
export function nextFree(centerId, serviceId, days = 21) {
  const now = parisNow();
  for (let i = 0; i <= days; i++) {
    const date = addDays(now.date, i);
    const t = freeTimes({ centerId, serviceId, date, now });
    if (t.length) return { date, time: t[0] };
  }
  return null;
}

/** Horaires hebdomadaires regroupés pour affichage : [{ day, label, periods: ['8h – 12h', …] }] */
export function weekHours(centerId) {
  const rows = scheduleFor(centerId);
  return DAY_NAMES.map((day, i) => {
    const periods = rows.filter((r) => r.weekday === i + 1);
    return {
      day,
      weekday: i + 1,
      raw: periods,
      periods: periods.map((p) => `${fmtHour(p.start_time)} – ${fmtHour(p.end_time)}`),
    };
  });
}

/** Lignes condensées : « Lundi – vendredi : 8h – 12h, 13h30 – 18h » */
export function hoursSummary(centerId) {
  const days = weekHours(centerId);
  const groups = [];
  for (const d of days) {
    const key = d.periods.join(', ') || 'Fermé';
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.to = d.day;
    else groups.push({ key, from: d.day, to: d.day });
  }
  return groups.map((g) => ({
    days: g.from === g.to ? g.from : `${g.from} – ${g.to.toLowerCase()}`,
    hours: g.key,
  }));
}

const SCHEMA_DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
export function openingHoursSpec(centerId) {
  const map = new Map();
  for (const r of scheduleFor(centerId)) {
    const k = `${r.start_time}-${r.end_time}`;
    if (!map.has(k)) map.set(k, { '@type': 'OpeningHoursSpecification', dayOfWeek: [], opens: r.start_time, closes: r.end_time });
    map.get(k).dayOfWeek.push(SCHEMA_DAYS[r.weekday - 1]);
  }
  return [...map.values()];
}

/** Statut d'ouverture « en ce moment » pour le bandeau. */
export function openNow(centerId) {
  const now = parisNow();
  if (closuresOn(centerId, now.date).some((c) => !c.start_time)) return { open: false, label: 'Fermé aujourd’hui' };
  const today = scheduleFor(centerId).filter((p) => p.weekday === isoWeekday(now.date));
  for (const p of today) {
    if (now.minutes >= toMin(p.start_time) && now.minutes < toMin(p.end_time)) {
      return { open: true, label: `Ouvert jusqu’à ${fmtHour(p.end_time)}` };
    }
  }
  const next = today.find((p) => toMin(p.start_time) > now.minutes);
  if (next) return { open: false, label: `Ouvre à ${fmtHour(next.start_time)}` };
  return { open: false, label: 'Fermé actuellement' };
}
