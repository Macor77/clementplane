import { useCallback, useEffect, useRef, useState } from 'react';
import { deliveryStreams, getEmailDeliveryOverview, setEmailDeliveryControl } from '../../services/emailDeliveryService';
import './EmailDelivery.css';

const eventLabels = {
  reserved: 'Envoi réservé', requested: 'Envoi réservé', accepted: 'Accepté par le prestataire', request: 'Accepté par le prestataire',
  sent: 'Accepté par le prestataire', delivered: 'Remis au serveur destinataire',
  hard_bounce: 'Adresse en erreur définitive', hardBounce: 'Adresse en erreur définitive',
  soft_bounce: 'Erreur temporaire', softBounce: 'Erreur temporaire',
  blocked: 'Bloqué', invalid: 'Adresse invalide', deferred: 'Différé',
  error: 'Échec', failed: 'Échec', uncertain: 'Résultat incertain',
  spam: 'Signalé comme indésirable', complaint: 'Signalé comme indésirable',
  unsubscribed: 'Désabonnement', opened: 'Ouverture technique', unique_opened: 'Ouverture technique',
  proxy_open: 'Ouverture technique', click: 'Clic technique', suppressed: 'Envoi empêché',
  recipient_suppressed: 'Adresse protégée', paused: 'Pause appliquée', stream_paused: 'Pause appliquée', hourly_limit: 'Plafond horaire atteint', daily_limit: 'Plafond journalier atteint', duplicate_or_uncertain: 'Doublon ou résultat incertain',
};
const alertLabels = {
  failed: 'Échecs d’envoi', hard_bounce: 'Adresses en erreur définitive', invalid: 'Adresses invalides', recipient_suppressed: 'Envois vers une adresse protégée', uncertain: 'Envois au résultat incertain',
  complaints: 'Signalements indésirables', spam: 'Signalements indésirables',
  hourly_limit: 'Plafond horaire atteint', daily_limit: 'Plafond journalier atteint',
  quota: 'Plafond atteint', paused: 'Envois suspendus',
};
function formatDate(value) {
  const date = new Date(value);
  return value && Number.isFinite(date.getTime()) ? new Intl.DateTimeFormat('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Europe/Paris' }).format(date) : '—';
}
function count(value) { return Number.isFinite(Number(value)) && value !== null && value !== undefined ? Number(value).toLocaleString('fr-FR') : '—'; }

function StreamCard({ row, onChange, disabled }) {
  const [hourly, setHourly] = useState(String(row.hourly_limit));
  const [daily, setDaily] = useState(String(row.daily_limit));
  const [paused, setPaused] = useState(row.paused);
  const dirty = paused !== row.paused || hourly !== String(row.hourly_limit) || daily !== String(row.daily_limit);
  const valid = /^\d+$/.test(hourly) && /^\d+$/.test(daily) && Number(hourly) >= 1 && Number(daily) >= Number(hourly) && Number(daily) <= 1000000;
  const id = 'delivery-' + row.stream;
  return <section className="admin-section email-delivery-stream" aria-labelledby={id}>
    <div className="email-delivery-stream-title"><h2 id={id}>{deliveryStreams[row.stream]}</h2><span className={`admin-pill admin-pill--${row.paused ? 'in_progress' : 'resolved'}`}>{row.paused ? 'Pause configurée' : 'Autorisé'}</span></div>
    <dl className="email-delivery-metrics">
      <div><dt>Tentatives · 1 h</dt><dd>{count(row.sent_1h)}</dd></div>
      <div><dt>Acceptés · 24 h</dt><dd>{count(row.sent_24h)}</dd></div>
      <div><dt>Échecs d’envoi · 24 h</dt><dd>{count(row.failed_24h)}</dd></div>
      <div><dt>Incertains · 24 h</dt><dd>{count(row.uncertain_24h)}</dd></div>
    </dl>
    <form onSubmit={event => { event.preventDefault(); if (valid && dirty) onChange({ stream: row.stream, paused, hourlyLimit: Number(hourly), dailyLimit: Number(daily), updatedAt: row.updated_at }); }}>
      <fieldset disabled={disabled}>
        <legend>Limites d’envoi</legend>
        <div className="email-delivery-limits"><label>Par heure<input required type="number" min="1" max="1000000" step="1" value={hourly} onChange={event => setHourly(event.target.value)} /></label><label>Par 24 heures<input required type="number" min={hourly || '1'} max="1000000" step="1" value={daily} onChange={event => setDaily(event.target.value)} /></label></div>
        {row.stream === 'essential' ? <p className="admin-help">La suspension des notifications essentielles n’est pas proposée ici. Les limites s’appliquent aux fenêtres glissantes.</p> : <label className="email-delivery-pause"><input type="checkbox" checked={paused} onChange={event => setPaused(event.target.checked)} /> Suspendre ce flux uniquement</label>}
        <button type="submit" className="admin-secondary" disabled={!dirty || !valid || disabled}>Vérifier la modification</button>
      </fieldset>
    </form>
  </section>;
}

