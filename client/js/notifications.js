const toast = document.getElementById('notification-toast');
const toastMessage = document.getElementById('notification-toast-message');
const closeButton = document.getElementById('notification-toast-close');
const announcementRegion = document.getElementById('notification-announcement');
const toastDuration = 3500;
const supportsPopover = Boolean(toast && typeof toast.showPopover === 'function');

let dismissTimer = 0;
let toastReturnFocus = null;
let toastIsOpen = false;

function clearDismissTimer() {
    window.clearTimeout(dismissTimer);
    dismissTimer = 0;
}

function hideToast({ restoreFocus = false } = {}) {
    if (!toast || !toastMessage) return;

    clearDismissTimer();
    const shouldRestoreFocus = restoreFocus && toast.contains(document.activeElement);
    toast.dataset.visible = 'false';
    if (supportsPopover && toastIsOpen) toast.hidePopover();
    toastIsOpen = false;
    toastMessage.textContent = '';

    if (shouldRestoreFocus) {
        const focusTarget = toastReturnFocus?.isConnected
            ? toastReturnFocus
            : document.querySelector('[data-view="dashboard"]');
        focusTarget?.focus({ preventScroll: true });
    }

    toastReturnFocus = null;
}

function scheduleDismiss() {
    clearDismissTimer();
    if (!toast || toast.contains(document.activeElement)) return;

    dismissTimer = window.setTimeout(() => {
        if (!toast.contains(document.activeElement)) hideToast();
    }, toastDuration);
}

export function clearToast() {
    hideToast();
}

export function showToast(message, tone = 'info') {
    if (!toast || !toastMessage || !closeButton || !announcementRegion || !message) return;

    clearDismissTimer();
    if (!toastIsOpen || !toast.contains(document.activeElement)) {
        toastReturnFocus = document.activeElement;
    }
    toastMessage.textContent = message;
    toast.dataset.tone = tone;
    toast.dataset.visible = 'true';

    if (supportsPopover && !toastIsOpen) {
        toast.showPopover();
        toastIsOpen = true;
    }

    if (typeof announcementRegion.ariaNotify === 'function') {
        announcementRegion.setAttribute('aria-live', 'off');
        announcementRegion.textContent = message;
        announcementRegion.ariaNotify(message);
    } else {
        announcementRegion.setAttribute('aria-live', tone === 'error' ? 'assertive' : 'polite');
        announcementRegion.textContent = '';
        window.requestAnimationFrame(() => {
            announcementRegion.textContent = message;
        });
    }

    scheduleDismiss();
}

closeButton?.addEventListener('click', () => hideToast({ restoreFocus: true }));
toast?.addEventListener('focusin', clearDismissTimer);
toast?.addEventListener('focusout', (event) => {
    if (toast.contains(event.relatedTarget)) return;
    window.setTimeout(scheduleDismiss, 0);
});
