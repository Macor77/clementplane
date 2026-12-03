import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from './AuthContext';
import { loadOrganizationAgenda, loadPersonalAgenda } from '../services/trainerNavigationService';
import { getMyActivityReports } from '../services/trainerActivityService';
import { call, enabled as dossierEnabled, needsRenewal } from '../dossier/client';
import { statisticsEntries, buildStatistics } from '../utils/trainerStatistics';
import { parisToday } from '../utils/trainerActivity';
import { needsProposalResponse, proposalActionKey, rememberTrainer, sessionIdentity, trainerStorage } from '../utils/trainerNavigation';

import { TrainerWorkspaceContext as Workspace } from './useTrainerWorkspace';

// Each authenticated shell owns its in-memory resources. No business data goes to storage.
function useResource(load, message) {
  const [state, setState] = useState({ value: null, error: '' });
  const flight = useRef(null);
  const mounted = useRef(false);
  const refresh = useCallback((force = false) => {
    if (flight.current && !force) return flight.current;
    const request = Promise.resolve().then(load).then(value => {
      if (mounted.current && flight.current === request) setState({ value, error: '' });
      return value;
    }).catch(error => {
      if (mounted.current && flight.current === request) setState({ value: null, error: message || error.message || 'Dossier indisponible.' });
      return null;
    }).finally(() => { if (flight.current === request) flight.current = null; });
    flight.current = request;
    return request;
  }, [load, message]);
  useEffect(() => {
    mounted.current = true;
    refresh();
    return () => { mounted.current = false; };
  }, [refresh]);
  return [state, refresh];
}

export function TrainerWorkspace({ children }) {
  const { session, trainerProfile } = useAuth();
  const owner = session.user.id;
  const [organization, refreshOrg] = useResource(loadOrganizationAgenda, 'Les propositions sont indisponibles.');
  const [personal, refreshPersonal] = useResource(loadPersonalAgenda, 'Les missions personnelles sont indisponibles.');
  const loadReports = useCallback(() => getMyActivityReports(trainerProfile.id), [trainerProfile.id]);
  const [reports, refreshReports] = useResource(loadReports, 'Les bilans sont indisponibles.');
  const overviewFlight = useRef(null);
  const readOverview = useCallback((force = false) => {
    if (!force && overviewFlight.current) return overviewFlight.current;
    const request = call('overview').finally(() => { if (overviewFlight.current === request) overviewFlight.current = null; });
    overviewFlight.current = request;
    return request;
  }, []);
  const loadDossierCount = useCallback(async () => dossierEnabled ? (await readOverview()).documents.filter(needsRenewal).length : 0, [readOverview]);
  const [documentState, refreshDossier] = useResource(loadDossierCount, 'Échéances indisponibles.');
  const invalidateDossier = useCallback(() => {
    overviewFlight.current = null;
    return refreshDossier(true);
  }, [refreshDossier]);
  const refreshAgenda = useCallback(() => Promise.all([refreshOrg(true), refreshPersonal(true)]), [refreshOrg, refreshPersonal]);
  const [today, setToday] = useState(parisToday);
  useEffect(() => {
    let checked = Date.now();
    let lastFullRead = checked;
    let cachedDay = parisToday();
    function check() {
      if (document.visibilityState === 'hidden' || !navigator.onLine || Date.now() - checked < 10000) return;
      checked = Date.now();
      const currentDay = parisToday();
      if (currentDay !== cachedDay || Date.now() - lastFullRead >= 300000) {
        cachedDay = currentDay;
        lastFullRead = Date.now();
        refreshReports(); refreshDossier(); refreshPersonal();
      }
      setToday(currentDay);
      refreshOrg();
    }
    function onChange(event) {
      if (event.detail === 'personal') refreshPersonal(true);
      if (event.detail === 'proposal') refreshOrg(true);
      if (event.detail === 'report') refreshReports(true);
      if (event.detail === 'dossier') refreshDossier(true);
    }
    const timer = window.setInterval(check, 60000);
    window.addEventListener('focus', check);
    window.addEventListener('online', check);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('cp-trainer-change', onChange);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', check);
      window.removeEventListener('online', check);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('cp-trainer-change', onChange);
    };
  }, [refreshOrg, refreshPersonal, refreshReports, refreshDossier]);
  const agenda = useMemo(() => organization.value && personal.value ? [...organization.value, ...personal.value] : null, [organization.value, personal.value]);
  const pending = useMemo(() => organization.value?.filter(row => needsProposalResponse(row)) || [], [organization.value]);
  const pendingRows = useMemo(() => {
    if (!agenda || !reports.value) return null;
    return buildStatistics(statisticsEntries(agenda, reports.value, []), '0001-01-01', today, today).pending;
  }, [agenda, reports.value, today]);
  const documentCount = documentState.value;
  const sessionKey = 'cp:proposal-banner:' + owner + ':' + sessionIdentity(session);
  const [dismissed, setDismissed] = useState(() => { const result = trainerStorage('sessionStorage', sessionKey, []); return Array.isArray(result) ? result : []; });
  const keys = pending.map(proposalActionKey);
  const banner = keys.length > 0 && keys.some(key => !dismissed.includes(key));
  function dismissBanner() {
    setDismissed(keys);
    rememberTrainer('sessionStorage', sessionKey, keys);
  }
  return <Workspace.Provider value={{
    agenda, agendaError: organization.error || personal.error, refreshAgenda, organization, reports, refreshOrg, refreshReports,
    pending, pendingRows, documentCount, documentState, readOverview, invalidateDossier, banner, dismissBanner, today,
  }}>{children}</Workspace.Provider>;
}
