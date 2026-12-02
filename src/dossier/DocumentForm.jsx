import { useState } from 'react';
import {
  call, CompatibleCopyOffered, CompatibleCopyRefused, encodeFile, kinds, UploadUnconfirmedError,
} from './client';

export default function DocumentForm({
  mode,
  doc,
  recipients,
  finish,
  cancel,
}) {
  const [draft, setDraft] = useState(() => ({
    kind: doc?.kind || 'cv',
    title: doc?.title || 'CV',
    issued: doc?.issued || '',
    expiry: doc?.expiry || '',
    expiry_mode: doc?.expiry_mode || 'unknown',
    note: doc?.note || '',
  }));
  const [ids] = useState(() => ({
    doc: doc?.id || crypto.randomUUID(),
    request: crypto.randomUUID(),
  }));
  const [file, setFile] = useState(null);
  const [notify, setNotify] = useState(false);
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(false);
  const [copyOffered, setCopyOffered] = useState(false);
  const [copy, setCopy] = useState(null);
  const [previewReady, setPreviewReady] = useState(false);
  const [pendingUpload, setPendingUpload] = useState(null);
  const [error, setError] = useState('');
  const set = (key, value) => setDraft((old) => ({ ...old, [key]: value }));
  function discardCopy() {
    setCopy(null);
    setPreviewReady(false);
  }
  function chooseFile(event) {
    const { name, files, form } = event.currentTarget;
    const otherPicker = name === 'documentFile' ? 'photoFile' : 'documentFile';
    form.elements.namedItem(otherPicker).value = '';
    setFile(files.item(0));
    setCopyOffered(false);
    discardCopy();
    setError('');
  }
  function documentFields() {
    return {
      ...draft,
      ...ids,
      expiry: draft.expiry_mode === 'dated' ? draft.expiry : null,
      previous: doc?.version_id,
    };
  }
  async function prepareCopy() {
    if (busy || !copyOffered || pendingUpload) return;
    setBusy(true);
    setError('');
    try {
      const prepared = await call('prepare-compatible-copy', {
        ...documentFields(),
        source_file: await encodeFile(file),
      });
      setCopy(prepared);
      setPreviewReady(false);
    } catch (err) {
      if (err instanceof CompatibleCopyRefused) setCopyOffered(false);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  async function save(e, confirmedCopy = false) {
    e.preventDefault();
    if (busy) return;
    if (copyOffered && !pendingUpload && !(confirmedCopy && previewReady)) return;
    setBusy(true);
    setError('');
    let upload = pendingUpload;
    try {
      let status;
      if (mode === 'edit') await call('edit', documentFields());
      else {
        upload ??= {
          ...documentFields(),
          file: copy?.file ?? await encodeFile(file),
          recipients: recipients.map((r) => r.id),
          notify: notify ? selected : [],
        };
        status = await call('upload', upload);
      }
      finish(
        status?.notifications_limited
          ? 'Document remplacé. La limite d’envoi a été atteinte pour ' +
              status.notifications_limited +
              ' destinataire(s).'
          : upload?.notify.length && status?.notifications_limited == null
            ? 'Document enregistré. L’envoi des notifications choisies reste à vérifier.'
            : 'Document enregistré.',
      );
    } catch (err) {
      if (err instanceof UploadUnconfirmedError) setPendingUpload(upload);
      if (err instanceof CompatibleCopyOffered && !copy && !pendingUpload) setCopyOffered(true);
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form onSubmit={save}>
      <h2>
        {mode === 'edit'
          ? 'Modifier les informations'
          : mode === 'replace'
            ? 'Remplacer ce document'
            : 'Déposer un document'}
      </h2>
      {mode === 'new' && <p>Ce dépôt est privé. Vous choisirez ensuite les pièces et les destinataires à partager. <a href="/confidentialite" target="_blank" rel="noopener noreferrer">Utilisation de vos données</a></p>}
      <fieldset disabled={busy || Boolean(pendingUpload)}>
        {mode !== 'edit' && (
          <>
            <label>
              Fichier PDF, JPEG ou PNG · 5 Mio maximum
              <input
                type="file"
                name="documentFile"
                accept="application/pdf,image/jpeg,image/png"
                onChange={chooseFile}
              />
            </label>
            <label className="dos-photo">
              Prendre une photo
              <input
                type="file"
                name="photoFile"
                accept="image/jpeg,image/png"
                capture="environment"
                onChange={chooseFile}
              />
            </label>
            {file && <small>Fichier choisi · {file.name}</small>}
          </>
        )}
        <label>
          Type
          <select
            value={draft.kind}
            onChange={(e) =>
              setDraft({
                ...draft,
                kind: e.target.value,
                title: kinds[e.target.value],
              })
            }
          >
            {Object.entries(kinds).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label>
          Intitulé
          <input
            required
            maxLength={140}
            value={draft.title}
            onChange={(e) => set('title', e.target.value)}
          />
        </label>
        <label>
          Date d’émission (facultative)
          <input
            type="date"
            value={draft.issued}
            onChange={(e) => set('issued', e.target.value)}
          />
        </label>
        <label>
          Échéance
          <select
            value={draft.expiry_mode}
            onChange={(e) => set('expiry_mode', e.target.value)}
          >
            <option value="unknown">À renseigner</option>
            <option value="none">Sans date d’expiration</option>
            <option value="dated">Date d’expiration</option>
          </select>
        </label>
        {draft.expiry_mode === 'dated' && (
          <label>
            Date d’expiration
            <input
              required
              type="date"
              value={draft.expiry}
              onChange={(e) => set('expiry', e.target.value)}
            />
          </label>
        )}
        <label>
          Note personnelle · visible uniquement par vous
          <textarea
            maxLength={2000}
            value={draft.note}
            onChange={(e) => set('note', e.target.value)}
          />
        </label>
        {mode === 'replace' && (
          <>
            <p>
              La nouvelle version sera accessible à{' '}
              {recipients.map((r) => r.label).join(', ') || 'vous uniquement'}.
              L’ancienne sera conservée 30 jours dans votre historique privé.
            </p>
            {recipients.length > 0 && (
              <label>
                <input
                  type="checkbox"
                  checked={notify}
                  onChange={(e) => setNotify(e.target.checked)}
                />{' '}
                Informer les OF concernés par e-mail
              </label>
            )}
            {notify &&
              recipients.map((r) => (
                <label key={r.id}>
                  <input
                    type="checkbox"
                    checked={selected.includes(r.id)}
                    onChange={(e) =>
                      setSelected(
                        e.target.checked
                          ? [...selected, r.id]
                          : selected.filter((id) => id !== r.id),
                      )
                    }
                  />
                  {r.label}
                </label>
              ))}
          </>
        )}
      </fieldset>
      {error && <p role="alert">{error}</p>}
      {copyOffered && !pendingUpload && (
        copy ? (
          <figure>
            <img className="dos-preview" src={'data:image/jpeg;base64,' + copy.preview}
              alt="Aperçu de la première page de la copie compatible"
              onLoad={() => setPreviewReady(true)}
              onError={() => {
                discardCopy();
                setError('L’aperçu est illisible. Relancez la création de la copie.');
              }}
            />
            <figcaption>Aperçu de la copie compatible · page 1 sur {copy.pages}.</figcaption>
          </figure>
        ) : (
          <p>Clementplane peut créer une copie de ce PDF s’il n’est pas signé. Votre fichier original reste intact. Vous pourrez vérifier un aperçu avant de choisir de l’enregistrer.</p>
        )
      )}
      <div className="dos-actions">
        {pendingUpload || !copyOffered ? (
          <button type="submit" disabled={busy}>
            {busy
              ? 'Enregistrement…'
              : pendingUpload
                ? 'Réessayer le même dépôt'
                : mode === 'replace'
                  ? 'Confirmer le remplacement'
                  : 'Enregistrer'}
          </button>
        ) : copy ? (
          <>
            <button
              type="button"
              disabled={busy || !previewReady}
              onClick={(e) => {
                if (e.currentTarget.form.reportValidity()) save(e, true);
              }}
            >
              {busy ? 'Enregistrement…'
                : mode === 'replace' ? 'Remplacer par cette copie' : 'Enregistrer cette copie'}
            </button>
            <button type="button" disabled={busy} onClick={() => {
              discardCopy();
              setError('');
            }}>
              Écarter la copie
            </button>
          </>
        ) : (
          <button type="button" disabled={busy} onClick={prepareCopy}>
            {busy ? 'Création de la copie…' : 'Créer une copie compatible'}
          </button>
        )}
        <button type="button" disabled={busy} onClick={pendingUpload ? () => finish('') : cancel}>
          {pendingUpload ? 'Revenir au dossier' : 'Annuler'}
        </button>
      </div>
    </form>
  );
}
