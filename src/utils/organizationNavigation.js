export const organizationNavigationItems = [
  { to: '/agenda', label: 'Agenda', icon: '▦', section: 'agenda' },
  { to: '/listing', label: 'Formateurs', icon: '♙', section: 'trainers' },
  { to: '/configuration/profil', label: 'Configuration', icon: '⚙', section: 'configuration' },
];

export const organizationHelpItem = {
  to: '/aide/decouvrir', label: 'Aide et ressources', icon: '?', section: 'help',
};

export function organizationSection(pathname) {
  if (/^\/(?:agenda|planning|missions)(?:\/|$)/.test(pathname)) return 'agenda';
  if (/^\/(?:listing|formateurs|formateur\/(?:new|view|edit)|dossiers-recus|carte)(?:\/|$)/.test(pathname)) return 'trainers';
  if (/^\/(?:configuration|parametres)(?:\/|$)/.test(pathname)) return 'configuration';
  if (/^\/(?:aide|decouvrir)(?:\/|$)/.test(pathname)) return 'help';
  return null;
}
