import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarPeriod, CalendarWeekdays } from './TrainerCalendarControls';
import TrainerCalendarDialog from './TrainerCalendarDialog';
import useCalendarAvailability from './useCalendarAvailability';
import {
  availabilityHref, availabilityLabels, calendarCellClasses, calendarDays, formatCalendarDay, moveCalendarPeriod, parseCalendarDay, toCalendarDay,
} from '../../utils/trainerCalendar';

export default function AvailabilityCalendarView({ initialDay, userId }) {
  const [refDate, setRefDate] = useState(() => parseCalendarDay(initialDay) || new Date());
  const [selectedDay, setSelectedDay] = useState(initialDay);
  const days = useMemo(() => calendarDays(refDate, 'month'), [refDate]);
  const today = toCalendarDay(new Date());
  const availability = useCalendarAvailability(toCalendarDay(days[0]), toCalendarDay(days.at(-1)), userId);

  return <>
    <div className="calendar-card trainer-planning-calendar">
      <div className="trainer-calendar-toolbar">
        <CalendarPeriod date={refDate} days={days} view="month" onChange={offset => setRefDate(current => moveCalendarPeriod(current, 'month', offset))} onToday={() => setRefDate(new Date())} />
        <ul className="trainer-calendar-legend" aria-label="Légende">
          {['dispo', 'indispo', ''].map(status => (
            <li key={status} className={`trainer-calendar-badge trainer-calendar-badge--${status || 'empty'}`}>{availabilityLabels[status]}</li>
          ))}
        </ul>
      </div>
      {availability.error ? <p className="alert alert--error" role="alert">{availability.error}{' '}
        <button type="button" onClick={availability.retry}>Réessayer le chargement</button></p>
        : !availability.days && <p className="trainer-calendar-message" role="status">Chargement des disponibilités…</p>}
      <CalendarWeekdays />
      <div className="trainer-planning-grid trainer-calendar-grid trainer-calendar-grid--month">
        {days.map(date => {
          const day = toCalendarDay(date);
          const status = availability.days?.get(day) || '';
          return <div key={day} className={calendarCellClasses(date, refDate, today)}>
            <button type="button" className="trainer-planning-day__number"
              aria-label={`${formatCalendarDay(day)}${availability.days ? ` · ${availabilityLabels[status]}` : ''}`}
              aria-current={day === today ? 'date' : undefined}
              disabled={!availability.days}
              onClick={() => setSelectedDay(day)}>{date.getDate()}</button>
            {availability.days && <span className={`trainer-calendar-badge trainer-calendar-badge--${status || 'empty'}`}>
              <span className="trainer-calendar-status-full">{availabilityLabels[status]}</span>
              <span className="trainer-calendar-status-short" aria-hidden="true">{{ dispo: 'Dispo', indispo: 'Indispo', '': '—' }[status]}</span>
            </span>}
          </div>;
        })}
      </div>
    </div>
    {selectedDay && availability.days && <TrainerCalendarDialog title={formatCalendarDay(selectedDay)} onClose={() => setSelectedDay('')}>
      <p>{availabilityLabels[availability.days.get(selectedDay) || '']}</p>
      <Link to={availabilityHref('saisie', selectedDay)} className="button button--primary">Saisir / Modifier</Link>
    </TrainerCalendarDialog>}
  </>;
}
