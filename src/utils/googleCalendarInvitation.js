export const hasCalendarMission = missions => missions.some(mission => ['accepte','affecte'].includes(mission.status));
export const canInviteGoogle = status => status?.mode !== 'disabled' && status?.status === 'disconnected';
export function shouldInviteGoogle(status, missions, dismissed) {
  return !dismissed && canInviteGoogle(status) && hasCalendarMission(missions);
}
