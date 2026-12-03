import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useTrainerWorkspace } from '../../context/useTrainerWorkspace';
import { getMyTrainerOrganizations } from '../../services/trainerOrganizationsService';
import { emptyMissionFilters, matchesContact, matchesMission, organizationName } from '../../utils/trainerMissionFilters';
import ActivityHelp from '../../components/trainer/ActivityHelp';
import { missionHref } from '../../utils/personalMissions';

function sortedDates(mission) {
  return [...(Array.isArray(mission?.dates) ? mission.dates : [])]
    .filter((item) => item?.date)
    .sort((a, b) => a.date.localeCompare(b.date));
}

function formatLongDate(value) {
  if (!value) return 'Date à confirmer';
  return new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' })
    .format(new Date(`${value}T12:00:00`));
}

function formatPeriod(mission) {
  const dates = sortedDates(mission);
  if (!dates.length) return 'Dates à confirmer';
  const first = dates[0].date;
  const last = dates[dates.length - 1].date;
  return `${formatLongDate(first)} → ${formatLongDate(last)} · ${dates.length} journée${dates.length > 1 ? 's' : ''}`;
}

function monthKey(mission) {
  return sortedDates(mission)[0]?.date?.slice(0, 7) || 'sans-date';
}

function monthLabel(key) {
  if (key === 'sans-date') return 'Dates à confirmer';
  const [year, month] = key.split('-');
  const label = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric' })
    .format(new Date(Number(year), Number(month) - 1, 1));
  return label.charAt(0).toUpperCase() + label.slice(1);
}

function statusLabel(status) {
  return ({ accepte: 'Acceptée · en attente de confirmation OF', affecte: 'Mission confirmée', annule: 'Annulée', mission_pourvue: 'Mission pourvue', indisponible_affecte_ailleurs: 'Plus disponible', desiste: 'Désistement' })[status] || status;
}

export default function TrainerMissions() {
  const { agenda, agendaError, refreshAgenda } = useTrainerWorkspace();
  const [params, setParams] = useSearchParams();
  const contactId = params.get('contact');
  const [contact, setContact] = useState(null);
  const [contactError, setContactError] = useState('');
  const [filters, setFilters] = useState(emptyMissionFilters);
  const set = (key, value) => setFilters(previous => ({ ...previous, [key]: value }));
  useEffect(() => {
    let live = true;
    setContact(null);
    setContactError('');
    if (contactId) getMyTrainerOrganizations().then(list => {
      if (!live) return;
      const match = list.find(row => row.id === contactId);
      if (match) setContact(match);
      else setContactError('Ce contact est introuvable dans ton carnet.');
    }).catch(() => { if (live) setContactError('Impossible de charger le contact sélectionné.'); });
    return () => { live = false; };
  }, [contactId]);
  const all = useMemo(() => (agenda || []).filter(m => ['accepte','affecte','annule'].includes(m.status)), [agenda]);
  const missions = useMemo(() => all.filter(m => (!contactId || (contact?.id === contactId && matchesContact(m, contact))) && matchesMission(m, filters)), [all, contactId, contact, filters]);
  const loading = !agenda || (contactId && contact?.id !== contactId && !contactError);
  const error = agendaError || contactError;
  const options = getter => [...new Set(all.map(getter).filter(Boolean))].sort((a,b) => a.localeCompare(b,'fr'));
  function reset() { setFilters(emptyMissionFilters); setParams({}); }
  const grouped = useMemo(() => {
    const rows = [...missions].sort((a, b) => {
      const ad = sortedDates(a)[0]?.date || '9999-12-31';
      const bd = sortedDates(b)[0]?.date || '9999-12-31';
      return ad.localeCompare(bd);
    });
    const groups = [];
    for (const mission of rows) {
      const key = monthKey(mission);
      let group = groups.find((item) => item.key === key);
      if (!group) { group = { key, missions: [] }; groups.push(group); }
      group.missions.push(mission);
    }
    return groups;
  }, [missions]);

  return <div className="trainer-missions-page" style={styles.page}>
    <div className="page-heading">
      <div className="tn-title"><h1>Toutes mes missions</h1><ActivityHelp title="Filtres des missions">La période porte sur les journées de formation. Tu peux combiner les filtres pour retrouver une intervention.</ActivityHelp></div>
      <Link className="button button--primary" to="/formateur/missions/nouvelle">Ajouter une mission</Link>
    </div>
    {contactId && <p>Organisme sélectionné · {contact?.organization_name || 'Lecture du contact…'}</p>}
    <div className="tn-filter-grid" data-trainer-filter>
      <label>Rechercher une mission<input type="search" value={filters.q} onChange={e => set('q',e.target.value)} /></label>
      <label>Du<input type="date" value={filters.from} onChange={e => set('from',e.target.value)} /></label>
      <label>Au<input type="date" min={filters.from} value={filters.until} onChange={e => set('until',e.target.value)} /></label>
      <label>Organisme de formation<select value={filters.organization} onChange={e => set('organization',e.target.value)}><option value="">Tous les OF</option>{options(organizationName).map(o => <option key={o}>{o}</option>)}</select></label>
      <label>Statut<select value={filters.status} onChange={e => set('status',e.target.value)}><option value="">Tous les statuts</option>{options(m => m.status).map(o => <option key={o} value={o}>{statusLabel(o)}</option>)}</select></label>
      <label>Formation<select value={filters.formation} onChange={e => set('formation',e.target.value)}><option value="">Toutes les formations</option>{options(m => m.formation).map(o => <option key={o}>{o}</option>)}</select></label>
      <label>Origine<select value={filters.origin} onChange={e => set('origin',e.target.value)}><option value="">Toutes les origines</option><option value="personal">Créée par toi</option><option value="organization">Transmise par un OF</option></select></label>
      <button className="button button--soft" onClick={reset}>Réinitialiser</button>
    </div>
    {error && <p role="alert">{error} <button onClick={agendaError ? refreshAgenda : reset}>{agendaError ? 'Réessayer' : 'Réinitialiser'}</button></p>}
    {!error && loading && <p role="status">Chargement de tes missions…</p>}
    {!loading && !error && !missions.length && <p>{all.length ? 'Aucune mission pour ces filtres.' : 'Aucune mission pour le moment.'}</p>}
    {!loading && grouped.map((group) => <section key={group.key} style={styles.monthSection}>
      <div style={styles.monthSeparator}><span>{monthLabel(group.key)}</span><div /></div>
      <div style={styles.list}>{group.missions.map((mission) => {
        const place = [mission.location, mission.postal_code, mission.city].filter(Boolean).join(' ');
        return <article className="trainer-mission-row" key={mission.mission_formateur_id} style={styles.row}>
          <div style={styles.main}>
            <strong style={styles.period}>{formatPeriod(mission)}</strong>
            <div style={styles.meta}>
              <span>{mission.origin === 'personal' ? 'Personnelle · ' : 'Reçue d’un OF · '}{mission.mission_title || 'Mission de formation'}</span>
              {mission.organization_name ? (
                <span style={styles.organization}>
                  OF : <strong>{mission.organization_name}</strong>
                  {' · '}
                  <Link
                    to={`/formateur/missions/${mission.mission_id}/organisme`}
                    style={styles.organizationLink}
                  >
                    Voir le contact
                  </Link>
                </span>
              ) : null}
              {mission.client ? <span>Client : {mission.client}</span> : null}
              {place ? <span>📍 {place}</span> : null}
            </div>
          </div>
          <div className="trainer-mission-status" style={styles.statusStack}>
            {mission.pending_change ? (
              <span style={styles.revalidation}>⚠️ Nouvelles conditions à valider</span>
            ) : null}
            <span style={{...styles.status, ...(mission.pending_change ? styles.revalidationStatus : mission.status === 'affecte' ? styles.confirmed : mission.status === 'accepte' ? styles.waiting : styles.cancelled)}}>
              {mission.pending_change
                ? 'Revalidation en attente'
                : statusLabel(mission.status)}
            </span>
          </div>
          <Link className={mission.pending_change ? 'button button--primary' : 'button button--soft'} to={missionHref(mission)}>
            {mission.pending_change ? 'Consulter la mission' : 'Ouvrir'}
          </Link>
        </article>;
      })}</div>
    </section>)}
  </div>;
}

