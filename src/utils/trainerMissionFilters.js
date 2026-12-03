export const emptyMissionFilters = { q:'', organization:'', status:'', formation:'', origin:'', from:'', until:'' };
export const organizationName = m => (m.organization_name || m.order_giver || '').trim();
const fold = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLocaleLowerCase('fr');
export function matchesContact(mission, contact) {
  if (!contact) return false;
  if (mission.organization_id && contact.organization_id) return mission.organization_id === contact.organization_id;
  return !!organizationName(mission) && fold(organizationName(mission)) === fold(contact.organization_name);
}
export function matchesMission(mission, filters) {
  const name = organizationName(mission);
  if (filters.organization && name !== filters.organization) return false;
  if (filters.origin && mission.origin !== filters.origin) return false;
  if (filters.status && mission.status !== filters.status) return false;
  if (filters.formation && mission.formation !== filters.formation) return false;
  if ((filters.from || filters.until) && !(mission.dates || []).some(({date}) => date && (!filters.from || date >= filters.from) && (!filters.until || date <= filters.until))) return false;
  const text = [mission.mission_title, mission.formation, name, mission.client, mission.client_final, mission.location, mission.city].join(' ');
  return fold(text).includes(fold(filters.q));
}
