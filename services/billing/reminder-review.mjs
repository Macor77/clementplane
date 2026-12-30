// Match billing.action's 24-hour review window. The server remains authoritative.
export const RECENT_REMINDER_MS = 24 * 60 * 60 * 1000;

function stamp(value) {
  const millis = Date.parse(value);
  // PostgreSQL retains microseconds. Preserve their order even when JS dates
  // collapse two concurrent entries into the same millisecond.
  const fraction = String(value).match(/[.]([0-9]+)/)?.[1] ?? '';
  return millis * 1000 + Number(fraction.padEnd(6, '0').slice(3, 6));
}

export function reminderReview(history, now = Date.now()) {
  const reminders = history.filter(row => row.kind === 'reminder');
  // The SQL journal is ordered by timestamp and UUID, not by the array order.
  const latest = reminders.reduce((last, row) => {
    if (!last) return row;
    const date = stamp(row.at), previous = stamp(last.at);
    if (!Number.isFinite(date)) return row;
    if (!Number.isFinite(previous)) return last;
    return date > previous || (date === previous && row.id > last.id) ? row : last;
  }, null);
  if (!latest) return { latest: null, recent: false };
  const age = now * 1000 - stamp(latest.at);
  // Missing/invalid dates and clocks in the future require the same recheck.
  return { latest, recent: !Number.isFinite(age) || age < RECENT_REMINDER_MS * 1000 };
}