const styles = {
  page: { width: '100%', maxWidth: 1500, margin: '0 auto', paddingBottom: 28 },
  monthSection: { marginTop: 20 }, monthSeparator: { display: 'grid', gridTemplateColumns: 'auto 1fr', gap: 12, alignItems: 'center', marginBottom: 8, color: '#475467', fontSize: 11, fontWeight: 800, textTransform: 'uppercase', letterSpacing: '.06em' },
  list: { display: 'grid', gap: 7 }, row: { display: 'grid', gridTemplateColumns: 'minmax(0,1fr) auto auto', gap: 14, alignItems: 'center', padding: '11px 13px', border: '1px solid #e4e7ec', borderRadius: 9, background: '#fff' },
  main: { minWidth: 0, display: 'grid', gap: 5 }, organization: { color: '#344054' }, organizationLink: { color: '#2563eb', fontWeight: 750, textDecoration: 'none' }, period: { color: '#101828', fontSize: 12 }, meta: { display: 'flex', flexWrap: 'wrap', gap: '4px 12px', color: '#667085', fontSize: 10 },
  statusStack: { display: 'grid', gap: 5, justifyItems: 'end' }, revalidation: { padding: '6px 9px', borderRadius: 8, fontSize: 10, fontWeight: 800, whiteSpace: 'nowrap', background: '#fff7ed', color: '#c2410c', border: '1px solid #fdba74' },
  status: { padding: '5px 8px', borderRadius: 999, fontSize: 9, fontWeight: 750, whiteSpace: 'nowrap' }, confirmed: { background: '#ecfdf3', color: '#027a48' }, waiting: { background: '#fffaeb', color: '#b54708' }, revalidationStatus: { background: '#fff7ed', color: '#c2410c' }, cancelled: { background: '#f2f4f7', color: '#667085' },
  empty: { display: 'grid', gap: 5, padding: 22, border: '1px solid #e4e7ec', borderRadius: 10, background: '#fff', color: '#667085', fontSize: 12 },
};
