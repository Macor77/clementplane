export const enabled = import.meta.env.VITE_DOSSIER_ENABLED === 'true';
const endpoint = import.meta.env.VITE_DOSSIER_API;
export const kinds = {
  cv: 'CV',
  nda: 'Justificatif de déclaration d’activité — NDA',
  sirene: 'Avis de situation Sirene',
  rc: 'Attestation RC professionnelle',
  urssaf: 'Attestation de vigilance URSSAF',
  habilitation: 'Certification ou habilitation de formateur',
  diplome: 'Diplôme',
  qualiopi: 'Certificat Qualiopi',
  autre: 'Autre document',
};
export function day(offset = 0) {
  const now = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Paris',
  }).format(new Date());
  const date = new Date(now + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
export function fmt(value) {
  return value ? value.slice(0, 10).split('-').reverse().join('/') : '';
}
export function needsRenewal(doc) {
  return doc.expiry_mode !== 'none' && Boolean(doc.expiry) && doc.expiry <= day(30);
}
export function expiry(doc) {
  if (doc.expiry_mode === 'none') return 'Sans expiration déclarée';
  if (!doc.expiry) return 'Échéance à renseigner';
  const status =
    doc.expiry < day()
      ? 'Expiré'
      : needsRenewal(doc)
        ? 'Expiration prochaine'
        : 'Échéance';
  return status + ' · ' + fmt(doc.expiry);
}
export class CompatibleCopyOffered extends Error {}
export class CompatibleCopyRefused extends Error {}

export class UploadUnconfirmedError extends Error {
  constructor(reason) {
    super(reason + ' Réessayez le même dépôt ou revenez au dossier pour vérifier.');
  }
}

export async function call(action, data = {}, guest = false) {
  if (!enabled || !endpoint) throw Error('Dossier indisponible.');
  const url = new URL(endpoint);
  if (
    url.protocol !== 'https:' &&
    !['127.0.0.1', 'localhost'].includes(url.hostname)
  )
    throw Error('Service indisponible.');
  const headers = { 'Content-Type': 'application/json' };
  if (!guest) {
    const { supabase } = await import('../lib/supabaseClient');
    const {
      data: { session },
    } = await supabase.auth.getSession();
    if (!session) throw Error('Reconnectez-vous à Clementplane.');
    headers.Authorization = 'Bearer ' + session.access_token;
  }
  const preparingCopy = action === 'prepare-compatible-copy';
  if (preparingCopy && (!data.source_file || 'file' in data))
    throw Error('Sélectionnez le PDF original pour préparer la copie.');
  let res;
  try {
    res = await fetch(url.origin + '/v1/' + (preparingCopy ? 'upload' : action), {
      method: 'POST',
      cache: 'no-store',
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      headers,
      body: JSON.stringify(preparingCopy ? { ...data, intent: action } : data),
    });
  } catch {
    if (action === 'upload')
      throw new UploadUnconfirmedError('Connexion interrompue avant la confirmation.');
    throw Error(
      'Connexion interrompue. Réessayez en gardant cette page ouverte.',
    );
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    if (action === 'upload') {
      // The service uses the same detail for a rejected file and an unavailable check.
      const scanResult = body?.detail === 'Fichier refusé ou contrôle indisponible.';
      if (res.status === 422 && scanResult)
        throw Error('Le contrôle a refusé ce fichier. À partir d’un original de confiance, choisissez un PDF simple ou une copie numérisée au format JPEG ou PNG.');
      if (res.status === 422 && body?.compatible_copy === true)
        throw new CompatibleCopyOffered('La structure du PDF original n’a pas pu être validée.');
      if (res.status === 503 && (scanResult || body?.detail === 'Contrôle du fichier indisponible. Réessayez.'))
        throw Error('Le contrôle du fichier est temporairement indisponible. Gardez cette page ouverte et réessayez dans quelques minutes.');
      if (res.status === 408 || res.status >= 500)
        throw new UploadUnconfirmedError('Le serveur n’a pas confirmé l’enregistrement.');
    }
    if (preparingCopy && res.status === 422)
      throw new CompatibleCopyRefused(typeof body?.detail === 'string' ? body.detail : 'Ce PDF ne permet pas de créer une copie compatible.');
    throw Error(
      typeof body?.detail === 'string' && body.detail.length > 12
        ? body.detail
        : res.status === 429
          ? 'Trop de demandes. Réessayez ultérieurement.'
          : 'Accès indisponible ou expiré.',
    );
  }
  if (preparingCopy) {
    const copy = await res.json().catch(() => null);
    const maxLength = 4 * Math.ceil((5 * 1024 * 1024) / 3);
    if (typeof copy?.file !== 'string' || !copy.file.startsWith('JVBERi0') || copy.file.length > maxLength ||
        typeof copy.preview !== 'string' || !copy.preview.startsWith('/9j/') || copy.preview.length > maxLength ||
        !Number.isInteger(copy.pages) || copy.pages < 1 || copy.pages > 100)
      throw Error('La copie ou son aperçu est incomplet. Relancez sa création.');
    return { file: copy.file, preview: copy.preview, pages: copy.pages };
  }
  if (action === 'upload') {
    const receipt = await res.json().catch(() => null);
    if (!receipt?.id || receipt.id !== data.doc)
      throw new UploadUnconfirmedError('La confirmation du dépôt est incomplète.');
    return receipt;
  }
  return ['file', 'guest-file'].includes(action)
    ? {
        blob: await res.blob(),
        pages: Number(res.headers.get('X-Document-Pages')) || 1,
      }
    : res.json();
}
export function encodeFile(file) {
  if (!file || !file.size || file.size > 5 * 1024 * 1024)
    throw Error('Choisissez un PDF, JPEG ou PNG de 5 Mio maximum.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result.split(',')[1]);
    reader.onerror = () =>
      reject(Error('Fichier illisible. Sélectionnez-le à nouveau.'));
    reader.readAsDataURL(file);
  });
}
