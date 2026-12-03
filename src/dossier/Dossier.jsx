import { savedTrainerDraft } from '../utils/trainerEvents';
import { Link, useSearchParams } from 'react-router-dom';
import { useTrainerWorkspace } from '../context/useTrainerWorkspace';
import { getMyTrainerOrganizations } from '../services/trainerOrganizationsService';
import ActivityHelp from '../components/trainer/ActivityHelp';
import { useCallback, useEffect, useState } from 'react';
import DocumentForm from './DocumentForm';
import DossierAgreement from './DossierAgreement';
import Sharing from './Sharing';
import Files from './Files';
import AccountFactor from './AccountFactor';
import { call, day, expiry, fmt, kinds, needsRenewal } from './client';
import './dossier.css';

function AccessRow({ share, documents, done }) {
  const [end, setEnd] = useState(share.ends || '');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [request, setRequest] = useState(() => crypto.randomUUID());
  async function update(action) {
    if (
      action === 'revoke' &&
      !window.confirm(
        'Retirer l’accès à ces pièces ? Les copies déjà téléchargées restent chez le destinataire.',
      )
    )
      return;
    setBusy(true);
    setError('');
    try {
      await call(action, { share: share.id, ends: end, request });
      setRequest(crypto.randomUUID());
      done(
        action === 'resend'
          ? 'Invitation enregistrée pour envoi.'
          : 'Accès mis à jour.',
      );
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <li>
      <strong>{share.label}</strong>
      <small>
        {
          { active: 'Actif', expired: 'Expiré', revoked: 'Révoqué' }[
            share.state
          ]
        }{' '}
        · {share.ends ? 'Jusqu’au ' + fmt(share.ends) : 'Sans échéance'}
      </small>
      {share.mail_state && (
        <small>
          Invitation ·{' '}
          {
            {
              queued: 'en attente d’envoi',
              retry: 'nouvel essai prévu',
              sending: 'en cours de traitement',
              accepted: 'prise en charge par le service e-mail',
              failed: 'échec d’envoi',
              unknown: 'statut à vérifier',
              held: 'envoi suspendu',
              cancelled: 'envoi annulé',
            }[share.mail_state]
          }
        </small>
      )}
      <p>
        {documents
          .filter((d) => share.docs.includes(d.id))
          .map((d) => d.title)
          .join(', ') || 'Aucune pièce accessible'}
      </p>
      {share.state !== 'revoked' && (
        <details>
          <summary>Gérer cet accès</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              update('renew');
            }}
          >
            <label>
              Fin d’accès
              <input
                type="date"
                required={Boolean(share.email)}
                min={day()}
                value={end}
                onChange={(e) => setEnd(e.target.value)}
              />
            </label>
            <div className="dos-actions">
              <button disabled={busy}>Enregistrer la durée</button>
              {share.state === 'active' && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => update('resend')}
                >
                  Renvoyer l’invitation
                </button>
              )}
              <button
                type="button"
                disabled={busy}
                onClick={() => update('revoke')}
              >
                Révoquer
              </button>
            </div>
          </form>
          {share.email && (
            <small>
              Pour changer d’adresse, révoquez cette invitation et créez un
              nouveau partage.
            </small>
          )}
        </details>
      )}
      {error && <p role="alert">{error}</p>}
    </li>
  );
}

