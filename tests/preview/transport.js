import fixtureImage from './recette-test.png?inline';
import { rpc, table, RecipeError } from './database';
import { dossierOrigin, now, recipeSession, state, supabaseOrigin } from './state';

const fixtureBytes = fixtureImage.split(',')[1];
const json = (data, status = 200) => Response.json(data, { status });
const rejected = detail => new RecipeError(detail);
const pick = (source, fields) => Object.fromEntries(fields.map(key => [key, source[key]]));

function dossier(action, input) {
  const overview = state.dossier;
  const document = overview.documents.find(row => row.id === input.doc);
  const partner = overview.partners.find(row => row.id === input.org);
  const share = overview.shares.find(row => row.id === input.share);
  const details = () => pick(input, ['kind', 'title', 'issued', 'expiry', 'expiry_mode', 'note']);
  switch (action) {
    case 'overview': return overview;
    case 'history': return state.versions.get(input.doc) || [];
    case 'file': {
      const knownVersion = document?.version_id === input.version ||
        state.versions.get(input.doc)?.some(row => row.version_id === input.version);
      if (!input.doc || !input.version || input.share || !knownVersion) throw rejected('Fichier fictif indisponible.');
      return new Response(Uint8Array.from(atob(fixtureBytes), char => char.charCodeAt(0)), {
        headers: { 'Content-Type': 'image/png', 'X-Document-Pages': '1' },
      });
    }
    case 'upload': {
      if (input.intent || input.file !== fixtureBytes) {
        throw rejected('Déposez uniquement le fichier de test proposé dans le panneau de recette.');
      }
      if (input.notify?.length) throw rejected('Désactivez les notifications pour simuler ce dépôt.');
      if (document && document.version_id !== input.previous) throw rejected('Rechargez la version actuelle avant de remplacer la pièce.');
      const current = { ...details(), id: input.doc, version_id: crypto.randomUUID(), created_at: now() };
      if (document) {
        state.versions.set(document.id, [document, ...(state.versions.get(document.id) || [])]);
        overview.documents.splice(overview.documents.indexOf(document), 1, current);
      } else {
        overview.documents.push(current);
      }
      return { id: current.id };
    }
    case 'edit':
      if (!document) throw rejected('Document fictif introuvable.');
      return Object.assign(document, details());
    case 'delete':
      if (!document) throw rejected('Document fictif introuvable.');
      overview.documents.splice(overview.documents.indexOf(document), 1);
      state.versions.delete(input.doc);
      for (const row of overview.shares) row.docs = row.docs.filter(id => id !== input.doc);
      return { id: input.doc };
    case 'share': {
      if (!partner) throw rejected('Les invitations externes sont indisponibles. Choisissez l’organisme fictif.');
      if (input.docs.some(id => !overview.documents.some(row => row.id === id))) throw rejected('Une pièce fictive est indisponible.');
      const row = { id: crypto.randomUUID(), org_id: partner.id, label: partner.name, docs: input.docs, ends: input.ends, state: 'active' };
      overview.shares.push(row);
      blockNotice('Partage simulé dans cet onglet. Aucun e-mail envoyé.');
      return row;
    }
    case 'renew':
      if (!share || share.state === 'revoked') throw rejected('Partage fictif indisponible.');
      return Object.assign(share, { ends: input.ends, state: 'active' });
    case 'revoke':
      if (!share) throw rejected('Partage fictif indisponible.');
      return Object.assign(share, { state: 'revoked' });
    default: throw new RecipeError();
  }
}

function auth(path, method, input) {
  if (path === '/auth/v1/user' && method === 'GET') return recipeSession.user;
  if (path === '/auth/v1/user' && method === 'PUT' &&
      input.data?.trainer_navigation_tour_v1 === true && Object.keys(input.data).length === 1 &&
      Object.keys(input).every(key => ['data', 'code_challenge', 'code_challenge_method'].includes(key))) {
    recipeSession.user.user_metadata.trainer_navigation_tour_v1 = true;
    return recipeSession.user;
  }
  if (path === '/auth/v1/logout' && method === 'POST') return new Response(null, { status: 204 });
  throw new RecipeError();
}

export async function recipeFetch(input, init) {
  try {
    const request = new Request(input, init);
    const url = new URL(request.url);
    const supportedOrigin = url.origin === supabaseOrigin || url.origin === dossierOrigin;
    if (!supportedOrigin) throw new RecipeError();
    const body = request.body ? await request.json() : {};
    let result;
    if (url.origin === dossierOrigin && /^\/v1\/[\w-]+$/.test(url.pathname) && request.method === 'POST' &&
        request.headers.get('authorization') === 'Bearer ' + recipeSession.access_token) {
      result = dossier(url.pathname.split('/').pop(), body);
    } else if (url.origin === supabaseOrigin) {
      const name = url.pathname.split('/').pop();
      if (url.pathname.startsWith('/auth/v1/')) result = auth(url.pathname, request.method, body);
      else if (url.pathname.startsWith('/rest/v1/rpc/')) result = rpc(name, body, url.searchParams);
      else if (url.pathname.startsWith('/rest/v1/')) result = table(name, request, url.searchParams, body);
      else throw new RecipeError();
    } else {
      throw new RecipeError();
    }
    if (result instanceof Response) return result;
    return json(result);
  } catch (error) {
    const failure = error instanceof RecipeError ? error : new RecipeError();
    if (failure.code === 'RECETTE_INDISPONIBLE') blockNotice(failure.message);
    return json({ message: failure.message, detail: failure.message, code: failure.code }, failure.status);
  }
}

export function blockNotice(message) {
  const notice = document.getElementById('recipe-notice');
  if (notice) notice.textContent = message;
}

export function installRecipeGuard() {
  // All API requests resolve inside the page, including Dossier's direct calls.
  window.fetch = recipeFetch;
  const allowedNavigation = value => {
    const url = new URL(value, window.location.href);
    return url.origin === window.location.origin && ['http:', 'https:', 'blob:'].includes(url.protocol);
  };
  const alert = () => blockNotice('Lien externe bloqué dans cette recette isolée.');
  const guard = event => {
    const anchor = event.target instanceof Element && event.target.closest('a[href],a[data-recipe-external]');
    if (!anchor || (!anchor.hasAttribute('data-recipe-external') && allowedNavigation(anchor.href))) return;
    event.preventDefault();
    event.stopPropagation();
    alert();
  };
  document.addEventListener('click', guard, true);
  document.addEventListener('auxclick', guard, true);
  // Remove external URLs from native actions such as the browser's link context menu.
  const neutralize = anchor => {
    if (anchor.hasAttribute('href') && !allowedNavigation(anchor.href)) {
      anchor.setAttribute('data-recipe-external', '');
      anchor.setAttribute('aria-disabled', 'true');
      anchor.removeAttribute('href');
    }
  };
  const neutralizeLinks = element => {
    if (!(element instanceof Element)) return;
    if (element.matches('a[href]')) neutralize(element);
    element.querySelectorAll('a[href]').forEach(neutralize);
  };
  neutralizeLinks(document.body);
  new MutationObserver(records => {
    for (const record of records) {
      if (record.type === 'attributes' && record.target.matches('a[href]')) neutralize(record.target);
      record.addedNodes.forEach(neutralizeLinks);
    }
  }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['href'] });

  const open = window.open.bind(window);
  window.open = (url, ...args) => {
    if (url && allowedNavigation(url)) return open(url, ...args);
    alert();
    return null;
  };
}
