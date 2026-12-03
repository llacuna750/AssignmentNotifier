import { clearToast } from './notifications.js';

const overlay = document.getElementById('delete-confirmation');
const panel = document.getElementById('delete-confirmation')?.querySelector('.delete-confirmation-panel');
const title = document.getElementById('delete-confirmation-title');
const message = document.getElementById('delete-confirmation-message');
const errorMessage = document.getElementById('delete-confirmation-error');
const cancelButton = document.getElementById('delete-confirmation-cancel');
const deleteButton = document.getElementById('delete-confirmation-submit');

let activeResolve = null;
let activeDelete = null;
let returnFocus = null;
let isBusy = false;
let inertBackgroundState = new Map();

function finishConfirmation(result) {
    const resolve = activeResolve;
    clearToast();
    overlay.hidden = true;
    document.removeEventListener('keydown', handleKeydown);
    for (const [element, wasInert] of inertBackgroundState) element.inert = wasInert;
    inertBackgroundState.clear();
    activeResolve = null;
    activeDelete = null;
    isBusy = false;
    cancelButton.disabled = false;
    deleteButton.disabled = false;
    deleteButton.textContent = 'Delete';
    errorMessage.textContent = '';

    if (returnFocus?.isConnected) returnFocus.focus({ preventScroll: true });
    else document.querySelector('[data-view="dashboard"]')?.focus({ preventScroll: true });
    returnFocus = null;
    resolve?.(result);
}

function handleKeydown(event) {
    if (overlay.hidden) return;

    if (event.key === 'Escape') {
        event.preventDefault();
        if (!isBusy) finishConfirmation(false);
        return;
    }

    if (event.key !== 'Tab') return;
    const focusable = [...panel.querySelectorAll('button:not(:disabled)')];
    if (!focusable.length) {
        event.preventDefault();
        panel.focus();
        return;
    }

    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
    }
}

async function performDelete() {
    if (isBusy || !activeDelete) return;

    isBusy = true;
    cancelButton.disabled = true;
    deleteButton.disabled = true;
    deleteButton.textContent = 'Deleting…';
    errorMessage.textContent = '';

    try {
        await activeDelete();
        finishConfirmation(true);
    } catch (error) {
        errorMessage.textContent = error instanceof Error
            ? error.message
            : 'Could not delete this item. Please try again.';
        isBusy = false;
        cancelButton.disabled = false;
        deleteButton.disabled = false;
        deleteButton.textContent = 'Delete';
        deleteButton.focus({ preventScroll: true });
    }
}

if (overlay && panel && title && message && errorMessage && cancelButton && deleteButton) {
    document.body.append(overlay);
    cancelButton.addEventListener('click', () => {
        if (!isBusy) finishConfirmation(false);
    });
    deleteButton.addEventListener('click', () => void performDelete());
    overlay.addEventListener('click', (event) => {
        if (event.target === overlay && !isBusy) finishConfirmation(false);
    });
    overlay.addEventListener('wheel', (event) => {
        if (!panel.contains(event.target)) event.preventDefault();
    }, { passive: false });
}

export function confirmDelete({ itemType, itemName, onDelete }) {
    if (!overlay || !panel || !title || !message || !errorMessage || !cancelButton || !deleteButton) {
        return Promise.reject(new Error('The delete confirmation dialog is unavailable.'));
    }
    if (activeResolve) return Promise.resolve(false);

    clearToast();
    returnFocus = document.activeElement;
    title.textContent = `Delete ${itemType}?`;
    message.textContent = `Are you sure you want to delete “${itemName}”? This cannot be undone.`;
    errorMessage.textContent = '';
    activeDelete = onDelete;
    overlay.hidden = false;
    inertBackgroundState = new Map([...document.body.children]
        .filter((element) => element !== overlay)
        .map((element) => [element, element.inert]));
    for (const element of inertBackgroundState.keys()) element.inert = true;
    cancelButton.disabled = false;
    deleteButton.disabled = false;
    deleteButton.textContent = 'Delete';
    document.addEventListener('keydown', handleKeydown);

    const confirmation = new Promise((resolve) => {
        activeResolve = resolve;
    });
    cancelButton.focus({ preventScroll: true });
    return confirmation;
}
