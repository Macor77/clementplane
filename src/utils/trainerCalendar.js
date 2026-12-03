import { needsProposalResponse } from './trainerNavigation';
import { getMonthDays } from './trainerAvailabilityMobile';

export const availabilityLabels = {
  dispo: 'Disponible',
  indispo: 'Indisponible',
  '': 'Non renseigné',
};

export const agendaStatuses = [
  { id: 'affecte', label: 'Mission confirmée', short: 'Mission', color: 'mission' },
  { id: 'proposition_envoyee', label: 'Proposition à traiter', short: 'Prop.', color: 'option' },
  { id: 'accepte', label: 'Option acceptée', short: 'Option', color: 'option' },
  { id: 'dispo', label: availabilityLabels.dispo, short: 'Dispo', color: 'dispo' },
  { id: 'indispo', label: availabilityLabels.indispo, short: 'Indispo', color: 'indispo' },
];

export const agendaViews = { month: 'Mois', week: 'Semaine', list: 'Liste' };

export function toCalendarDay(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((value, index) => String(value).padStart(index === 0 ? 4 : 2, '0')).join('-');
}

export function parseCalendarDay(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return null;
  const date = new Date(`${value}T12:00:00`);
  return Number.isNaN(date.getTime()) || toCalendarDay(date) !== value ? null : date;
}

export function formatCalendarDay(value) {
  return parseCalendarDay(value)?.toLocaleDateString('fr-FR', { dateStyle: 'full' }) || '';
}

function addDays(date, count) {
  const next = new Date(date);
  next.setDate(next.getDate() + count);
  return next;
}

export function calendarDays(date, view) {
  if (view === 'list') return getMonthDays(date);
  const first = view === 'week' ? date : new Date(date.getFullYear(), date.getMonth(), 1);
  const offset = (first.getDay() + 6) % 7;
  const start = addDays(first, -offset);
  const count = view === 'week' ? 7 : Math.ceil((offset + getMonthDays(date).length) / 7) * 7;
  return Array.from({ length: count }, (_, index) => addDays(start, index));
}

export function moveCalendarPeriod(date, view, offset) {
  return view === 'week'
    ? addDays(date, 7 * offset)
    : new Date(date.getFullYear(), date.getMonth() + offset, 1);
}

export function groupCalendarMissions(proposals) {
  const items = [];
  for (const proposal of proposals || []) {
    if (proposal.status === 'proposition_envoyee' && !needsProposalResponse(proposal)) continue;
    if (!agendaStatuses.slice(0, 3).some(({ id }) => id === proposal.status)) continue;
    const dates = Array.isArray(proposal.dates) ? proposal.dates : [];
    for (const [index, day] of dates.entries()) {
      if (!parseCalendarDay(day?.date)) continue;
      items.push({
        id: `${proposal.origin}-${proposal.mission_formateur_id || proposal.mission_id}-${index}`,
        missionId: proposal.mission_id,
        missionFormateurId: proposal.mission_formateur_id,
        origin: proposal.origin,
        status: proposal.status,
        title: proposal.formation || proposal.mission_title || 'Mission de formation',
        organizationId: proposal.organization_id,
        organizationName: proposal.organization_name,
        client: proposal.client,
        clientFinal: proposal.client_final,
        orderGiver: proposal.order_giver,
        location: proposal.origin === 'personal'
          ? proposal.location || ''
          : [proposal.location, proposal.postal_code, proposal.city].filter(Boolean).join(' '),
        date: day.date,
        startTime: day.heure_debut?.slice(0, 5),
        endTime: day.heure_fin?.slice(0, 5),
      });
    }
  }
  return items.sort((a, b) => `${a.date} ${a.startTime || ''}`.localeCompare(`${b.date} ${b.startTime || ''}`));
}

const defaultPreferences = { view: 'month', organizationIds: [], hiddenStatuses: [] };

export function validateAgendaPreferences(value) {
  return {
    view: typeof value?.view === 'string' && Object.hasOwn(agendaViews, value.view) ? value.view : defaultPreferences.view,
    organizationIds: Array.isArray(value?.organizationIds)
      ? [...new Set(value.organizationIds.filter(id => typeof id === 'string' && id.length > 0 && id.length <= 128))]
      : [],
    hiddenStatuses: Array.isArray(value?.hiddenStatuses)
      ? agendaStatuses.map(({ id }) => id).filter(id => value.hiddenStatuses.includes(id))
      : [],
  };
}

export function availabilityHref(mode, day) {
  const search = new URLSearchParams({ mode });
  if (parseCalendarDay(day)) search.set('jour', day);
  return `/formateur/disponibilites?${search}`;
}

export function calendarCellClasses(date, reference, today) {
  return [
    'trainer-planning-day',
    date.getMonth() !== reference.getMonth() && 'trainer-planning-day--outside',
    toCalendarDay(date) === today && 'trainer-planning-day--today',
  ].filter(Boolean).join(' ');
}
