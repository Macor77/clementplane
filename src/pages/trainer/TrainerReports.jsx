import { useState } from 'react';
import { useTrainerWorkspace } from '../../context/useTrainerWorkspace';
import ActivityHelp from '../../components/trainer/ActivityHelp';
import { StatisticsRows } from '../../components/trainer/StatisticsDetails';

export default function TrainerReports() {
  const { pendingRows, reports, agendaError, refreshReports, refreshAgenda } = useTrainerWorkspace();
  const [of, setOf] = useState('');
  const [end, setEnd] = useState('');
  const filtered = (pendingRows || []).filter(row => (!of || row.organization === of) && (!end || (row.endDate && row.endDate <= end)));
  return <div className="page-container trainer-statistics"><div className="tn-title"><h1>Bilans à compléter</h1>
    <ActivityHelp title="Bilans à compléter">Retrouve les sessions qui demandent encore une information. Ouvre une ligne pour reprendre le bilan.</ActivityHelp></div>
    {agendaError || reports.error ? <p role="alert">Impossible de vérifier les bilans. <button onClick={() => { refreshReports(true); refreshAgenda(); }}>Réessayer</button></p> : !pendingRows ? <p role="status">Chargement des bilans…</p> : <>
      <div className="tn-filter-grid"><label>Organisme de formation<select value={of} onChange={e => setOf(e.target.value)}><option value="">Tous les organismes</option>{[...new Set(pendingRows.map(row => row.organization))].sort().map(name => <option key={name}>{name}</option>)}</select></label>
        <label>Fin de session au plus tard le<input type="date" value={end} onChange={e => setEnd(e.target.value)} /></label>
        <button className="button button--soft" onClick={() => { setEnd(''); setOf(''); }}>Réinitialiser</button></div>
      <section className="statistics-panel"><h2>{filtered.length} bilan{filtered.length > 1 ? 's' : ''} à compléter</h2>
        {filtered.length ? <StatisticsRows rows={filtered} pending /> : <p>{pendingRows.length ? 'Aucun bilan pour ces filtres.' : 'Tes bilans sont à jour.'}</p>}</section></>}
  </div>;
}
