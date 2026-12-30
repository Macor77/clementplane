import assert from 'node:assert/strict';
import test from 'node:test';
import { reminderReview, RECENT_REMINDER_MS } from '../../services/billing/reminder-review.mjs';

const now = Date.parse('2026-12-30T12:00:00Z');
const reminder = (id, at) => ({ id, at, kind: 'reminder', data: { status: 'simulated' } });

test('la dernière relance est distinguée des règlements et des notes', () => {
  assert.deepEqual(reminderReview([], now), { latest: null, recent: false });
  const latest = reminder('b', '2026-12-30T11:00:00Z');
  const history = [latest, { kind: 'payment', at: '2026-12-30T11:30:00Z' }, reminder('a', '2026-12-27T11:00:00Z')];
  assert.deepEqual(reminderReview(history, now), { latest, recent: true });
  assert.equal(history[0], latest, 'la lecture ne réordonne pas le journal');
});

test('la même fenêtre de 24 heures est utilisée, y compris au passage de date', () => {
  const recent = reminder('a', new Date(now - RECENT_REMINDER_MS + 1).toISOString());
  assert.equal(reminderReview([recent], now).recent, true);
  assert.equal(reminderReview([reminder('a', new Date(now - RECENT_REMINDER_MS).toISOString())], now).recent, false);
  assert.equal(reminderReview([reminder('a', '2026-12-28T12:00:00Z')], now).recent, false);
  assert.equal(reminderReview([reminder('a', '2026-12-29T12:00:00.000001Z')], now).recent, true);
});

test('les écritures dans une même milliseconde gardent leur ordre PostgreSQL', () => {
  const latest = reminder('a', '2026-12-30T11:00:00.123456+00:00');
  const older = reminder('z', '2026-12-30T11:00:00.123455+00:00');
  assert.equal(reminderReview([latest, older], now).latest, latest);
  const tie = reminder('z', latest.at);
  assert.equal(reminderReview([tie, latest], now).latest, tie);
});

test('une horloge incohérente ne contourne pas la relecture', () => {
  assert.equal(reminderReview([reminder('a', 'invalid')], now).recent, true);
  assert.equal(reminderReview([reminder('a', '2027-01-01T12:00:00Z')], now).recent, true);
});