function Confirmation({ change, saving, onCancel, onConfirm }) {
  const dialog = useRef(null);
  useEffect(() => { dialog.current?.showModal(); }, []);
  return <dialog ref={dialog} className="email-delivery-dialog" aria-labelledby="delivery-confirm-title" onCancel={event => { if (saving) event.preventDefault(); else onCancel(); }}>
    <h2 id="delivery-confirm-title">Modifier {deliveryStreams[change.stream].toLowerCase()} ?</h2>
    <p>{change.paused ? 'Les nouveaux envois de ce flux seront suspendus sur les services raccordés au contrôle.' : 'Les nouveaux envois de ce flux seront autorisés dans les limites indiquées, sur les services raccordés au contrôle.'} Les envois déjà transmis ne peuvent pas être rappelés.</p>
    <p><strong>{count(change.hourlyLimit)} par heure · {count(change.dailyLimit)} par 24 heures</strong></p>
    <p>Cette action ne relance aucun ancien message et ne change pas les autres flux.</p>
    <div className="admin-actions"><button type="button" className="admin-secondary" disabled={saving} onClick={onCancel}>Annuler</button><button type="button" className="admin-primary" disabled={saving} onClick={onConfirm}>{saving ? 'Enregistrement…' : 'Confirmer'}</button></div>
  </dialog>;
}

export default function EmailDelivery() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [change, setChange] = useState(null);
  const [saving, setSaving] = useState(false);
  const [revision, setRevision] = useState(0);
  const request = useRef(0);
  const mounted = useRef(false);
  const load = useCallback(async () => {
    const generation = ++request.current;
    setLoading(true); setError('');
    try {
      const result = await getEmailDeliveryOverview();
      if (mounted.current && generation === request.current) { setData(result); setRevision(value => value + 1); }
    } catch (failure) {
      if (mounted.current && generation === request.current) { setData(null); setError(failure.message); }
    } finally { if (mounted.current && generation === request.current) setLoading(false); }
  }, []);
  useEffect(() => { mounted.current = true; load(); return () => { mounted.current = false; }; }, [load]);
  async function save() {
    setSaving(true); setNotice(''); setError('');
    try {
      await setEmailDeliveryControl(change);
      if (!mounted.current) return;
      setChange(null); setNotice('Modification enregistrée. Aucun message n’a été envoyé par cette action.');
      await load();
    } catch (failure) {
      if (mounted.current) { setChange(null); setData(null); setError(failure.message + ' Vérifie les réglages actuels avant une nouvelle tentative.'); }
    } finally { if (mounted.current) setSaving(false); }
  }
  return <div className="email-delivery">
    <div className="admin-heading"><div><span className="admin-kicker">Qualité des envois</span><h1>Suivi des e-mails</h1><p>Surveiller les incidents et limiter chaque type d’envoi.</p></div><button type="button" className="admin-secondary" disabled={loading || saving} onClick={() => { setNotice(''); load(); }}>Actualiser</button></div>
    <p className="email-delivery-explanation">« Accepté » signifie que le prestataire a pris le message en charge. « Remis » indique sa remise au serveur destinataire, sans garantir la boîte de réception ni la lecture. Les ouvertures techniques ne prouvent pas une lecture humaine.</p>
    <p className="admin-notice">Ces réglages s’appliquent aux envois raccordés au contrôle. L’activation des services reste à vérifier.</p>
    {notice && <p className="admin-notice" role="status">{notice}</p>}
    {error && <p className="admin-error" role="alert">{error}</p>}
    {loading && <p role="status">Chargement du suivi…</p>}
    {data && <>
      <section className="admin-section email-delivery-alerts" aria-label="Incidents à examiner"><h2>Incidents à examiner</h2>
        {data.alerts.length ? <ul>{data.alerts.map((alert, index) => <li key={`${alert.kind}-${alert.stream}-${index}`}><strong>{deliveryStreams[alert.stream] || 'Tous les flux'}</strong> : {alertLabels[alert.kind] || 'Incident à examiner'}{alert.count !== undefined ? ` (${count(alert.count)})` : ''}</li>)}</ul> : <p>Aucun incident signalé dans les données disponibles.</p>}
        <p>{count(data.suppression_count)} blocage(s) d’adresse enregistré(s) après une erreur définitive ou un signalement.</p>
      </section>
      <div className="email-delivery-streams">{data.streams.map(row => <StreamCard key={`${row.stream}-${revision}`} row={row} onChange={setChange} disabled={loading || saving} />)}</div>
      <section className="admin-section" aria-labelledby="delivery-history-title"><h2 id="delivery-history-title">Derniers événements</h2><p className="admin-help">Historique conservé par événement. Horaires de Paris. Les coordonnées des destinataires ne sont pas affichées.</p>
        {data.recent_events.length ? <div className="admin-table-wrap"><table className="admin-table email-delivery-events"><thead><tr><th>Date</th><th>Flux</th><th>Événement</th></tr></thead><tbody>{data.recent_events.map(event => <tr key={event.id}><td>{formatDate(event.occurred_at)}</td><td>{deliveryStreams[event.stream] || 'Autre flux'}</td><td>{eventLabels[event.event] || 'Événement technique'}</td></tr>)}</tbody></table></div> : <p className="admin-empty">Aucun événement disponible.</p>}
      </section>
    </>}
    {change && <Confirmation change={change} saving={saving} onCancel={() => setChange(null)} onConfirm={save} />}
  </div>;
}
