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
const configForm = document.getElementById('messenger-config-form');
const configPageId = document.getElementById('messenger-config-page-id');
const configPageUrl = document.getElementById('messenger-config-page-url');
const configGraphVersion = document.getElementById('messenger-config-graph-version');
const appSecretInput = document.getElementById('messenger-config-app-secret');
const verifyTokenInput = document.getElementById('messenger-config-verify-token');
const pageTokenInput = document.getElementById('messenger-config-page-token');
const appSecretState = document.getElementById('messenger-config-app-secret-state');
const verifyTokenState = document.getElementById('messenger-config-verify-token-state');
const pageTokenState = document.getElementById('messenger-config-page-token-state');
const saveConfigButton = document.getElementById('messenger-config-save');
const testConnectionButton = document.getElementById('messenger-test-connection');
const secretToggleButton = document.getElementById('messenger-secret-toggle');
const webhookCallback = document.getElementById('messenger-webhook-callback');

if (
    openDialogButton && dialog && feedback && connectionState && windowState && lastInbound &&
    linkCode && linkCodeHelp && linkCodeExpiry && messengerPageLink && remindersCheckbox &&
    generateCodeButton && refreshStatusButton && unlinkButton && configForm && configPageId &&
    configPageUrl && configGraphVersion && appSecretInput && verifyTokenInput && pageTokenInput &&
    appSecretState && verifyTokenState && pageTokenState && saveConfigButton &&
    testConnectionButton && secretToggleButton && webhookCallback
) {
    let isMessengerConnected = false;
    let isMessengerConfigured = false;
    let configHasEdits = false;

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

    function setSecretState(input, stateElement, isSaved) {
        stateElement.textContent = isSaved ? 'Saved · hidden' : 'Not saved · required';
        input.required = !isSaved;
    }

    function setStatus(status) {
        isMessengerConfigured = status.configured;
        isMessengerConnected = status.connected;
        connectionState.textContent = status.connected
            ? 'Connected'
            : status.configured ? 'Not connected' : 'Set up your Meta connection';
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
        generateCodeButton.disabled = !status.configured || configHasEdits;
        testConnectionButton.disabled = !status.configured || configHasEdits;
        webhookCallback.textContent = status.webhookCallbackUrl || 'Set the public APP_URL to an HTTPS address';

        setSecretState(appSecretInput, appSecretState, status.credentials.appSecretSaved);
        setSecretState(verifyTokenInput, verifyTokenState, status.credentials.verifyTokenSaved);
        setSecretState(pageTokenInput, pageTokenState, status.credentials.pageAccessTokenSaved);

        if (!configHasEdits) {
            configPageId.value = status.pageId || '';
            configPageUrl.value = status.pageUrl || '';
            configGraphVersion.value = status.graphApiVersion || 'v27.0';
        }
        setMessengerPageUrl(status.pageUrl);

        if (status.connected) {
            linkCodeHelp.textContent = 'Your Messenger account is connected. Generate a new code only if you want to link a different account.';
        } else {
            linkCodeHelp.textContent = 'Generate a code, then send it as a message to your Facebook Page.';
        }
    }

    function clearSecretInputs() {
        appSecretInput.value = '';
        verifyTokenInput.value = '';
        pageTokenInput.value = '';
        if (secretToggleButton.getAttribute('aria-pressed') === 'true') {
            for (const input of [appSecretInput, verifyTokenInput, pageTokenInput]) input.type = 'password';
            secretToggleButton.setAttribute('aria-pressed', 'false');
            secretToggleButton.textContent = 'Show entered secrets';
        }
    }

    function showLinkStatus(status) {
        const messages = {
            linked: ['Messenger is linked to this account. You can enable reminders now.', false],
            already_linked: ['This Messenger account is already linked to another AssignmentNotifier account. Disconnect it from that account first, or use a different Messenger account.', true],
            invalid_code: ['The code received did not match an active link code. Generate a new code and send it by itself to this Page.', true],
            expired: ['The link code expired. Generate a new code and send it to this Page.', true],
            pending: ['No link response has arrived yet. Send the displayed code by itself to this Page, then check again. If you no longer have the code, generate another one. Codes expire after 10 minutes.', false],
            idle: ['No link code has been created yet. Generate one first.', false],
        };
        const [message, isError] = messages[status.linkStatus] || messages.idle;
        showFeedback(message, isError);
    }

    async function refreshStatus(message = '', showLinkResult = false) {
        refreshStatusButton.disabled = true;
        refreshStatusButton.setAttribute('aria-busy', 'true');
        if (showLinkResult) showFeedback('Checking for a Messenger link response…');
        try {
            const result = await requestJson('/status');
            setStatus(result.data);
            if (['linked', 'already_linked', 'invalid_code', 'expired'].includes(result.data.linkStatus)) {
                clearLinkCode();
            }
            if (message) showFeedback(message);
            else if (showLinkResult) showLinkStatus(result.data);
            else if (!result.data.configured) showFeedback('Enter and save your Meta connection values to continue.');
            else showFeedback('Messenger settings loaded.');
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
        showFeedback('Loading Messenger settings…');
        void refreshStatus();
    });

    dialog.querySelector('[data-close-messenger-dialog]')?.addEventListener('click', () => dialog.close());
    dialog.addEventListener('click', (event) => {
        if (event.target === dialog) dialog.close();
    });

    for (const input of [configPageId, configPageUrl, configGraphVersion, appSecretInput, verifyTokenInput, pageTokenInput]) {
        input.addEventListener('input', () => {
            configHasEdits = true;
            testConnectionButton.disabled = !isMessengerConfigured || configHasEdits;
            generateCodeButton.disabled = !isMessengerConfigured || configHasEdits;
        });
    }

    secretToggleButton.addEventListener('click', () => {
        const shouldShow = secretToggleButton.getAttribute('aria-pressed') !== 'true';
        for (const input of [appSecretInput, verifyTokenInput, pageTokenInput]) {
            input.type = shouldShow ? 'text' : 'password';
        }
        secretToggleButton.setAttribute('aria-pressed', String(shouldShow));
        secretToggleButton.textContent = shouldShow ? 'Hide entered secrets' : 'Show entered secrets';
    });

    configForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        saveConfigButton.disabled = true;
        saveConfigButton.setAttribute('aria-busy', 'true');
        showFeedback('Saving your Messenger settings…');
        try {
            const payload = Object.fromEntries(new FormData(configForm).entries());
            const result = await requestJson('/config', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
            });
            clearSecretInputs();
            configHasEdits = false;
            setStatus(result.data);
            showFeedback('Settings saved. Secret values are encrypted and will stay hidden.');
        } catch (error) {
            showFeedback(error instanceof Error ? error.message : 'Could not save Messenger settings.', true);
        } finally {
            saveConfigButton.disabled = false;
            saveConfigButton.removeAttribute('aria-busy');
        }
    });

    testConnectionButton.addEventListener('click', async () => {
        testConnectionButton.disabled = true;
        testConnectionButton.setAttribute('aria-busy', 'true');
        showFeedback('Testing your Meta connection…');
        try {
            const result = await requestJson('/test-connection', { method: 'POST' });
            const test = result.data;
            if (test.pageMessagesSubscribed === true) {
                const readyMessage = test.readyToLink
                    ? ' Your saved Verify Token and local webhook settings are ready.'
                    : ' Check the webhook URL and saved Verify Token below.';
                showFeedback(`Page access verified${test.pageName ? ` for ${test.pageName}` : ''}. The Page is subscribed to messages.${readyMessage} Confirm the callback URL and Verify Token in Meta Webhooks.`);
            } else if (test.pageMessagesSubscribed === false) {
                showFeedback('Page access verified, but messages is not subscribed at both the Meta app and Facebook Page levels.', true);
            } else {
                showFeedback(test.subscriptionCheckMessage || 'Page access verified, but the Page messages subscription could not be checked.', true);
            }
            if (!test.webhookCallbackUrl) {
                showFeedback('Set APP_URL to your public HTTPS address before configuring the Meta webhook callback.', true);
            } else {
                webhookCallback.textContent = test.webhookCallbackUrl;
            }
        } catch (error) {
            showFeedback(error instanceof Error ? error.message : 'Meta connection test failed.', true);
        } finally {
            testConnectionButton.disabled = !isMessengerConfigured || configHasEdits;
            testConnectionButton.removeAttribute('aria-busy');
        }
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
            showFeedback('Code created. Send it to your Page, then check the Messenger connection.');
        } catch (error) {
            showFeedback(error instanceof Error ? error.message : 'Could not create a link code.', true);
        } finally {
            generateCodeButton.disabled = !isMessengerConfigured || configHasEdits;
            generateCodeButton.removeAttribute('aria-busy');
        }
    });

    refreshStatusButton.addEventListener('click', () => {
        void refreshStatus('', true);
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
            showFeedback('Messenger disconnected and reminders disabled. Your Meta settings remain saved.');
        } catch (error) {
            showFeedback(error instanceof Error ? error.message : 'Could not disconnect Messenger.', true);
        } finally {
            unlinkButton.disabled = false;
        }
    });
}