export function Dossier() {
  const [params, setParams] = useSearchParams();
  const view = params.get('vue');
  const contactId = params.get('contact');
  const onlyRenewals = params.has('echeances');
  const { readOverview, refreshDossier } = useTrainerWorkspace();
  const [contact, setContact] = useState(null);
  const [contactError, setContactError] = useState('');
  useEffect(() => {
    let live = true;
    setContact(null); setContactError('');
    if (contactId) getMyTrainerOrganizations().then(list => {
      if (!live) return;
      const match = list.find(row => row.id === contactId);
      setContact(match);
      if (!match) setContactError('Ce contact ne figure plus dans ton carnet.');
    }).catch(() => { if (live) setContactError('Impossible de vérifier le destinataire.'); });
    return () => { live = false; };
  }, [contactId]);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [form, setForm] = useState(() => view === 'partager' ? {mode:'share'} : params.has('ajouter') ? {mode:'new'} : null);
  const [history, setHistory] = useState(null);
  const [revision, reload] = useState(0);
  const refresh = useCallback(() => reload((n) => n + 1), []);
  useEffect(() => {
    let live = true;
    readOverview()
      .then((v) => {
        if (live) {
          setData(v);
          if (revision) refreshDossier(true);
          setError('');
        }
      })
      .catch((e) => {
        if (live) { setData(null); setError(e.message); }
      });
    return () => {
      live = false;
    };
  }, [revision, readOverview, refreshDossier]);
  function cancelForm() {
    setForm(null);
    if (view === 'partager') setParams({vue:'partages'}, {replace:true});
    else if (params.has('ajouter')) setParams({}, {replace:true});
  }
  function done(message) {
    const activeForm = document.querySelector(".dos form");
    if (activeForm) savedTrainerDraft(activeForm);
    cancelForm();
    setHistory(null);
    setNotice(message);
    refresh();
  }
  function recipients(doc) {
    return data.shares.filter(
      (s) => s.state === 'active' && s.docs.includes(doc?.id),
    );
  }
  async function inspect(doc) {
    try {
      setHistory({ id: doc.id, rows: await call('history', { doc: doc.id }) });
    } catch (err) {
      setError(err.message);
    }
  }
  async function remove(doc) {
    if (
      !window.confirm(
        'Supprimer définitivement cette pièce et toutes ses versions du dossier ? Tous les accès futurs à cette pièce seront retirés. Les copies déjà téléchargées restent chez les destinataires.',
      )
    )
      return;
    try {
      await call('delete', { doc: doc.id, previous: doc.version_id });
      done('Document supprimé.');
    } catch (err) {
      setError(err.message);
    }
  }
  const shares = (data?.shares || []).filter(share => !contactId || (contact?.id === contactId &&
    ((contact.organization_id && share.org_id === contact.organization_id) ||
     (contact.email && share.email?.toLowerCase() === contact.email.toLowerCase()))));
  const documents = (data?.documents || []).filter(doc => !onlyRenewals || needsRenewal(doc));
  return (
    <article className="dos">
      <div className="tn-title"><h1>{view === 'partager' ? 'Partager mes documents' : view === 'partages' ? 'Mes partages' : 'Mon dossier professionnel'}</h1>
      <ActivityHelp title={view ? 'Autorisations de partage' : 'Échéances des documents'}>{view ? 'Choisis les pièces et le destinataire. Tu peux ensuite modifier la durée ou révoquer cet accès.' : 'Une pièce est à renouveler pendant les 30 jours qui précèdent son échéance et après son expiration.'}</ActivityHelp></div>
      {error && (
        <div role="alert">
          {error} <button onClick={refresh}>Actualiser la liste</button>
        </div>
      )}
      {error.includes('Second facteur requis') && (
        <AccountFactor onVerified={refresh} />
      )}
      {notice && <p role="status">{notice}</p>}
      {!data && !error && <p role="status">Chargement du dossier…</p>}
      {data &&
        (form?.mode === 'share' ? (
          data.documents.length ? <Sharing
            data={data}
            finish={() =>
              done('Partage activé. Invitation enregistrée pour envoi.')
            }
            cancel={cancelForm}
          /> : <p>Dépose d’abord une pièce pour la partager. <Link to="/formateur/dossier?ajouter=1">Ajouter un document</Link></p>
        ) : form && form.mode !== 'edit' && !data.agreement?.accepted_at ? (
          <DossierAgreement
            agreement={data.agreement}
            onAccepted={(agreement) => setData((current) => ({ ...current, agreement }))}
            cancel={cancelForm}
          />
        ) : form ? (
          <DocumentForm
            mode={form.mode}
            doc={form.doc}
            recipients={recipients(form.doc)}
            finish={done}
            cancel={cancelForm}
          />
        ) : (
          <>
            {view !== 'partages' && <>
            {data.agreement?.accepted_at && (
              <DossierAgreement agreement={data.agreement} />
            )}
            {data.reminders.length > 0 && (
              <section>
                <h2>Rappels d’échéance</h2>
                <ul>
                  {data.reminders.map((r) => (
                    <li key={r.version_id + r.days_before + r.expiry}>
                      {r.title} · échéance le {fmt(r.expiry)} · rappel J−
                      {r.days_before}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section>
              <header>
                <h2>Mes documents</h2>
                <button
                  onClick={() => {
                    setNotice('');
                    setForm({ mode: 'new' });
                  }}
                >
                  Déposer un document
                </button>
              </header>
              {!data.documents.length && (
                <p>
                  Vous pouvez conserver ici les pièces de votre choix. Chaque
                  dépôt est privé.
                </p>
              )}
              {onlyRenewals && <p>Documents à renouveler · <Link to="/formateur/dossier">Afficher tous les documents</Link></p>}
              <ul className="dos-list">
                {documents.map((d) => (
                  <li key={d.id}>
                    <small>{kinds[d.kind]}</small>
                    <h3>{d.title}</h3>
                    <p>
                      {expiry(d)} ·{' '}
                      {recipients(d).length
                        ? 'Partagé avec ' +
                          recipients(d)
                            .map((s) => s.label)
                            .join(', ')
                        : 'Privé'}
                    </p>
                    <details>
                      <summary>Gérer le document</summary>
                      {d.issued && <p>Émis le {fmt(d.issued)}</p>}
                      {d.note && <p>Note personnelle · {d.note}</p>}
                      <Files docs={[d]} />
                      <div className="dos-actions">
                        <button
                          onClick={() => setForm({ mode: 'edit', doc: d })}
                        >
                          Modifier les informations
                        </button>
                        <button
                          onClick={() => setForm({ mode: 'replace', doc: d })}
                        >
                          Remplacer ce document
                        </button>
                        <button onClick={() => inspect(d)}>
                          Historique privé
                        </button>
                        <button onClick={() => remove(d)}>Supprimer</button>
                      </div>
                      {history?.id === d.id &&
                        (history.rows.length ? (
                          <Files
                            docs={history.rows.map((v) => ({ ...v, id: d.id }))}
                          />
                        ) : (
                          <p>Aucune ancienne version.</p>
                        ))}
                    </details>
                  </li>
                ))}
              </ul>
            </section>
            <div className="dos-actions"><button disabled={!data.documents.length} onClick={() => setParams({vue:'partager'})}>Nouveau partage</button>
              <Link to="/formateur/dossier?vue=partages">Gérer mes partages</Link></div>
            </>}
            {view === 'partages' && <section>
              <header><h2>{contact?.organization_name || 'Organismes destinataires'}</h2><Link to="/formateur/dossier?vue=partager">Nouveau partage</Link></header>
              {contactError && <p role="alert">{contactError}</p>}
              {contactId && <Link to="/formateur/dossier?vue=partages">Voir tous les destinataires</Link>}
              {!shares.length && <p>Aucun destinataire.</p>}
              <ul className="dos-list">
                {shares.map((s) => (
                  <AccessRow
                    key={s.id + (s.ends || '') + s.state}
                    share={s}
                    documents={data.documents}
                    done={done}
                  />
                ))}
              </ul>
            </section>}
          </>
        ))}
    </article>
  );
}
