import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { useTrainerWorkspace } from '../../context/useTrainerWorkspace';
import PlanningFilterMenu from '../../components/planning/PlanningFilterMenu';
import PlanningMissionLink from '../../components/planning/PlanningMissionLink';
import ActivityHelp from '../../components/trainer/ActivityHelp';
import TrainerCalendarDialog from '../../components/trainer/TrainerCalendarDialog';
import { CalendarPeriod, CalendarWeekdays } from '../../components/trainer/TrainerCalendarControls';
import useCalendarAvailability from '../../components/trainer/useCalendarAvailability';
import { countUniqueMissions, missionHref } from '../../utils/personalMissions';
import { filterTrainerPlanningItems, getTrainerOrganizationOptions } from '../../utils/planningFilters';
import {
  agendaStatuses, agendaViews, availabilityHref, availabilityLabels, calendarCellClasses, calendarDays, formatCalendarDay,
  groupCalendarMissions, moveCalendarPeriod, toCalendarDay, validateAgendaPreferences,
} from '../../utils/trainerCalendar';
import './TrainerCalendar.css';

const statusDetails = new Map(agendaStatuses.map(status => [status.id, status]));
const newMission = '/formateur/missions/nouvelle';

function eventHref(item) {
  if (item.status === 'proposition_envoyee') {
    return `/formateur/propositions?${new URLSearchParams({ proposition: item.missionFormateurId })}`;
  }
  return missionHref(item);
}

function DayMission({ item }) {
  const status = statusDetails.get(item.status);
  const fields = [
    ['Client final', item.clientFinal],
    ['Donneur d’ordre', item.orderGiver],
    ['Organisme', item.organizationName],
    ['Client', item.client],
    ['Lieu', item.location],
    ['Horaires', [item.startTime, item.endTime].filter(Boolean).join(' – ')],
  ];
  return <article className={`planning-day-summary planning-day-summary--${status.color}`}>
    <div className="planning-day-summary__top">
      <span className={`planning-day-summary__status planning-day-summary__status--${status.color}`}>
        {item.origin === 'personal' ? 'Personnelle · ' : ''}{status.label}
      </span>
    </div>
    <h3>{item.title}</h3>
    <div className="planning-day-summary__meta">
      {fields.filter(([, value]) => value).map(([label, value]) => <p key={label}><span>{label}</span><strong>{value}</strong></p>)}
    </div>
    <Link to={eventHref(item)} className="button button--primary planning-day-summary__action">
      {item.status === 'proposition_envoyee' ? 'Voir la proposition' : 'Voir la mission'}
    </Link>
  </article>;
}

function loadPreferences(storageKey) {
  try {
    return validateAgendaPreferences(storageKey ? JSON.parse(localStorage.getItem(storageKey)) : null);
  } catch {
    return validateAgendaPreferences(null);
  }
}

export default function TrainerPlanning() {
  const { user } = useAuth();
  return <Agenda key={user?.id} userId={user?.id} />;
}

