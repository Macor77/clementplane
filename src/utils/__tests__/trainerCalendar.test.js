import { describe, expect, it } from 'vitest';
import {
  calendarDays, groupCalendarMissions, moveCalendarPeriod, parseCalendarDay, toCalendarDay, validateAgendaPreferences,
} from '../trainerCalendar';

describe('trainer calendar', () => {
  it('uses Monday to Sunday weeks including across years', () => {
    const date = parseCalendarDay('2027-01-01');
    expect(calendarDays(date, 'week').map(toCalendarDay)).toEqual([
      '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03',
    ]);
    expect(toCalendarDay(moveCalendarPeriod(date, 'week', 1))).toBe('2027-01-08');
    expect(toCalendarDay(moveCalendarPeriod(date, 'month', -1))).toBe('2026-12-01');
  });

  it('validates day links and limits the chronological list to the month', () => {
    expect(parseCalendarDay('2026-02-29')).toBeNull();
    expect(parseCalendarDay('2028-02-29')).not.toBeNull();
    const days = calendarDays(parseCalendarDay('2028-02-05'), 'list');
    expect(days).toHaveLength(29);
    expect(toCalendarDay(days.at(-1))).toBe('2028-02-29');
  });

  it('preserves independent proposals, options and assignments and orders occurrences by start time', () => {
    const rows = [
      { mission_formateur_id: 'accepted', status: 'accepte', dates: [{ date: '2028-02-15', heure_debut: '12:00:00' }] },
      { mission_formateur_id: 'pending', status: 'proposition_envoyee', expires_at:'2099-12-31T12:00:00Z', dates: [{ date: '2028-02-15', heure_debut: '09:00:00' }] },
      { mission_formateur_id: 'cancelled', status: 'annule', dates: [{ date: '2028-02-15' }] },
      { mission_formateur_id: 'confirmed', status: 'affecte', dates: [{ date: '2028-02-15', heure_debut: '13:00:00' }, { date: '2028-02-15', heure_debut: '15:00:00' }] },
    ];
    const result = groupCalendarMissions(rows);
    expect(result.map(item => [item.status, item.startTime])).toEqual([
      ['proposition_envoyee', '09:00'], ['accepte', '12:00'], ['affecte', '13:00'], ['affecte', '15:00'],
    ]);
    expect(new Set(result.map(item => item.id)).size).toBe(4);
  });

  it('keeps a formatted personal location and assembles separate organization fields', () => {
    const common = { status: 'affecte', postal_code: '93200', city: 'Saint-Denis', dates: [{ date: '2028-02-15' }] };
    const items = groupCalendarMissions([
      { ...common, origin: 'personal', mission_id: 'p', location: 'Centre Démo, 93200 Saint-Denis' },
      { ...common, origin: 'organization', mission_id: 'o', location: 'Centre Démo' },
    ]);
    expect(items.map(item => item.location)).toEqual([
      'Centre Démo, 93200 Saint-Denis', 'Centre Démo 93200 Saint-Denis',
    ]);
  });

  it('reads only known display preferences and ignores malformed or unrelated data', () => {
    expect(validateAgendaPreferences({
      view: 'constructor', organizationIds: ['one', 'one', false, ''],
      hiddenStatuses: ['indispo', 'fake', 'indispo'], client: 'internal record',
    })).toEqual({ view: 'month', organizationIds: ['one'], hiddenStatuses: ['indispo'] });
    expect(validateAgendaPreferences(null)).toEqual({ view: 'month', organizationIds: [], hiddenStatuses: [] });
  });
});
