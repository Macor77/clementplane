import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import TrainerDirectoryTabs from '../components/listing/TrainerDirectoryTabs';
import AccountFactor from './AccountFactor';
import Files from './Files';
import { call, fmt } from './client';
import { canViewOrganizationDossiers, receivedDossiersPath } from './organizationNavigation';
import './dossier.css';

function ShareContents({ org, share, refresh }) {
  const [documents, setDocuments] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let current = true;
    call('contents', { org, share })
      .then((rows) => { if (current) setDocuments(rows); })
      .catch((e) => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [org, share]);
  if (error) return (
    <>
      <p role="alert">{error}</p>
      {error.includes('Second facteur requis') && <AccountFactor onVerified={refresh} />}
    </>
  );
  if (!documents) return <p role="status">Chargement des documents…</p>;
  return <Files docs={documents} access={{ org, share }} />;
}

function ShareList({ shares, org, refresh, showTrainer }) {
  const [selectedShare, setSelectedShare] = useState(null);
  return (
    <ul className="dos-list">
      {shares.map((share) => (
        <li key={share.id}>
          {showTrainer && <strong>{share.trainer}</strong>}
          <small>
            {share.count} {Number(share.count) === 1 ? 'pièce' : 'pièces'} ·{' '}
            {share.ends ? 'jusqu’au ' + fmt(share.ends) : 'sans échéance'}
          </small>
          <button aria-expanded={selectedShare === share.id} onClick={() => setSelectedShare(selectedShare === share.id ? null : share.id)}>
            {selectedShare === share.id ? 'Masquer les documents' : 'Voir les documents'}
          </button>
          {selectedShare === share.id && <ShareContents org={org} share={share.id} refresh={refresh} />}
        </li>
      ))}
    </ul>
  );
}

function TrainerDocuments({ shares, org }) {
  const documents = [];
  const sharesByVersion = new Map();
  for (const share of shares) {
    for (const document of share.documents) {
      if (!sharesByVersion.has(document.version_id)) {
        documents.push(document);
        sharesByVersion.set(document.version_id, share.id);
      }
    }
  }
  documents.sort((a, b) => a.title.localeCompare(b.title, 'fr'));
  return documents.length
    ? <Files docs={documents} access={{ org }} sharesByVersion={sharesByVersion} />
    : <p>Aucun document de ce formateur n’est actuellement partagé avec votre organisme.</p>;
}

function OrgInbox({ org, trainerId }) {
  const [shares, setShares] = useState(null);
  const [error, setError] = useState('');
  const [revision, setRevision] = useState(0);
  const filtered = trainerId !== null;

  useEffect(() => {
    let current = true;
    const params = trainerId === null ? { org } : { org, trainer_id: trainerId };
    call('inbox', params)
      .then((rows) => {
        if (!current) return;
        if (trainerId === null) {
          setShares(rows);
          return;
        }
        // A service being updated may still return the old, unfiltered inbox.
        // Never associate a share with a profile by name or array position.
        const matched = rows.filter((s) => s.trainer_id === trainerId);
        if (!matched.length && rows.some((s) => !Object.hasOwn(s, 'trainer_id'))) {
          setError('Les documents de cette fiche sont temporairement indisponibles. Retrouvez vos partages dans « Dossiers reçus ».');
          return;
        }
        setShares(matched);
      })
      .catch((e) => { if (current) setError(e.message); });
    return () => { current = false; };
  }, [org, trainerId, revision]);

  function refresh() {
    setError('');
    setShares(null);
    setRevision((n) => n + 1);
  }

  return (
    <article className="dos">
      <h1>{filtered ? 'Documents partagés' : 'Dossiers reçus'}</h1>
      {filtered ? (
        <nav className="dos-actions" aria-label="Navigation du dossier">
          {trainerId && <Link to={'/formateur/view/' + encodeURIComponent(trainerId) + '?org=' + encodeURIComponent(org)}>Fiche du formateur</Link>}
          <Link to={receivedDossiersPath(org)}>Dossiers reçus</Link>
        </nav>
      ) : <TrainerDirectoryTabs />}
      {error && <>
        <p role="alert">{error}</p>
        {error.includes('Second facteur requis')
          ? <AccountFactor onVerified={refresh} />
          : <button onClick={refresh}>Réessayer</button>}
      </>}
      {!error && shares === null && <p role="status">Chargement des documents partagés…</p>}
      {shares && <>
        {filtered && shares.length > 0 && <h2>{shares[0].trainer}</h2>}
        {filtered && shares.every((share) => Array.isArray(share.documents)) ? (
          <TrainerDocuments shares={shares} org={org} />
        ) : shares.length ? (
          <ShareList shares={shares} org={org} refresh={refresh} showTrainer={!filtered} />
        ) : (
          <p>Aucun dossier partagé avec votre organisme.</p>
        )}
      </>}
    </article>
  );
}

export default function OrganizationDossiers() {
  const { currentOrganization, organizationRole } = useAuth();
  const [query] = useSearchParams();
  if (!currentOrganization || !canViewOrganizationDossiers(organizationRole)) return <p>Accès indisponible.</p>;
  const trainerId = query.get('formateur');
  return <OrgInbox key={JSON.stringify([currentOrganization.id, trainerId])} org={currentOrganization.id} trainerId={trainerId} />;
}
