export function needsProposalResponse(row, now = Date.now()) {
  if (row.pending_change?.response_status === 'pending') return true;
  return row.status === 'proposition_envoyee' && Date.parse(row.expires_at) > now;
}

export function proposalActionKey(row) {
  return row.pending_change?.request_id || [row.mission_formateur_id, row.proposed_at || row.expires_at].join(':');
}

export function trainerStorage(storage, key, fallback) {
  try {
    const value = window[storage].getItem(key);
    return value == null ? fallback : JSON.parse(value);
  } catch { return fallback; }
}
export function rememberTrainer(storage, key, value) {
  try { window[storage].setItem(key, JSON.stringify(value)); } catch { /* Navigation remains available. */ }
}

export function sessionIdentity(session) {
  // Supabase keeps session_id stable on token refresh and changes it at sign-in.
  try {
    const payload = JSON.parse(atob(session.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')));
    if (payload.session_id) return payload.session_id;
  } catch { /* Older sessions use their sign-in date. */ }
  return session?.user?.last_sign_in_at || 'current';
}
