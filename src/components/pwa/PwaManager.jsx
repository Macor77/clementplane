import { useEffect, useMemo, useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import {
  INSTALL_HINT_COOLDOWN_MS,
  OFFICIAL_APP_URL,
  getAccessMode,
  isIosDevice,
  isMobileDevice,
  isStandalone,
  shouldShowInstallHint,
} from '../../pwa/pwaEnvironment.js';
import { useAuth } from '../../context/AuthContext.jsx';
import { trackProductEvent } from '../../services/productAnalyticsService.js';
import './PwaManager.css';

const DISMISSED_KEY = 'clementplane:pwa-install-dismissed-at';
const INSTALLED_KEY = 'clementplane:pwa-installed';

function readInstalledFlag() {
  try {
    return window.localStorage.getItem(INSTALLED_KEY) === '1';
  } catch {
    return false;
  }
}

function readDismissedAt() {
  try {
    return Number(window.localStorage.getItem(DISMISSED_KEY)) || 0;
  } catch {
    return 0;
  }
}

export default function PwaManager() {
  const { session } = useAuth();
  const [online, setOnline] = useState(() => navigator.onLine);
  const [deferredPrompt, setDeferredPrompt] = useState(null);
  const [dismissedAt, setDismissedAt] = useState(readDismissedAt);
  const [appInstalled, setAppInstalled] = useState(() => isStandalone(window, navigator) || readInstalledFlag());
  const [installHelpOpen, setInstallHelpOpen] = useState(false);
  const trackedUsersRef = useRef(new Set());
  const [waitingWorker, setWaitingWorker] = useState(null);
  const [reloadPending, setReloadPending] = useState(false);
  const ios = isIosDevice(navigator);
  const mobile = isMobileDevice(navigator);
  const officialOrigin = window.location.origin === OFFICIAL_APP_URL;

  const {
    needRefresh: [needRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onNeedReload: () => setReloadPending(true),
    onRegisteredSW: (_url, registration) => {
      if (registration?.waiting) setWaitingWorker(registration.waiting);
    },
  });

  useEffect(() => {
    const handleOnline = () => setOnline(true);
    const handleOffline = () => setOnline(false);
    const handleInstallPrompt = (event) => {
      event.preventDefault();
      // Never offer installation of an immutable preview/deployment origin.
      setDeferredPrompt(officialOrigin ? event : null);
      setAppInstalled(false);
      try {
        window.localStorage.removeItem(INSTALLED_KEY);
      } catch {
        // Le prompt reste utilisable même si le stockage local est indisponible.
      }
    };
    const handleInstalled = () => {
      setDeferredPrompt(null);
      setAppInstalled(true);
      try {
        window.localStorage.setItem(INSTALLED_KEY, '1');
      } catch {
        // Le mode standalone masquera tout de même l’invitation dans l’application installée.
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    window.addEventListener('beforeinstallprompt', handleInstallPrompt);
    window.addEventListener('appinstalled', handleInstalled);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('beforeinstallprompt', handleInstallPrompt);
      window.removeEventListener('appinstalled', handleInstalled);
    };
  }, [officialOrigin]);


  useEffect(() => {
    const workers = navigator.serviceWorker;
    if (!workers) return;
    let controlled = Boolean(workers.controller);
    const onChange = () => {
      if (controlled && document.querySelector('.trainer-app')) setReloadPending(true);
      controlled = Boolean(workers.controller);
    };
    workers.addEventListener('controllerchange', onChange);
    return () => workers.removeEventListener('controllerchange', onChange);
  }, []);

  useEffect(() => {
    if (!needRefresh && !waitingWorker && !reloadPending) return;
    let timer;
    function applyWhenReady() {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (document.documentElement.dataset.trainerDraft === 'true') return;
        if (reloadPending) window.location.reload();
        else if (waitingWorker?.state === 'installed') waitingWorker.postMessage({ type: 'SKIP_WAITING' });
        else updateServiceWorker(true);
      }, 0);
    }
    applyWhenReady();
    window.addEventListener('cp-trainer-draft-state', applyWhenReady);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('cp-trainer-draft-state', applyWhenReady);
    };
  }, [needRefresh, waitingWorker, reloadPending, updateServiceWorker]);

  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId || trackedUsersRef.current.has(userId)) return;

    trackedUsersRef.current.add(userId);
    const accessMode = getAccessMode(window, navigator);
    trackProductEvent('app_opened', accessMode, { access_mode: accessMode }).catch((error) => {
      console.warn('Impossible de journaliser le mode d’accès PWA', error);
    });
  }, [session?.user?.id]);

  const showInstallHint = useMemo(() => shouldShowInstallHint({
    installed: appInstalled,
    dismissedAt,
    cooldownMs: INSTALL_HINT_COOLDOWN_MS,
  }), [appInstalled, dismissedAt]);

  const dismissInstallHint = () => {
    const value = Date.now();
    try {
      window.localStorage.setItem(DISMISSED_KEY, String(value));
    } catch {
      // Le bandeau peut tout de même être fermé si le stockage local est indisponible.
    }
    setDismissedAt(value);
  };

  const install = async () => {
    if (!officialOrigin) return;
    // iOS n'utilise pas le prompt d'installation web standard de façon fiable.
    // On affiche toujours notre procédure pour éviter toute ambiguïté avec l'App Store.
    if (ios) {
      setInstallHelpOpen(true);
      return;
    }
    if (!deferredPrompt) {
      setInstallHelpOpen(true);
      return;
    }
    await deferredPrompt.prompt();
    const choice = await deferredPrompt.userChoice;
    if (choice?.outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  };

  return (
    <div className="pwa-notices" aria-live="polite" aria-atomic="false">
      {(needRefresh || waitingWorker || reloadPending) && document.documentElement.dataset.trainerDraft === 'true' && <div className="pwa-notice" role="status">Une mise à jour est prête. Termine ta saisie pour l’appliquer.</div>}
      {!online && (
        <div className="pwa-notice pwa-notice--offline" role="status">
          <div className="pwa-notice__text">
            <strong>Vous êtes hors connexion.</strong>
            <span>Clementplane nécessite une connexion Internet pour accéder aux données et les modifier.</span>
          </div>
        </div>
      )}



      {session?.user && online && showInstallHint && !needRefresh && mobile && (
        <div className="pwa-notice pwa-notice--install" role="status">
          <div className="pwa-notice__text">
            <strong>Clementplane sur votre téléphone</strong>
            <span>
              {!officialOrigin
                ? 'Pour recevoir les mises à jour, installez Clementplane depuis son adresse officielle : app.clementplane.fr.'
                : installHelpOpen
                ? (ios
                  ? 'Clementplane n’est pas disponible sur l’App Store. Sur iPhone/iPad : ouvrez Clementplane dans Safari, touchez Partager, puis « Sur l’écran d’accueil » et « Ajouter ».'
                  : 'Dans Chrome, ouvrez le menu ⋮ puis choisissez « Installer et créer un raccourci ».'
                )
                : 'Installez Clementplane pour y accéder directement depuis votre écran d’accueil.'}
            </span>
          </div>
          <div className="pwa-notice__actions">
            {!officialOrigin ? (
              <a className="pwa-notice__primary" href={OFFICIAL_APP_URL} referrerPolicy="no-referrer">
                Ouvrir la version officielle
              </a>
            ) : !installHelpOpen && (
              <button type="button" className="pwa-notice__primary" onClick={install}>
                {ios ? 'Voir comment installer' : 'Installer Clementplane'}
              </button>
            )}
            <button type="button" className="pwa-notice__close" onClick={dismissInstallHint} aria-label="Fermer l’aide à l’installation">×</button>
          </div>
        </div>
      )}
    </div>
  );
}
