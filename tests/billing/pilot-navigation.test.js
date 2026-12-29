import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import { PilotScope } from '../../src/billing/usePilotAccess';
import { TrainerMenu, TrainerTabs } from '../../src/components/trainer/TrainerNavigation';
import TrainerInvoices from '../../src/components/trainer/TrainerInvoices';

vi.mock('../../src/context/useTrainerWorkspace', () => ({
  useTrainerWorkspace: () => ({ pending: [], pendingRows: [], documentCount: 0 }),
}));
vi.mock('../../src/context/AuthContext', () => ({ useAuth: () => ({}) }));
vi.mock('../../src/lib/supabaseClient', () => ({ supabase: {} }));
vi.mock('../../src/dossier/client', () => ({ enabled: true, day: () => '2026-12-23' }));

beforeAll(() => vi.stubGlobal('React', React));
afterAll(() => vi.unstubAllGlobals());

const scope = JSON.stringify([['alpha', 'owner'], ['beta', 'reader']]);
function nav(path, value, mobile, setup = false) {
  return renderToStaticMarkup(React.createElement(MemoryRouter, { initialEntries: ['/formateur/' + path] },
    React.createElement(PilotScope.Provider, { value },
      React.createElement(TrainerMenu, { mobile, setup }), React.createElement(TrainerTabs, { setup }))));
}

function currentMenuLink(html) {
  const menu = html.split('</nav>')[0];
  const links = (menu.match(/<a [^>]+>/g) ?? []).filter(tag => tag.includes('aria-current="page"'));
  expect(links).toHaveLength(1);
  return links[0].match(/href="([^"]+)"/)?.[1];
}

test('la page d’information attend la réponse et ne propose aucune activation', () => {
  const notice = checking => renderToStaticMarkup(React.createElement(MemoryRouter, { initialEntries: ['/formateur/factures'] },
    React.createElement(TrainerInvoices, { checking, hasAccess: false })));
  expect(notice(true)).toContain('role="status"');
  expect(notice(true)).not.toContain('en cours de développement');
  const html = notice(false);
  expect(html).toContain('Fonctionnalité en cours de développement');
  expect(html).toContain('href="/formateur/planning"');
  expect(html).not.toMatch(/facturation\/|<form|<button|<input/);
});

for (const mobile of [true, false]) {
  const format = mobile ? 'mobile' : 'ordinateur';
  test(format + ' · même menu, accès fermé, annonce seule et paramètres dans le profil', () => {
    for (const value of [undefined, null]) {
      const html = nav('mes-of', value, mobile);
      expect(html.replace('href="/formateur/factures"', 'href="/formateur/facturation"')).toBe(nav('mes-of', scope, mobile));
      expect(html).not.toContain('href="/formateur/parametres"');
      expect(currentMenuLink(nav('parametres', value, mobile))).toBe('/formateur/profil');
      expect(nav('profil', value, mobile)).toContain('href="/formateur/parametres"');
      expect(html).toContain('Partager mes documents');
      expect(html).toContain('Partager mes disponibilités');
      expect(html).not.toContain('/formateur/facturation');
      const notice = nav('factures/?emetteur=beta&piece=privee', value, mobile);
      expect(currentMenuLink(notice)).toBe('/formateur/factures');
      expect(notice).toContain(mobile ? '>Factures<' : '>Facturation<');
      expect(notice).not.toMatch(/emetteur|privee|Rubriques Facturation|Clients|\/formateur\/facturation/);
    }
  });

  test(format + ' · invitation, seule la déclaration est accessible', () => {
    const html = nav('facturation', null, mobile, true);
    expect(currentMenuLink(html)).toBe('/formateur/facturation');
    expect(html).not.toMatch(/\/formateur\/factures|Clients|Paramètres de facturation/);
    expect(nav('profil', null, mobile, true)).toContain('href="/formateur/parametres"');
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
      expect(html).not.toContain('Mes partages');
      expect(nav('dossier?vue=partages', value, mobile)).toEqual(html);
    }
  });
}
