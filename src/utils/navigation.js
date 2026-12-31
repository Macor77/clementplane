// Explicit OF destinations are independent of an individual tab's remembered space.
// This selects the UI only: RequireOrganization and server permissions still apply.
export function isOrganizationPath(pathname) {
  return /^\/(?:missions(?:\/(?:edit\/)?[^/]+)?|listing|dossiers-recus|formateur\/(?:new|(?:view|edit)\/[^/]+)|formateurs\/(?:recherche|import)|agenda|configuration(?:\/(?:profil|organisme|parametres))?|aide(?:\/(?:decouvrir|contact))?|planning|carte|parametres|decouvrir)\/?$/.test(pathname);
}

// Only dossier links address a particular OF. An explicit, unknown org must
// never fall back to the currently selected organization.
export function dossierOrganizationFromLocation(pathname, search) {
  if (!/^\/(?:dossiers-recus|formateur\/view\/[^/]+)\/?$/.test(pathname)) return null;
  return new URLSearchParams(search).get('org');
}
