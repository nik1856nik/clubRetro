import { useEffect, useId, useRef } from 'react';

export default function ConfirmDialog({ title, message, confirmLabel, onConfirm, onCancel }) {
  const dialog = useRef(null);
  const id = useId();

  useEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  function closed(event) {
    const element = event.currentTarget;
    // Strict Mode can reopen the dialog before an earlier close event is delivered.
    if (element.open) return;
    const confirmed = element.returnValue === 'confirm';
    element.returnValue = '';
    onCancel();
    if (confirmed) onConfirm();
  }

  return (
    <dialog ref={dialog} className="confirm-dialog" aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-message`} onClose={closed}>
      <h1 id={`${id}-title`}>{title}</h1>
      <p id={`${id}-message`}>{message}</p>
      <form method="dialog" className="admin-actions">
        <button className="button confirm-cancel" value="cancel" autoFocus>Cancel</button>
        <button className="button button-red" value="confirm">{confirmLabel}</button>
      </form>
    </dialog>
  );
}
