import { now, state, trainerId, userId } from './state';

const denied = 'Action indisponible dans cette recette isolée.';
export class RecipeError extends Error {
  constructor(message = denied, code = 'RECETTE_INDISPONIBLE', status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
const missing = () => new RecipeError('Donnée fictive introuvable.', 'PGRST116', 404);
const inRange = (value, input) => value >= input.p_start_day && value <= input.p_end_day;
const upsert = (rows, key, row) => {
  const idx = rows.findIndex(item => item[key] === row[key]);
  if (idx === -1) rows.push(row);
  else rows[idx] = row;
  return row;
};
const drop = (rows, row) => rows.splice(rows.indexOf(row), 1);

function recordProposal(row, status, comment) {
  const previous = row.status;
  Object.assign(row, { status, response_comment: comment || '', responded_at: now() });
  state.history.push({
    id: crypto.randomUUID(), mission_id: row.mission_id, mission_formateur_id: row.mission_formateur_id,
    trainer_id: trainerId, action: { accepte: 'accepted', refuse: 'refused', desiste: 'withdrawn' }[status],
    previous_status: previous, new_status: status,
    actor_type: 'trainer', actor_display_name: 'Camille Démo', created_at: now(),
  });
  return row;
}

function report(input) {
  const { p_origin, p_mission_id, p_revision, p_data } = input;
  const personal = p_origin === 'personal';
  const mission = personal ? state.personal.find(row => row.id === p_mission_id) :
    state.proposals.find(row => row.mission_id === p_mission_id);
  if (!mission) throw missing();
  const key = personal ? 'personal_mission_id' : 'mission_id';
  const previous = state.reports.find(row => row[key] === p_mission_id);
  if ((previous?.revision || 0) !== (p_revision || 0)) throw new RecipeError('REPORT_CONFLICT', 'REPORT_CONFLICT', 409);
  const { expense_items, kilometers, difficulties, ...shared } = p_data;
  const saved = upsert(state.reports, 'id', {
    ...shared, report_mode: shared.summary ? 'simple' : 'detailed', sessions: shared.sessions || [],
    id: previous?.id || crypto.randomUUID(), [key]: p_mission_id,
    trainer_id: trainerId, trainer_name: 'Camille Démo',
    reference_dates: mission.dates.map(row => row.date), activity_date: mission.dates[0].date,
    formation_title: mission.formation, client_name: personal ? mission.client_name : mission.client,
    agreed_fee: { amount: personal ? mission.fee : mission.offered_fee, unit: personal ? mission.fee_unit : null, tax_basis: personal ? 'HT' : null },
    revision: (previous?.revision || 0) + 1, updated_at: now(),
  });
  const privateReport = upsert(state.privateReports, 'report_id', {
    report_id: saved.id, owner_user_id: userId, expense_items, kilometers, difficulties,
  });
  return { report: saved, private: privateReport };
}

function commitments(input) {
  const personal = state.personal.filter(row => row.status === 'confirmed').map(row => ({
    ...row, mission_id: row.id, mission_title: row.title, status: 'affecte',
  }));
  return [...state.proposals, ...personal].filter(row => ['affecte', 'accepte'].includes(row.status))
    .flatMap(row => row.dates.filter(date => inRange(date.date, input)).map(({ date }) => ({
      ...row, day: date, status: row.status === 'affecte' ? 'mission' : 'option',
    })));
}

function trainerMission(id) {
  const result = state.proposals.find(row => row.mission_id === id);
  return result ? [{ ...result, id, relation_status: result.status, title: result.mission_title, lieu: result.location }] : [];
}

function note(input, action) {
  if (action === 'create') {
    const row = { id: crypto.randomUUID(), day: input.p_day, content: input.p_content, created_at: now(), updated_at: now() };
    state.notes.push(row);
    return [row];
  }
  const row = state.notes.find(item => item.id === input.p_note_id);
  if (!row) throw missing();
  if (action === 'delete') {
    drop(state.notes, row);
    return null;
  }
  return [Object.assign(row, { content: input.p_content, updated_at: now() })];
}

export function rpc(name, input, params) {
  switch (name) {
    case 'is_platform_admin': return false;
    case 'get_my_mission_proposals': {
      const match = params.get('mission_id');
      return match ? state.proposals.filter(row => match === 'eq.' + row.mission_id) : state.proposals;
    }
    case 'get_my_navigation_revalidations': return state.changes.filter(row => row.response_status === 'pending');
    case 'get_my_pending_mission_change': return state.changes.filter(row => row.mission_id === input.p_mission_id);
    case 'respond_to_my_mission_change': {
      const row = state.changes.find(change => change.request_id === input.p_request_id && change.response_status === 'pending');
      if (!row) throw missing();
      row.response_status = input.p_response;
      if (input.p_response === 'accepted') {
        const mission = state.proposals.find(item => item.mission_id === row.mission_id);
        mission.dates = row.proposed_dates;
      }
      return row;
    }
    case 'get_my_mission_proposal_history':
      return state.proposals.filter(row => ['refuse', 'desiste'].includes(row.status));
    case 'withdraw_from_my_mission_option':
    case 'respond_to_my_mission_proposal': {
      const row = state.proposals.find(item => item.mission_formateur_id === input.p_mission_formateur_id);
      if (!row) throw missing();
      return recordProposal(row, name === 'withdraw_from_my_mission_option' ? 'desiste' : input.p_response, input.p_comment);
    }
    case 'get_my_mission_organization_contact':
      return state.contacts.filter(row => row.organization_id).map(row => ({ ...row, organization_email: row.email }));
    case 'get_my_trainer_availability': return state.availability.filter(row => inRange(row.day, input));
    case 'get_my_trainer_commitments_with_mission': return commitments(input);
    case 'get_my_trainer_mission': return trainerMission(input.p_mission_id);
    case 'set_my_trainer_availability': {
      const previous = state.availability.find(row => row.day === input.p_day)?.status || '';
      const row = { day: input.p_day, status: input.p_status, note: input.p_note, updated_at: now() };
      if (previous !== row.status) state.availabilityHistory.unshift({
        id: crypto.randomUUID(), day: row.day, previous_status: previous, new_status: row.status,
        source: 'trainer', actor_name: 'Camille Démo', created_at: row.updated_at,
      });
      return [upsert(state.availability, 'day', row)];
    }
    case 'get_my_availability_notes': return state.notes.filter(row => inRange(row.day, input));
    case 'create_my_availability_note': return note(input, 'create');
    case 'update_my_availability_note': return note(input, 'update');
    case 'delete_my_availability_note': return note(input, 'delete');
    case 'get_my_availability_history': return state.availabilityHistory.filter(row => inRange(row.day, input));
    case 'get_my_availability_contact_last_share_status': return [];
    case 'get_my_availability_contact_reference_status':
      return state.contacts.map(row => ({ contact_id: row.id, is_referenced: Boolean(row.organization_id) }));
    case 'get_my_trainer_organization_contact_status':
      return state.contacts.map(row => ({
        contact_id: row.id, resolved_organization_id: row.organization_id,
        is_on_formaplane: Boolean(row.organization_id), is_referenced: Boolean(row.organization_id),
      }));
    case 'save_trainer_activity_report': return report(input);
    case 'get_my_trainer_profile': return [state.trainer];
    case 'update_my_trainer_profile': {
      const { p_first_name, p_last_name, p_phone, p_city, p_postal_code, p_latitude, p_longitude, p_skills, p_equipment } = input;
      return [Object.assign(state.trainer, {
        prenom: p_first_name, nom: p_last_name, telephone: p_phone,
        ville: p_city, code_postal: p_postal_code, latitude: p_latitude, longitude: p_longitude,
        competences: p_skills, materiel: p_equipment,
      })];
    }
    case 'get_my_feature_news_preference': return { subscribed: Boolean(state.subscribed) };
    case 'set_my_feature_news_subscription':
      return { subscribed: (state.subscribed = input.p_subscribed) };
    // Product telemetry is deliberately discarded at the fixture boundary.
    case 'track_product_event': return null;
    default: throw new RecipeError();
  }
}

const tables = {
  profiles: { read: () => [state.profile], write: ['PATCH'] },
  trainers: { read: () => [state.trainer] },
  organization_members: { read: () => [] },
  mission_trainer_history: { read: () => state.history },
  trainer_activity_reports: { read: () => state.reports },
  trainer_activity_private: { read: () => state.privateReports },
  trainer_activity_goals: { read: () => state.goals, write: ['POST', 'DELETE'] },
  trainer_personal_missions: { read: () => state.personal, write: ['POST', 'PATCH'] },
  trainer_availability_contacts: { read: () => state.contacts, write: ['POST', 'PATCH', 'DELETE'] },
};

function matches(row, search) {
  return [...search].every(([key, filter]) => {
    const [operator, ...parts] = filter.split('.');
    const expected = parts.join('.');
    const value = row[key];
    if (['order', 'select', 'offset', 'limit', 'on_conflict'].includes(key)) return true;
    if (operator === 'eq') return String(value) === expected;
    if (operator === 'gte') return String(value) >= expected;
    if (operator === 'lte') return String(value) <= expected;
    if (operator === 'in') return expected.slice(1, -1).split(',').includes(String(value));
    throw new RecipeError();
  });
}

function writeTable(name, request, input, rows, selected) {
  if (name === 'trainer_availability_contacts' && input.email && !input.email.endsWith('.invalid')) {
    throw new RecipeError('Utilisez une adresse de test en .invalid.');
  }
  if (request.method === 'POST') {
    if (name === 'trainer_activity_goals') return [upsert(rows, 'month', input)];
    if (input.id && rows.some(row => row.id === input.id)) {
      throw new RecipeError('Cet enregistrement existe déjà.', '23505', 409);
    }
    const row = { id: input.id || crypto.randomUUID(), trainer_id: trainerId, ...input, revision: 1, created_at: now(), updated_at: now() };
    rows.push(row);
    return [row];
  }
  if (request.method === 'DELETE') {
    for (const row of selected) drop(rows, row);
    return selected;
  }
  return selected.map(row => Object.assign(row, input, {
    updated_at: now(), ...(name === 'trainer_personal_missions' ? { revision: row.revision + 1 } : {}),
  }));
}

export function table(name, request, search, input) {
  const config = tables[name];
  if (!config) throw new RecipeError();
  const rows = config.read();
  let selected = rows.filter(row => matches(row, search));
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    if (!config.write?.includes(request.method)) throw new RecipeError();
    selected = writeTable(name, request, input, rows, selected);
  }
  if (request.headers.get('accept')?.includes('application/vnd.pgrst.object+json')) {
    if (selected.length !== 1) throw missing();
    return selected[0];
  }
  const offset = Number(search.get('offset')) || 0;
  return search.has('limit') ? selected.slice(offset, offset + Number(search.get('limit'))) : selected;
}
