import { useCallback, useEffect, useRef } from 'react';
import { useBlocker, useLocation } from 'react-router-dom';

const editable = 'form:not(.tn-filters), [data-trainer-editor], .trainer-proposal-card';
const message = 'Tu as des modifications en cours. Quitter cette page et perdre la saisie ?';

export default function TrainerDraftGuard() {
  const { pathname, search } = useLocation();
  const dirty = useRef(new Set());
  const update = useCallback(() => {
    for (const element of dirty.current) if (!element.isConnected) dirty.current.delete(element);
    const value = dirty.current.size > 0;
    if (value) document.documentElement.dataset.trainerDraft = 'true';
    else delete document.documentElement.dataset.trainerDraft;
    window.dispatchEvent(new Event('cp-trainer-draft-state'));
  }, []);
  const clear = useCallback(() => { dirty.current.clear(); update(); }, [update]);
  const blocker = useBlocker(useCallback(({currentLocation, nextLocation}) => dirty.current.size > 0 &&
    (currentLocation.pathname !== nextLocation.pathname || currentLocation.search !== nextLocation.search), []));
  useEffect(() => {
    if (blocker.state !== 'blocked') return;
    if (window.confirm(message)) { clear(); blocker.proceed(); } else blocker.reset();
  }, [blocker, clear]);
  useEffect(() => {
    const main = document.querySelector('.trainer-app .app-main');
    const changedInput = event => {
      const field = event.target;
      const container = field.closest(editable);
      if (!container || !field.matches('input,select,textarea,[contenteditable="true"]') || field.closest('[data-trainer-filter]')) return;
      dirty.current.add(container);
      update();
    };
    const saved = event => {
      const form = event.detail;
      if (form instanceof Element) {
        const scope = form.closest(editable) || form;
        dirty.current.delete(scope);
      }
      update();
    };
    const observe = new MutationObserver(() => { if ([...dirty.current].some(e => !e.isConnected)) update(); });
    if (main) observe.observe(main, { childList: true, subtree: true });
    const beforeUnload = event => {
      if (dirty.current.size) { event.preventDefault(); event.returnValue = ''; }
    };
    main?.addEventListener('input', changedInput);
    main?.addEventListener('change', changedInput);
    window.addEventListener('beforeunload', beforeUnload);
    window.addEventListener('cp-trainer-draft-saved', saved);
    return () => {
      main?.removeEventListener('input', changedInput);
      main?.removeEventListener('change', changedInput);
      window.removeEventListener('beforeunload', beforeUnload);
      window.removeEventListener('cp-trainer-draft-saved', saved);
      observe.disconnect();
      clear();
    };
  }, [pathname, search, update, clear]);
  return null;
}
