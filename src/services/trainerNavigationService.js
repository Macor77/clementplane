import { supabase } from '../lib/supabaseClient';
import { readAllRows } from './readAllRows';
import { getPersonalMissions } from './personalMissionService';
import { getMyPendingMissionChange } from './trainerProposalService';
import { personalMissionToAgenda } from '../utils/personalMissions';

async function revalidations(proposals) {
  const eligible = proposals.filter(row => ['accepte', 'affecte'].includes(row.status));
  if (!eligible.length) return [];
  try {
    return await readAllRows(() => supabase.rpc('get_my_navigation_revalidations').order('mission_id'));
  } catch (error) {
    // Ancien backend pendant une livraison progressive. Les autres erreurs restent visibles.
    if (!['PGRST202','42883'].includes(error?.code)) throw error;
    const pending = [];
    for (const row of eligible) {
      const change = await getMyPendingMissionChange(row.mission_id);
      if (change?.response_status === 'pending') pending.push({ ...change, mission_id: row.mission_id });
    }
    return pending;
  }
}

export async function loadOrganizationAgenda() {
  const rows = await readAllRows(() => supabase.rpc('get_my_mission_proposals').order('mission_formateur_id'));
  const changes = new Map((await revalidations(rows)).map(row => [row.mission_id, row]));
  return rows.map(row => ({ ...row, origin: 'organization', pending_change: changes.get(row.mission_id) || null }))
    .sort((a,b) => (b.proposed_at || '').localeCompare(a.proposed_at || ''));
}
export async function loadPersonalAgenda() {
  return (await getPersonalMissions()).map(personalMissionToAgenda);
}
