export function notifyTrainerChange(source) {
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('cp-trainer-change', { detail: source }));
}
export function savedTrainerDraft(target) {
  window.dispatchEvent(new CustomEvent('cp-trainer-draft-saved', { detail: target }));
}
