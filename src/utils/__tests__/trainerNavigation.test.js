import { describe, expect, it } from 'vitest';
import { needsProposalResponse, proposalActionKey, sessionIdentity } from '../trainerNavigation';
import { emptyMissionFilters, matchesContact, matchesMission } from '../trainerMissionFilters';

describe('Actions du formateur', () => {
  const now = Date.parse('2026-12-03T17:00:00Z');
  it('n’invite à répondre que si le serveur accepte encore une réponse', () => {
    const row = {status:'proposition_envoyee', mission_formateur_id:'a', expires_at:'2026-12-03T18:00:00Z'};
    expect(needsProposalResponse(row, now)).toBe(true);
    for (const expiry of [null, '2026-12-03T16:59:00Z','2026-12-03T17:00:00Z']) expect(needsProposalResponse({...row,expires_at:expiry}, now)).toBe(false);
    expect(needsProposalResponse({...row,status:'affecte',pending_change:{response_status:'pending'}},now)).toBe(true);
    expect(needsProposalResponse({...row,status:'accepte'},now)).toBe(false);
    expect(proposalActionKey({...row,proposed_at:'jour2'})).not.toBe(proposalActionKey({...row,proposed_at:'jour1'}));
  });
  it('conserve la fermeture au rafraîchissement du jeton et distingue une reconnexion', () => {
    const session = (id, exp) => ({access_token:'test.' + btoa(JSON.stringify({session_id:id,exp})) + '.test'});
    expect(sessionIdentity(session('a',1))).toEqual(sessionIdentity(session('a',3)));
    expect(sessionIdentity(session('b',1))).not.toEqual(sessionIdentity(session('a',1)));
  });
});
describe('Filtres du carnet et des missions', () => {
  const row = { origin:'organization', organization_id:'one', organization_name:'Atelier école', formation:'Évacuation', status:'affecte', dates:[{date:'2026-12-01'},{date:'2026-12-03'}]};
  it('fait porter la période sur les dates effectives et combine les filtres', () => {
    expect(matchesMission(row,{...emptyMissionFilters,q:'evac',formation:'Évacuation',from:'2026-12-03',until:'2026-12-03'})).toBe(true);
    expect(matchesMission(row,{...emptyMissionFilters,from:'2026-12-02',until:'2026-12-02'})).toBe(false);
    expect(matchesMission(row,{...emptyMissionFilters,origin:'personal'})).toBe(false);
  });
  it('distingue deux organismes homonymes avec identifiants et retrouve un donneur d’ordre saisi librement', () => {
    const contact = {organization_id:'two',organization_name:'Atelier école'};
    expect(matchesContact(row,contact)).toBe(false);
    expect(matchesContact({origin:'personal',order_giver:'ATELIER École'},contact)).toBe(true);
  });
});
