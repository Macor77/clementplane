import { createClient } from '@supabase/supabase-js';
import { billingEnabled } from '../billing/config';
import { fixtureAuthStorage } from './fixtureAuthStorage';

const url = import.meta.env.VITE_SUPABASE_URL;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY;

export const supabase = billingEnabled
  ? createClient(url, anon, { auth: { storage: fixtureAuthStorage } })
  : createClient(url, anon);
