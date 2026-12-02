import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/supabaseClient', () => ({
  supabase: { auth: { getSession: async () => ({ data: { session: { access_token: 'fictional' } } }) } },
}));

describe('confirmation d’un dépôt', () => {
  const draft = { doc: 'document-fictif', request: 'version-fictive' };
  let call;
  let UploadUnconfirmedError;
  let CompatibleCopyOffered;
  let CompatibleCopyRefused;
  let fetch;

  beforeAll(async () => {
    vi.stubEnv('VITE_DOSSIER_ENABLED', 'true');
    vi.stubEnv('VITE_DOSSIER_API', 'https://dossier.example.invalid');
    ({ call, UploadUnconfirmedError, CompatibleCopyOffered, CompatibleCopyRefused } = await import('./client'));
  });
  beforeEach(() => {
    fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([
    [200, '{"id":"autre-document"}'],
    [200, '{"id":'],
    [502, ''],
    [408, ''],
  ])('demande une vérification pour la réponse %i %s', async (status, body) => {
    fetch.mockResolvedValue(new Response(body, { status }));
    await expect(call('upload', draft)).rejects.toBeInstanceOf(UploadUnconfirmedError);
  });

  it('transmet le refus explicite pour permettre une correction', async () => {
    fetch.mockResolvedValue(Response.json({ detail: 'Le fichier a été refusé.' }, { status: 422 }));
    const error = await call('upload', draft).catch((reason) => reason);
    expect(error.message).toBe('Le fichier a été refusé.');
    expect(error).not.toBeInstanceOf(UploadUnconfirmedError);
  });

  it.each([
    [422, 'Fichier refusé ou contrôle indisponible.', 'Le contrôle a refusé ce fichier.'],
    [503, 'Fichier refusé ou contrôle indisponible.', 'Le contrôle du fichier est temporairement indisponible.'],
    [503, 'Contrôle du fichier indisponible. Réessayez.', 'Le contrôle du fichier est temporairement indisponible.'],
  ])('distingue le refus et la panne de contrôle (%i, %s)', async (status, detail, message) => {
    fetch.mockResolvedValue(Response.json({ detail }, { status }));
    const error = await call('upload', draft).catch((reason) => reason);
    expect(error.message).toContain(message);
    expect(error).not.toBeInstanceOf(UploadUnconfirmedError);
  });

  it('conserve la reprise du même dépôt si le serveur ne précise pas où il a échoué', async () => {
    fetch.mockResolvedValue(Response.json({ detail: 'Service temporairement indisponible.' }, { status: 503 }));
    await expect(call('upload', draft)).rejects.toBeInstanceOf(UploadUnconfirmedError);
  });

  it.each([
    [422, true, true], [422, undefined, false], [422, 'true', false], [503, true, false],
  ])('reconnaît la capacité de copie seulement sur un refus explicite (%i, %s)', async (status, capability, offered) => {
    fetch.mockResolvedValue(Response.json({ detail: 'Structure PDF refusée.', compatible_copy: capability }, { status }));
    const error = await call('upload', draft).catch((reason) => reason);
    expect(error instanceof CompatibleCopyOffered).toBe(offered);
  });

  it('prépare sur la route commune avec un champ source distinct du fichier de dépôt', async () => {
    const copy = { file: 'JVBERi0xLjY=', preview: '/9j/2Q==', pages: 2 };
    fetch.mockResolvedValue(Response.json(copy));
    const input = { ...draft, source_file: 'c291cmNl' };
    await expect(call('prepare-compatible-copy', input)).resolves.toEqual(copy);
    const [url, options] = fetch.mock.calls[0];
    expect(url).toBe('https://dossier.example.invalid/v1/upload');
    expect(JSON.parse(options.body)).toEqual({ ...input, intent: 'prepare-compatible-copy' });
    await expect(call('prepare-compatible-copy', { ...input, file: copy.file })).rejects.toThrow(/PDF original/);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('une ancienne API ou un aperçu incomplet ne peuvent pas confirmer une préparation', async () => {
    const input = { ...draft, source_file: 'c291cmNl' };
    fetch.mockResolvedValueOnce(Response.json({ id: draft.doc }));
    await expect(call('prepare-compatible-copy', input)).rejects.toThrow(/incomplet/);
    fetch.mockResolvedValueOnce(Response.json({ detail: 'PDF signé. Conservez l’original.' }, { status: 422 }));
    await expect(call('prepare-compatible-copy', input)).rejects.toBeInstanceOf(CompatibleCopyRefused);
    fetch.mockRejectedValueOnce(new Error('offline'));
    const networkError = await call('prepare-compatible-copy', input).catch((reason) => reason);
    expect(networkError.message).toMatch(/Connexion interrompue/);
    expect(networkError).not.toBeInstanceOf(UploadUnconfirmedError);
    expect(networkError).not.toBeInstanceOf(CompatibleCopyOffered);
  });

  it('conserve le nombre de notifications limitées dans la confirmation', async () => {
    const receipt = { id: draft.doc, notifications_limited: 2 };
    fetch.mockResolvedValue(Response.json(receipt));
    await expect(call('upload', draft)).resolves.toEqual(receipt);
  });
});
