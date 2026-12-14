import { planFor } from './plan.js?v=testament-order';

export const TOTAL_DAYS = 180;
const millisecondsPerDay = 86_400_000;

export function localToday(now = new Date()) {
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map(value => String(value).padStart(2, '0')).join('-');
}

function dateNumber(date) {
  return Date.parse(date + 'T00:00:00Z') / millisecondsPerDay;
}

export function addDays(date, days) {
  return new Date((dateNumber(date) + days) * millisecondsPerDay).toISOString().slice(0, 10);
}

export function formatDate(date, options = { month: 'short', day: 'numeric', year: 'numeric' }) {
  return new Intl.DateTimeFormat(undefined, { ...options, timeZone: 'UTC' })
    .format(new Date(date + 'T00:00:00Z'));
}

export function validDate(date) {
  return typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date)
    && date >= '1900-01-01' && date <= '9900-12-31'
    && Number.isFinite(dateNumber(date)) && addDays(date, 0) === date;
}

export function normalizeProgress(data) {
  const schedule = data?.schedule;
  const dates = Array.isArray(schedule?.dates) ? schedule.dates : [];
  const validSchedule = validDate(schedule?.start) && dates.length === TOTAL_DAYS
    && dates.every((date, index) => validDate(date) && (!index || date >= dates[index - 1]));
  const checks = Object.entries(data?.checks ?? {}).filter(([day, checked]) =>
    /^[1-9]\d{0,2}$/.test(day) && Number(day) <= TOTAL_DAYS && typeof checked === 'boolean');
  const order = schedule?.order === 'new-first' ? 'new-first' : 'old-first';
  return { schedule: validSchedule ? { start: schedule.start, dates, order } : null, checks: Object.fromEntries(checks) };
}

export function makeSchedule(start, order = 'old-first') {
  return { start, order, dates: Array.from({ length: TOTAL_DAYS }, (_, index) => addDays(start, index)) };
}

export function currentDayPatch(day, today, checks, order = 'old-first') {
  const start = addDays(today, 1 - day);
  const earlierReadings = planFor(order).slice(0, day - 1).filter(reading => !checks[reading.id]);
  const patch = { schedule: makeSchedule(start, order) };
  if (earlierReadings.length) {
    patch.checks = Object.fromEntries(earlierReadings.map(reading => [reading.id, true]));
  }
  return patch;
}

export function progressFor({ schedule, checks }, today) {
  const completed = Object.values(checks).filter(Boolean).length;
  const overdue = [];
  const plan = planFor(schedule?.order);
  let scheduledDay = 1;
  if (schedule) {
    schedule.dates.forEach((date, index) => {
      if (date <= today) scheduledDay = index + 1;
      if (date < today && !checks[plan[index].id]) overdue.push(index + 1);
    });
  }
  const firstDueToday = schedule?.dates.findIndex((date, index) => date === today && !checks[plan[index].id]);
  if (firstDueToday >= 0) scheduledDay = firstDueToday + 1;
  return { completed, overdue, scheduledDay };
}

export function reschedule({ schedule, checks }, today) {
  const { overdue } = progressFor({ schedule, checks }, today);
  if (!overdue.length) return schedule;
  const dates = [...schedule.dates];
  const plan = planFor(schedule.order);
  let nextDate = today;
  // Keep the original slot order. Ahead-of-schedule completions do not consume a future day.
  for (let i = overdue[0] - 1; i < dates.length; i++) {
    dates[i] = nextDate;
    if (!checks[plan[i].id]) nextDate = addDays(nextDate, 1);
  }
  return { ...schedule, dates };
}

