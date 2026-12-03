import { enabled } from './client';

export function canViewOrganizationDossiers(role) {
  return enabled && ['owner', 'admin', 'manager'].includes(role);
}

export function receivedDossiersPath(organizationId, trainerId) {
  const query = new URLSearchParams();
  if (trainerId) query.set('formateur', trainerId);
  if (organizationId) query.set('org', organizationId);
  return '/dossiers-recus' + (query.size ? '?' + query.toString() : '');
}
