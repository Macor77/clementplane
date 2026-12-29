import { lazy, Suspense } from 'react';
import { billingEnabled } from '../../billing/config';
import PilotScreen from '../../billing/PilotScreen';
import { PilotScope, usePilotAccess } from '../../billing/usePilotAccess';
import RetainedActivityReport from '../../pages/trainer/RetainedActivityReport';
import TrainerActivity from '../../pages/trainer/TrainerActivity';
import PersonalMissionForm from '../../pages/trainer/PersonalMissionForm';
import GoogleCalendarInvitation from './GoogleCalendarInvitation';
import PersonalMissionDetail from '../../pages/trainer/PersonalMissionDetail';
import { Link, Navigate, Route, Routes, useLocation, useNavigate } from 'react-router-dom';

import TrainerReports from '../../pages/trainer/TrainerReports';
import TrainerProposals from '../../pages/trainer/TrainerProposals';
import TrainerMissions from '../../pages/trainer/TrainerMissions';
import TrainerMissionDetail from '../../pages/trainer/TrainerMissionDetail';
import TrainerOrganizationContact from '../../pages/trainer/TrainerOrganizationContact';
import TrainerAvailability from '../../pages/trainer/TrainerAvailability';
import TrainerOrganizations from '../../pages/trainer/TrainerOrganizations';
import TrainerPlanning from '../../pages/trainer/TrainerPlanning';
import TrainerAvailabilityShare from '../../pages/trainer/TrainerAvailabilityShare';
import TrainerProfile from '../../pages/trainer/TrainerProfile';
import TrainerSettings from '../../pages/trainer/TrainerSettings';
import DiscoverClementplane from '../../pages/DiscoverClementplane';

import { useAuth } from '../../context/AuthContext';
import { TrainerWorkspace } from '../../context/TrainerWorkspace';
import { sessionIdentity } from '../../utils/trainerNavigation';
import { ActionSummary, ProposalBanner, QuickAdd, TrainerMenu, TrainerTabs } from './TrainerNavigation';
import TrainerDiscovery from './TrainerDiscovery';
import TrainerInvoices from './TrainerInvoices';
import TrainerDraftGuard from './TrainerDraftGuard';
import '../../styles/trainerNavigation.css';

import { Dossier } from '../../dossier/Dossier';
import { enabled as dossierEnabled } from '../../dossier/client';

const ACTIVE_SPACE_KEY = 'timeforma_active_space';
const BillingPage = lazy(() => import('../../billing/BillingPage'));

function TrainerNavigationFooter({
  initials,
  displayName,
  hasOrganizationSpace,
  onChangeSpace,
  onLogout,
}) {
  return (
    <>
      <div className="user-card">
        <div className="user-card__avatar">{initials}</div>
        <div className="user-card__content">
          <strong>{displayName}</strong>
          <span>Formateur</span>
        </div>
      </div>

      <div className="trainer-sidebar-actions">
        {hasOrganizationSpace && (
          <button type="button" onClick={onChangeSpace}>
            Changer d’espace
          </button>
        )}
        <button type="button" onClick={onLogout}>
          Se déconnecter
        </button>
      </div>
    </>
  );
}

export default function TrainerApp() {
  const { session, trainerProfile, memberships } = useAuth();
  if (!session?.user || !trainerProfile?.id) return <Navigate replace to={memberships.length ? '/listing' : '/formateur/revendication'} />;
  return <TrainerWorkspace key={session.user.id + ':' + trainerProfile.id + ':' + sessionIdentity(session)}><TrainerShell /></TrainerWorkspace>;
}

