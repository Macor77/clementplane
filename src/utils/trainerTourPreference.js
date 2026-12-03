import { supabase } from '../lib/supabaseClient';

const updates = new Set();
export const tourPreference = 'trainer_navigation_tour_v1';
export const updatingTrainerTour = userId => updates.has(userId);

export async function markTrainerTourOffered(userId) {
  if (updates.has(userId)) return;
  updates.add(userId);
  try {
    await supabase.auth.updateUser({data:{[tourPreference]: true}});
  } finally { updates.delete(userId); }
}
