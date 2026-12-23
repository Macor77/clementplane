import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { PilotScope } from '../../src/billing/usePilotAccess';
import { TrainerMenu, TrainerTabs } from '../../src/components/trainer/TrainerNavigation';

vi.mock('../../src/context/useTrainerWorkspace', () => ({
  useTrainerWorkspace: () => ({ pending: [], pendingRows: [], documentCount: 0 }),
}));
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({}) }));
vi.mock('../../src/lib/supabaseClient', () => ({ supabase: {} }));
vi.mock('../../src/dossier/client', () => ({ enabled: true, day: () => '2026-12-23' }));

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

const scope = JSON.stringify([['alpha', 'owner'], ['beta', 'reader']]);
function nav(path, value, mobile) {
  return renderToStaticMarkup(React.createElement(MemoryRouter, { initialEntries: ['/formateur/' + path] },
    React.createElement(PilotScope.Provider, { value },
      React.createElement(TrainerMenu, { mobile }), React.createElement(TrainerTabs))));
}

for (const mobile of [true, false]) {
  const format = mobile ? 'mobile' : 'ordinateur';
  test(format + ' · accès fermé, paramètres et partages toujours présents', () => {
    for (const value of [undefined, null]) {
      const html = nav('mes-of', value, mobile);
      expect(html).toContain('href="/formateur/parametres"');
      expect(html).toContain('Partager mes documents');
      expect(html).toContain('Partager mes disponibilités');
      expect(html).not.toContain('/formateur/facturation');
    }
  });

  test(format + ' · accès accordé, entreprise conservée uniquement dans les rubriques financières', () => {
    const html = nav('facturation/clients?emetteur=beta&piece=privee', scope, mobile);
    expect(html).toContain(mobile ? '>Factures<' : '>Facturation<');
    expect(html).toContain('href="/formateur/facturation/clients?emetteur=beta"');
    expect(html).toContain('href="/formateur/facturation/parametres?emetteur=beta"');
    expect(html).not.toContain('privee');
    expect(html).not.toContain('/mes-of?');
    expect(nav('profil', scope, mobile)).toContain('href="/formateur/parametres"');
    expect(nav('facturation?emetteur=tiers', scope, mobile)).not.toContain('emetteur=');
    expect(nav('facturation?emetteur=alpha&emetteur=beta', scope, mobile)).not.toContain('emetteur=');
  });

  test(format + ' · partage des documents avec et sans accès à la facturation', () => {
    for (const value of [null, scope]) {
      const html = nav('dossier?vue=partager', value, mobile);
      expect(html).toContain('href="/formateur/dossier?vue=partager"');
      expect(html).toContain('href="/formateur/partage-disponibilites"');
      expect(html.includes('/formateur/facturation')).toBe(Boolean(value));
      // The separate sharing-history tab was retired on the newer application.
      if (globalThis.process.env.CP_COMBINED_NAV === '1') {
        expect(html).not.toContain('Mes partages');
        expect(nav('dossier?vue=partages', value, mobile)).toEqual(html);
      }
    }
  });
}
