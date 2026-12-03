import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';

export default function TrainerCalendarDialog({ title, children, onClose, portalTarget }) {
  const dialog = useRef(null);
  const close = useRef(null);
  const titleId = useId();
  useEffect(() => {
    const element = dialog.current;
    const previousFocus = document.activeElement;
    const overflow = document.body.style.overflow;
    element.showModal();
    close.current.focus({ preventScroll: true });
    document.body.style.overflow = 'hidden';
    return () => {
      element.close();
      document.body.style.overflow = overflow;
      if (previousFocus?.isConnected) previousFocus.focus({ preventScroll: true });
    };
  }, []);

  function closeOnBackdrop(event) {
    if (event.target !== event.currentTarget) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) onClose();
  }

  return createPortal(
    <dialog ref={dialog} className="planning-day-modal__dialog trainer-calendar-dialog" aria-labelledby={titleId} onCancel={event => { event.preventDefault(); onClose(); }} onClick={closeOnBackdrop}>
      <header className="planning-day-modal__header">
        <h2 id={titleId}>{title}</h2>
        <button ref={close} type="button" className="planning-day-modal__close" onClick={onClose} aria-label="Fermer">×</button>
      </header>
      <div className="planning-day-modal__body">{children}</div>
    </dialog>,
    portalTarget || document.body,
  );
}