function Agenda({ userId }) {
  const { agenda, agendaError, refreshAgenda } = useTrainerWorkspace();
  const storageKey = userId ? `clementplane:trainer:agenda:${userId}` : null;
  const [preferences, setPreferences] = useState(() => loadPreferences(storageKey));
  const [refDate, setRefDate] = useState(() => new Date());
  const [selectedDay, setSelectedDay] = useState('');
  const { view, organizationIds, hiddenStatuses } = preferences;
  const days = useMemo(() => calendarDays(refDate, view), [refDate, view]);
  const today = toCalendarDay(new Date());
  const declarations = useCalendarAvailability(toCalendarDay(days[0]), toCalendarDay(days.at(-1)), userId);
  const items = useMemo(() => groupCalendarMissions(agenda), [agenda]);
  const organizations = useMemo(() => getTrainerOrganizationOptions(items), [items]);
  const itemsByDay = useMemo(() => {
    const grouped = new Map();
    for (const item of filterTrainerPlanningItems(items, { organizationIds })) {
      if (hiddenStatuses.includes(item.status)) continue;
      if (!grouped.has(item.date)) grouped.set(item.date, []);
      grouped.get(item.date).push(item);
    }
    return grouped;
  }, [items, organizationIds, hiddenStatuses]);

  function updatePreferences(changes) {
    const next = { ...preferences, ...changes };
    setPreferences(next);
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // The current view still works when storage is disabled.
    }
  }

  function changeView(nextView) {
    // When switching from the current month to a week, start with today.
    if (nextView === 'week' && view !== 'week' && today.slice(0, 7) === toCalendarDay(refDate).slice(0, 7)) {
      setRefDate(new Date());
    }
    updatePreferences({ view: nextView });
  }

  function dayStatus(day) {
    const status = declarations.days?.get(day);
    return status && !hiddenStatuses.includes(status) ? status : '';
  }

  const nextMission = items.find(item => item.status === 'affecte' && item.date >= today);
  const monthItems = items.filter(item => item.date.slice(0, 7) === toCalendarDay(refDate).slice(0, 7));
  const visibleDays = view === 'list'
    ? days.filter(date => {
      const day = toCalendarDay(date);
      return itemsByDay.has(day) || dayStatus(day);
    })
    : days;
  const selectedItems = itemsByDay.get(selectedDay) || [];
  const selectedStatus = dayStatus(selectedDay);
  const hasConfirmedMission = items.some(item => item.date === selectedDay && item.status === 'affecte');

  return (
    <div className="page-container trainer-planning-page trainer-calendar-page">
      <div className="page-heading trainer-planning-heading">
        <h1>Mon planning</h1>
        <div className="trainer-calendar-actions">
          <Link className="button button--primary" to={newMission}>Ajouter une mission</Link>
          <Link className="button button--soft" to={availabilityHref('saisie', today)}>Ajouter une disponibilité</Link>
        </div>
      </div>

      {agendaError && <p className="alert alert--error" role="alert">{agendaError}{' '}
        <button type="button" onClick={refreshAgenda}>Réessayer les missions</button></p>}
      {declarations.error && <p className="alert alert--error" role="alert">{declarations.error}{' '}
        <button type="button" onClick={declarations.retry}>Réessayer les disponibilités</button></p>}

      {agenda && <div className="trainer-planning-summary">
        {[['accepte', 'option', 'options', 'option'], ['affecte', 'mission confirmée', 'missions confirmées', 'mission']].map(([status, singular, plural, color]) => {
          const count = countUniqueMissions(monthItems.filter(item => item.status === status));
          return <div className="trainer-planning-summary__item" key={status}>
            <span className={`trainer-planning-dot trainer-planning-dot--${color}`} aria-hidden="true" />
            <strong>{count}</strong>
            <span>{count > 1 ? plural : singular} ce mois</span>
          </div>;
        })}
      </div>}

      <div className="calendar-card trainer-planning-calendar">
        <div className="trainer-calendar-toolbar">
          <div className="trainer-calendar-actions" role="group" aria-label="Vue du planning">
            {Object.entries(agendaViews).map(([id, label]) => (
              <button type="button" key={id} className="button button--soft" aria-pressed={view === id} onClick={() => changeView(id)}>{label}</button>
            ))}
          </div>
          <CalendarPeriod date={refDate} days={days} view={view} onChange={(offset) => setRefDate(current => moveCalendarPeriod(current, view, offset))} onToday={() => setRefDate(new Date())} />
          <div className="trainer-calendar-settings">
            <details className="trainer-calendar-filter-disclosure">
              <summary>Filtres{hiddenStatuses.length + organizationIds.length > 0 ? ` (${hiddenStatuses.length + organizationIds.length})` : ''}</summary>
              <div className="trainer-calendar-actions trainer-calendar-filters">
                <PlanningFilterMenu label="Organismes" options={organizations} selected={organizationIds} onChange={values => updatePreferences({ organizationIds: values })} />
                <PlanningFilterMenu label="Masquer des statuts" options={agendaStatuses} selected={hiddenStatuses} onChange={values => updatePreferences({ hiddenStatuses: values })} />
                <button type="button" className="planning-reset" disabled={!organizationIds.length && !hiddenStatuses.length} onClick={() => updatePreferences({ organizationIds: [], hiddenStatuses: [] })}>Réinitialiser</button>
              </div>
            </details>
            <ActivityHelp title="Filtres et statuts du planning">
              Choisis les statuts à masquer. Une proposition reste à traiter tant que tu n’y as pas répondu. Une option acceptée attend la confirmation de l’organisme. Tes filtres sont mémorisés et tes partages restent actifs.
            </ActivityHelp>
          </div>
        </div>

        {view === 'month' && <CalendarWeekdays />}
        {!agenda && !agendaError && <p className="trainer-calendar-message" role="status">Chargement des missions…</p>}
        {!declarations.days && !declarations.error && <p className="trainer-calendar-message" role="status">Chargement des disponibilités…</p>}
        {view === 'list' && visibleDays.length === 0 && agenda && declarations.days && (
          <p className="trainer-calendar-message">Aucun élément à afficher ce mois-ci.</p>
        )}
        <div className={`trainer-planning-grid trainer-calendar-grid trainer-calendar-grid--${view}`}>
          {visibleDays.map(date => {
            const day = toCalendarDay(date);
            const dayItems = itemsByDay.get(day) || [];
            const availability = dayStatus(day);
            const shownItems = view === 'month' ? dayItems.slice(0, 2) : dayItems;
            return <div key={day} className={calendarCellClasses(date, refDate, today)} onClick={() => setSelectedDay(day)}>
              <button type="button" className="trainer-planning-day__number" aria-label={`Ouvrir la journée du ${formatCalendarDay(day)}`} aria-current={day === today ? 'date' : undefined}>
                {view === 'month' ? date.getDate() : date.toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' })}
              </button>
              <div className="trainer-planning-day__items">
                {shownItems.map(item => {
                  const status = statusDetails.get(item.status);
                  return <PlanningMissionLink key={item.id} to={eventHref(item)} onPreview={() => setSelectedDay(day)}
                    className={`trainer-planning-mini trainer-planning-mini--${status.color}`}
                    aria-label={`${status.label} · ${item.title}${item.startTime ? ` · ${item.startTime}` : ''}`}>
                    <span>{status.short}{item.startTime ? ` · ${item.startTime}` : ''}</span>
                    <strong>{item.title}</strong>
                    {item.organizationName && <span className="trainer-calendar-organization">{item.organizationName}</span>}
                  </PlanningMissionLink>;
                })}
                {dayItems.length > shownItems.length && <span className="trainer-planning-day__more">+{dayItems.length - shownItems.length}</span>}
                {availability && <span className={`trainer-calendar-badge trainer-calendar-badge--${availability}`} aria-label={availabilityLabels[availability]}>
                  {statusDetails.get(availability).short}
                </span>}
              </div>
            </div>;
          })}
        </div>
        <ul className="trainer-calendar-legend trainer-calendar-legend--below" aria-label="Légende">
          {agendaStatuses.map(({ id, label, color }) => <li key={id} className={`trainer-calendar-badge trainer-calendar-badge--${color}`}>{label}</li>)}
        </ul>
      </div>

      {nextMission && <section className="trainer-calendar-next"><div><strong>Prochaine mission</strong><span>{nextMission.title} · {formatCalendarDay(nextMission.date)}</span></div>
        <Link to={eventHref(nextMission)}>{nextMission.origin === 'personal' ? 'Ouvrir ma mission personnelle' : 'Ouvrir la mission'}</Link></section>}
      {selectedDay && <TrainerCalendarDialog title={formatCalendarDay(selectedDay)} onClose={() => setSelectedDay('')}>
        <div className="planning-day-modal__list">
          {selectedItems.map(item => <DayMission key={item.id} item={item} />)}
          {declarations.days && selectedStatus && <p className={`trainer-calendar-badge trainer-calendar-badge--${selectedStatus}`}>{availabilityLabels[selectedStatus]}</p>}
          {declarations.days && !declarations.days.has(selectedDay) && !hasConfirmedMission && <p>Disponibilité non renseignée.</p>}
        </div>
        <div className="trainer-calendar-actions trainer-calendar-day-actions">
          <Link className="button button--soft" to={`${newMission}?jour=${selectedDay}`}>Ajouter une mission</Link>
          {declarations.days?.has(selectedDay) && <Link className="button button--soft" to={availabilityHref('visualiser', selectedDay)}>Consulter la disponibilité</Link>}
          {!hasConfirmedMission && <Link className="button button--soft" to={availabilityHref('saisie', selectedDay)}>
            {declarations.days?.has(selectedDay) ? 'Modifier la disponibilité' : 'Saisir une disponibilité'}
          </Link>}
        </div>
      </TrainerCalendarDialog>}
    </div>
  );
}
