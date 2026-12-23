import {expect, test} from 'vitest';
import {billingFixtureAllowed, durablePilotAllowed} from '../../src/billing/config';

const page = 'https://formation.example.invalid';
const api = 'https://abcdefghijklmnopqrst.supabase.co';

test('le pilote nécessite les deux origines HTTPS exactes et une compilation sans simulation', () => {
  expect(durablePilotAllowed(undefined,page,api,page,api)).toBe(true);
  for (const [site,url] of [[undefined,api],[page,undefined],[page+'/',api],
    [page,api+'/rest/v1'],[page+'-preview',api],[page,'https://zyxwvutsrqponmlkjihg.supabase.co']]) {
    expect(durablePilotAllowed(undefined,page,api,site,url)).toBe(false);
  }
  expect(durablePilotAllowed('true',page,api,page,api)).toBe(false);
  expect(billingFixtureAllowed('true',new URL(page).hostname,api)).toBe(false);
});

test('la répétition HTTPS locale ne peut pas cibler un service distant', () => {
  const local='https://127.0.0.1:4279';
  expect(durablePilotAllowed('false',local,local,local,local)).toBe(true);
  for(const [site,url] of [[local,api],[page,local],[local,local+'0'],[page,'https://example.invalid'],
      [page,'https://abcdefghijklmnopqrst.supabase.co.example.invalid'],[page,'http://abcdefghijklmnopqrst.supabase.co'],
      ['http://formation.example.invalid',api],[page+'?web',api],[page,api+'/']]){
    expect(durablePilotAllowed('false',site,url,site,url)).toBe(false);
  }
});
