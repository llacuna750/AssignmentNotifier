const apiBaseUrl = `${window.API_BASE_URL}/api/v1/messenger`;
const openDialogButton = document.getElementById('open-messenger-dialog');
const dialog = document.getElementById('messenger-dialog');
const feedback = document.getElementById('messenger-feedback');
const connectionState = document.getElementById('messenger-connection-state');
const windowState = document.getElementById('messenger-window-state');
const lastInbound = document.getElementById('messenger-last-inbound');
const linkCode = document.getElementById('messenger-link-code');
const linkCodeHelp = document.getElementById('messenger-code-help');
const linkCodeExpiry = document.getElementById('messenger-code-expiry');
const messengerPageLink = document.getElementById('messenger-page-link');
const remindersCheckbox = document.getElementById('messenger-reminders-enabled');
const generateCodeButton = document.getElementById('messenger-generate-code');
const refreshStatusButton = document.getElementById('messenger-refresh-status');
const unlinkButton = document.getElementById('messenger-unlink');

if (
    openDialogButton && dialog && feedback && connectionState && windowState && lastInbound &&
    linkCode && linkCodeHelp && linkCodeExpiry && messengerPageLink && remindersCheckbox &&
    generateCodeButton && refreshStatusButton && unlinkButton
) {
    let isMessengerConnected = false;

    async function requestJson(path, options = {}) {
        const response = await fetch(`${apiBaseUrl}${path}`, {
            credentials: 'include',
            ...options,
        });
        const result = await response.json().catch(() => null);
        if (!response.ok) {
            throw new Error(result?.message || 'Messenger settings could not be updated.');
        }
        return result;
    }

    function showFeedback(message, isError = false) {
        feedback.textContent = message;
        feedback.dataset.state = isError ? 'error' : 'info';
    }

    function clearLinkCode() {
        linkCode.textContent = '';
        linkCode.hidden = true;
        linkCodeExpiry.textContent = '';
        linkCodeExpiry.hidden = true;
        messengerPageLink.removeAttribute('href');
        messengerPageLink.hidden = true;
    }

    function setMessengerPageUrl(pageUrl) {
        try {
            const parsedUrl = pageUrl ? new URL(pageUrl) : null;
            if (parsedUrl?.protocol !== 'https:') throw new Error('Use an HTTPS Page URL.');
            messengerPageLink.href = parsedUrl.href;
            messengerPageLink.hidden = false;
            return true;
        } catch {
            messengerPageLink.removeAttribute('href');
            messengerPageLink.hidden = true;
            return false;
        }
    }

    function setStatus(status) {
        isMessengerConnected = status.connected;
        connectionState.textContent = status.connected ? 'Connected' : 'Not connected';
        windowState.textContent = !status.connected
            ? 'Connect Messenger to check the window'
            : status.standardWindowOpen
                ? 'Open — reminders can be sent now'
                : 'Closed — message your Page to reopen it';
        lastInbound.textContent = status.lastInboundAt
            ? `${status.lastInboundAt} PHT`
            : 'Not recorded';

        remindersCheckbox.checked = status.remindersEnabled;
        remindersCheckbox.disabled = !status.connected;
        unlinkButton.hidden = !status.connected;
        generateCodeButton.textContent = status.connected ? 'Generate a new link code' : 'Generate link code';

        setMessengerPageUrl(status.pageUrl);
        if (status.connected) {
            linkCodeHelp.textContent = 'Your Messenger account is connected. Generate a new code only if you want to link a different account.';
        } else {
            linkCodeHelp.textContent = 'Generate a code, then send it as a message to your Facebook Page.';
        }
    }

    async function refreshStatus(message = '') {
        refreshStatusButton.disabled = true;
        refreshStatusButton.setAttribute('aria-busy', 'true');
        try {
            const result = await requestJson('/status');
            setStatus(result.data);
            if (result.data.connected) {
                clearLinkCode();
                setMessengerPageUrl(result.data.pageUrl);
            }
            if (!result.data.configured) {
                showFeedback('Messenger setup is incomplete. Configure the Meta Page and webhook values on the server.', true);
            } else if (message) showFeedback(message);
            else showFeedback('Messenger status updated.');
        } catch (error) {
            showFeedback(error instanceof Error ? error.message : 'Could not load Messenger status.', true);
        } finally {
            refreshStatusButton.disabled = false;
            refreshStatusButton.removeAttribute('aria-busy');
        }
    }

    openDialogButton.addEventListener('click', () => {
        const navigation = openDialogButton.closest('nav');
        if (navigation?.matches(':popover-open')) navigation.hidePopover();
        if (!dialog.open) dialog.showModal();
        showFeedback('Loading Messenger status…');
        void refreshStatus();
    });

    dialog.querySelector('[data-close-messenger-dialog]')?.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
    });

    generateCodeButton.addEventListener('click', async () => {
        generateCodeButton.disabled = true;
        generateCodeButton.setAttribute('aria-busy', 'true');
        clearLinkCode();
        showFeedback('Creating a one-time link code…');
        try {
            const result = await requestJson('/link-challenges', { method: 'POST' });
            const challenge = result.data;
            linkCode.textContent = challenge.code;
            linkCode.hidden = false;
            linkCodeExpiry.textContent = `Expires ${challenge.expiresAt} PHT`;
            linkCodeExpiry.hidden = false;
            linkCodeHelp.textContent = 'Send this code by itself as a Messenger message to your Facebook Page.';

            setMessengerPageUrl(challenge.pageUrl);
            showFeedback('Code created. Send it to your Page, then check the connection.');
        } catch (error) {
            showFeedback(error instanceof Error ? error.message : 'Could not create a link code.', true);
        } finally {
            generateCodeButton.disabled = false;
            generateCodeButton.removeAttribute('aria-busy');
        }
    });

    refreshStatusButton.addEventListener('click', () => {
        void refreshStatus('Messenger status updated.');
    });

    remindersCheckbox.addEventListener('change', async () => {
        const requestedValue = remindersCheckbox.checked;
        remindersCheckbox.disabled = true;
        showFeedback(requestedValue ? 'Enabling Messenger reminders…' : 'Disabling Messenger reminders…');
        try {
            const result = await requestJson('/reminders', {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ enabled: requestedValue }),
            });
            setStatus(result.data);
            showFeedback(requestedValue ? 'Messenger reminders enabled.' : 'Messenger reminders disabled.');
        } catch (error) {
            await refreshStatus(error instanceof Error ? error.message : 'Could not update Messenger reminders.');
        } finally {
            remindersCheckbox.disabled = !isMessengerConnected;
        }
    });

    unlinkButton.addEventListener('click', async () => {
        if (!window.confirm('Disconnect Messenger and turn off assignment reminders?')) return;

        unlinkButton.disabled = true;
        showFeedback('Disconnecting Messenger…');
        try {
            const result = await requestJson('/link', { method: 'DELETE' });
            setStatus(result.data);
            clearLinkCode();
            showFeedback('Messenger disconnected and reminders disabled.');
        } catch (error) {
            showFeedback(error instanceof Error ? error.message : 'Could not disconnect Messenger.', true);
        } finally {
            unlinkButton.disabled = false;
        }
    });
}
