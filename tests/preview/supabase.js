import { createClient } from '@supabase/supabase-js';
import { recipeSession, supabaseOrigin } from './state';
import { recipeFetch } from './transport';

const seedStorage = new Map([['cp-recipe-auth', JSON.stringify(recipeSession)]]);
const storage = {
  getItem: key => seedStorage.get(key) ?? null,
  setItem: (key, value) => seedStorage.set(key, value),
  removeItem: key => seedStorage.delete(key),
};

export const supabase = createClient(supabaseOrigin, 'recette-fictive', {
  auth: { storage, storageKey: 'cp-recipe-auth', autoRefreshToken: false, detectSessionInUrl: false },
  global: { fetch: recipeFetch },
});
