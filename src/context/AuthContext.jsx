import { updatingTrainerTour } from '../utils/trainerTourPreference';
/* eslint-disable react-refresh/only-export-components */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { supabase } from '../lib/supabaseClient';
import {
  getCurrentSession,
  getCurrentUserContext,
} from '../services/currentUserService';

const AuthContext = createContext(null);

const ACTIVE_SPACE_KEY = 'timeforma_active_space';

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [logoutEntry, setLogoutEntry] = useState(null);
  const [profile, setProfile] = useState(null);
  const [memberships, setMemberships] = useState([]);
  const [currentOrganizationId, setCurrentOrganizationId] =
    useState(null);
  const [trainerProfile, setTrainerProfile] =
    useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let active = true;
    let loadedUserId = null;
    let loadGeneration = 0;

    async function loadUserContext(nextSession) {
      if (!active) return;
      const generation = ++loadGeneration;

      setSession(nextSession);
      if (nextSession?.user) setLogoutEntry(null);
      setError(null);

      if (!nextSession?.user) {
        loadedUserId = null;
        setProfile(null);
        setMemberships([]);
        setCurrentOrganizationId(null);
        setTrainerProfile(null);
        setLoading(false);
        return;
      }

      try {
        const context =
          await getCurrentUserContext(
            nextSession.user.id,
          );

        if (!active || generation !== loadGeneration) return;

        loadedUserId = nextSession.user.id;

        setProfile(
          context?.profile || null,
        );

        setMemberships(
          context?.memberships || [],
        );

        setTrainerProfile(
          context?.trainerProfile || null,
        );

        setCurrentOrganizationId(
          (currentId) => {
            const stillExists =
              context?.memberships?.some(
                (membership) =>
                  membership.organization.id ===
                  currentId,
              );

            return stillExists
              ? currentId
              : context?.memberships?.[0]
                  ?.organization.id || null;
          },
        );
      } catch (loadError) {
        if (!active || generation !== loadGeneration) return;

        console.error(
          'Impossible de charger le contexte utilisateur',
          loadError,
        );

        setError(loadError);
      } finally {
        if (active && generation === loadGeneration) {
          setLoading(false);
        }
      }
    }

    getCurrentSession()
      .then(loadUserContext)
      .catch((sessionError) => {
        if (!active) return;

        console.error(
          'Impossible de charger la session',
          sessionError,
        );

        setError(sessionError);
        setLoading(false);
      });

    const { data: authListener } =
      supabase.auth.onAuthStateChange(
        (event, nextSession) => {
          if (!active) return;
          // Supabase also emits SIGNED_IN when an existing tab regains focus.
          // Replacing the page with a loading screen would destroy unsaved forms.
          // Only reuse a successfully loaded context for the same account.
          if (
            (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED' ||
              event === 'MFA_CHALLENGE_VERIFIED' || (event === 'USER_UPDATED' && updatingTrainerTour(nextSession?.user?.id))) &&
            nextSession?.user?.id &&
            nextSession.user.id === loadedUserId
          ) {
            setSession(nextSession);
            return;
          }
          loadedUserId = null;
          setLoading(true);
          // Do not start authenticated requests inside the SDK auth lock.
          setTimeout(() => { if (active) loadUserContext(nextSession); }, 0);
        },
      );

    return () => {
      active = false;
      authListener.subscription.unsubscribe();
    };
  }, []);

  const refreshUserContext =
    useCallback(async () => {
      if (!session?.user) {
        return null;
      }

      setLoading(true);
      setError(null);

      try {
        const context =
          await getCurrentUserContext(
            session.user.id,
          );

        setProfile(
          context?.profile || null,
        );

        setMemberships(
          context?.memberships || [],
        );

        setTrainerProfile(
          context?.trainerProfile || null,
        );

        setCurrentOrganizationId(
          (currentId) => {
            const stillExists =
              context?.memberships?.some(
                (membership) =>
                  membership.organization.id ===
                  currentId,
              );

            return stillExists
              ? currentId
              : context?.memberships?.[0]
                  ?.organization.id || null;
          },
        );

        return context;
      } catch (refreshError) {
        console.error(
          'Impossible de rafraîchir le contexte utilisateur',
          refreshError,
        );

        setError(refreshError);
        throw refreshError;
      } finally {
        setLoading(false);
      }
    }, [session]);

  const signOut = useCallback(async ({ forgetEntry } = {}) => {
    // When the session disappears, the route guard can redirect before the
    // logout button finishes navigating. Only forget this exact history entry.
    setLogoutEntry(forgetEntry ?? null);
    /*
     * À chaque déconnexion, on oublie
     * volontairement l'espace utilisé.
     *
     * Lors de la prochaine connexion,
     * un utilisateur double casquette
     * devra donc choisir de nouveau
     * entre son espace OF et son
     * espace Formateur.
     */
    sessionStorage.removeItem(
      ACTIVE_SPACE_KEY,
    );

    setLoading(true);
    setError(null);

    try {
      const { error: signOutError } =
        await supabase.auth.signOut();

      if (signOutError) {
        throw signOutError;
      }

      setSession(null);
      setProfile(null);
      setMemberships([]);
      setCurrentOrganizationId(null);
      setTrainerProfile(null);
    } catch (signOutError) {
      console.error(
        'Impossible de se déconnecter',
        signOutError,
      );

      setLogoutEntry(null);
      setError(signOutError);
      throw signOutError;
    } finally {
      setLoading(false);
    }
  }, []);

  const currentMembership =
    useMemo(
      () =>
        memberships.find(
          (membership) =>
            membership.organization.id ===
            currentOrganizationId,
        ) || null,
      [
        memberships,
        currentOrganizationId,
      ],
    );

  const displayName = useMemo(() => {
    const fullName = [
      profile?.first_name,
      profile?.last_name,
    ]
      .filter(Boolean)
      .join(' ')
      .trim();

    return (
      fullName ||
      session?.user?.email ||
      'Utilisateur Clementplane'
    );
  }, [profile, session]);

  const value = useMemo(
    () => ({
      session,
      user: session?.user || null,

      profile,

      memberships,
      currentMembership,

      currentOrganization:
        currentMembership?.organization ||
        null,

      organizationRole:
        currentMembership?.role || null,

      trainerProfile,

      displayName,

      isAuthenticated:
        Boolean(session?.user),

      loading,
      error,

      setCurrentOrganizationId,
      signOut,
      logoutEntry,
      refreshUserContext,
    }),
    [
      session,
      profile,
      memberships,
      currentMembership,
      trainerProfile,
      displayName,
      loading,
      error,
      signOut,
      logoutEntry,
      refreshUserContext,
    ],
  );

  return (
    <AuthContext.Provider
      value={value}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context =
    useContext(AuthContext);

  if (!context) {
    throw new Error(
      'useAuth doit être utilisé dans AuthProvider',
    );
  }

  return context;
}