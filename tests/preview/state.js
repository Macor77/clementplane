export const supabaseOrigin = 'https://supabase-recette.invalid';
export const dossierOrigin = 'https://dossier-recette.invalid';
export const userId = '20000000-0000-4000-8000-000000000001';
export const trainerId = '10000000-0000-4000-8000-000000000001';
const organizationId = '30000000-0000-4000-8000-000000000001';
const documentId = '40000000-0000-4000-8000-000000000001';
const versionId = '50000000-0000-4000-8000-000000000001';
const partner = { id: organizationId, name: 'Campus Horizon Démo' };

export const now = () => new Date().toISOString();
export function day(offset = 0) {
  const localDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Paris' }).format(new Date());
  const date = new Date(localDay + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
const shift = offset => ({ date: day(offset), heure_debut: '09:00', heure_fin: '17:00' });
let sequence = 0;

function proposal(title, status, offsets) {
  const suffix = String(++sequence).padStart(12, '0');
  return {
    mission_formateur_id: 'a0000000-0000-4000-8000-' + suffix,
    mission_id: 'b0000000-0000-4000-8000-' + suffix,
    mission_title: title, formation: title, client: 'Site de formation Démo',
    organization_id: organizationId, organization_name: partner.name,
    location: 'Centre de formation Démo', postal_code: '75000', city: 'Paris',
    offered_fee: 640, status, proposed_at: now(), expires_at: day(14) + 'T23:59:00Z',
    dates: offsets.map(shift),
  };
}

function personal(index, title, offsets) {
  return {
    id: '80000000-0000-4000-8000-00000000000' + index, trainer_id: trainerId, title, formation: title,
    client_name: 'Atelier Boréal Démo', city: 'Paris', dates: offsets.map(shift),
    fee: 525, fee_unit: 'mission', private_notes: '', status: 'confirmed', revision: 1,
    created_at: now(), updated_at: now(),
  };
}

export function addProposal() {
  state.proposals.push(proposal('Nouvelle proposition fictive ' + (sequence + 1), 'proposition_envoyee', [6]));
}

export let state;
export function resetState() {
  sequence = 0;
  state = {
    trainer: {
      id: trainerId, user_id: userId, prenom: 'Camille', nom: 'Démo',
      email: 'camille@example.invalid', ville: 'Paris', code_postal: '75000', statut: 'actif',
      competences: ['SST'], materiel: [],
    },
    profile: { id: userId, first_name: 'Camille', last_name: 'Démo', role: 'trainer' },
    proposals: [
      proposal('Prévention incendie · proposition', 'proposition_envoyee', [4, 5]),
      proposal('Formation SST · mission confirmée', 'affecte', [1]),
      proposal('Initiation secourisme · mission terminée', 'affecte', [-2]),
      proposal('Recyclage SST · mois suivant', 'affecte', [32]),
    ],
    personal: [personal(1, 'Atelier gestes de secours · personnel', [2]), personal(2, 'Session personnelle terminée', [-3])],
    contacts: [
      { id: '60000000-0000-4000-8000-000000000001', organization_id: organizationId, organization_name: partner.name, contact_name: 'Morgan Démo', email: 'morgan@example.invalid' },
      { id: '60000000-0000-4000-8000-000000000002', organization_id: null, organization_name: 'Atelier Boréal Démo', contact_name: 'Sacha Démo', email: 'sacha@example.invalid' },
    ],
    availability: [{ day: day(3), status: 'dispo', note: '', updated_at: now() }, { day: day(7), status: 'indispo', note: '', updated_at: now() }],
    availabilityHistory: [],
    notes: [],
    history: [],
    changes: [],
    reports: [],
    privateReports: [],
    goals: [],
    dossier: {
      documents: [{ id: documentId, version_id: versionId, title: 'Attestation RC · pièce fictive', kind: 'rc', expiry_mode: 'dated', expiry: day(12), created_at: now() }],
      reminders: [],
      partners: [partner],
      agreement: { accepted_at: now() },
      shares: [{ id: '70000000-0000-4000-8000-000000000001', org_id: organizationId, label: partner.name, docs: [documentId], state: 'active', ends: day(20) }],
    },
    versions: new Map(),
  };
}
resetState();

const user = {
  id: userId, email: 'camille@example.invalid', aud: 'authenticated', role: 'authenticated', user_metadata: {},
};
const expiresAt = Math.floor(Date.now() / 1000) + 36000;
const token = ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', btoa(JSON.stringify({
  sub: user.id, exp: expiresAt, role: 'authenticated',
})).replace(/=+$/, ''), 'recette'].join('.');
export const recipeSession = { access_token: token, refresh_token: 'recette-fictive', expires_at: expiresAt, token_type: 'bearer', user };