function TrainerShell() {
  const location = useLocation();
  const navigate = useNavigate();

  const {
    profile,
    session,
    trainerProfile,
    memberships,
    signOut,
  } = useAuth();

  const { scope: pilot, paused, enrollment, onSubmitted } = usePilotAccess(session, trainerProfile.id, location.pathname);
  const setup = Boolean(enrollment) && !paused;
  const displayName =
    [profile?.first_name, profile?.last_name]
      .filter(Boolean)
      .join(' ')
      .trim() ||
    [trainerProfile?.prenom, trainerProfile?.nom]
      .filter(Boolean)
      .join(' ')
      .trim() ||
    'Formateur';

  const initials =
    displayName
      .split(' ')
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join('') || 'F';

  const hasOrganizationSpace = memberships.length > 0;

  const handleChangeSpace = () => {
    sessionStorage.removeItem(ACTIVE_SPACE_KEY);
    navigate('/choisir-espace');
  };

  const handleLogout = async () => {
    sessionStorage.removeItem(ACTIVE_SPACE_KEY);
    await signOut({ forgetEntry: location.key });
    navigate('/connexion', { replace: true });
  };

  return (
    <PilotScope.Provider value={paused ? undefined : pilot}>
    <div className="app-shell trainer-app">
      <aside className="app-sidebar">
        <div
          className="app-brand"
          style={{
            display: 'flex',
            alignItems: 'center',
            minHeight: '52px',
          }}
        >
          <img
            src="/brand/clementplane-logo-light.svg"
            alt="Clementplane"
            style={{
              display: 'block',
              width: '148px',
              maxWidth: '100%',
              height: 'auto',
              objectFit: 'contain',
            }}
          />
        </div>

        <div className="trainer-sidebar-label">
          ESPACE FORMATEUR
        </div>

        <TrainerMenu setup={setup} />

        <div className="app-sidebar__footer">
          <TrainerNavigationFooter
            initials={initials}
            displayName={displayName}
            hasOrganizationSpace={hasOrganizationSpace}
            onChangeSpace={handleChangeSpace}
            onLogout={handleLogout}
          />
        </div>
      </aside>

      <main className="app-main" id="trainer-content">
        <div className="tn-mobile-brand"><Link aria-label="Clementplane · Agenda" to="/formateur/planning"><img src="/brand/clementplane-logo.svg" alt="Clementplane" /></Link></div>
        <TrainerDraftGuard />
        <ProposalBanner />
        <TrainerDiscovery />
        <TrainerTabs setup={setup} />
        <GoogleCalendarInvitation />
        <Routes>
          <Route path="/formateur/factures" element={
            <TrainerInvoices checking={paused || pilot === undefined} hasAccess={Boolean(pilot || enrollment)} />
          } />
          {billingEnabled && <Route path="/formateur/facturation/*" element={
            <PilotScreen scope={enrollment ? 'enrollment' : pilot} paused={paused} denied={<Navigate replace to="/formateur/planning" />}>
              <Suspense fallback={<span role="status">Chargement…</span>}>
                <BillingPage enrollment={enrollment} onSubmitted={onSubmitted} />
              </Suspense>
            </PilotScreen>
          } />}
          {dossierEnabled && <Route path="/formateur/dossier" element={<Dossier key={location.pathname + location.search} />} />}
          <Route path="/formateur/bilans" element={<TrainerReports />} />
          <Route path="/formateur/bilans/:id" element={<RetainedActivityReport />} />
          <Route path="/formateur/statistiques" element={<TrainerActivity />} />
          <Route path="/formateur/missions/nouvelle" element={<PersonalMissionForm />} />
          <Route path="/formateur/missions/personnelles/:id" element={<PersonalMissionDetail />} />
          <Route path="/formateur/missions/personnelles/:id/modifier" element={<PersonalMissionForm />} />
          <Route
            path="/formateur/espace"
            element={<Navigate replace to={{ pathname: "/formateur/planning", search: location.search, hash: location.hash }} />}
          />

          <Route
            path="/formateur/propositions"
            element={<TrainerProposals />}
          />

          <Route
            path="/formateur/missions"
            element={<TrainerMissions />}
          />

          <Route
            path="/formateur/missions/:id"
            element={<TrainerMissionDetail />}
          />

          <Route
            path="/formateur/missions/:id/organisme"
            element={<TrainerOrganizationContact />}
          />

          <Route
            path="/formateur/disponibilites"
            element={<TrainerAvailability />}
          />

          <Route
            path="/formateur/mes-of"
            element={<TrainerOrganizations />}
          />

          <Route
            path="/formateur/partage-disponibilites"
            element={<TrainerAvailabilityShare />}
          />

          <Route
            path="/formateur/planning"
            element={<><ActionSummary /><TrainerPlanning /></>}
          />

          <Route
            path="/formateur/profil"
            element={<TrainerProfile />}
          />

          <Route
            path="/formateur/decouvrir"
            element={<DiscoverClementplane audience="trainer" />}
          />

          <Route
            path="/formateur/parametres"
            element={<TrainerSettings />}
          />
        </Routes>
      </main>
      <QuickAdd key={location.key} />
      <TrainerMenu mobile setup={setup} />
    </div>
    </PilotScope.Provider>
  );
}

