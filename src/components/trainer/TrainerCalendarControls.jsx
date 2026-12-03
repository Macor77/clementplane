const weekdays = ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'];

export function CalendarWeekdays() {
  return <div className="trainer-planning-weekdays" aria-hidden="true">
    {weekdays.map(day => <div key={day}>{day}</div>)}
  </div>;
}

export function CalendarPeriod({ date, days, view, onChange, onToday }) {
  const week = view === 'week';
  const label = week
    ? new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).formatRange(days[0], days.at(-1))
    : date.toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });

  return <div className="trainer-calendar-period">
    <button className="icon-button" type="button" aria-label={week ? 'Semaine précédente' : 'Mois précédent'} onClick={() => onChange(-1)}>‹</button>
    <p className="trainer-planning-month" aria-live="polite">{label}</p>
    <button className="icon-button" type="button" aria-label={week ? 'Semaine suivante' : 'Mois suivant'} onClick={() => onChange(1)}>›</button>
    <button className="button button--soft" type="button" onClick={onToday}>Aujourd’hui</button>
  </div>;
}
