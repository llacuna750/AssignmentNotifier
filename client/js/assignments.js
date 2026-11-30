const apiBaseUrl = 'http://localhost:3000';
const openButton = document.getElementById('open-assignment-dialog');
const dialog = document.getElementById('assignment-dialog');
const dialogTitle = document.getElementById('assignment-dialog-title');
const form = document.getElementById('create-assignment-form');
const titleInput = document.getElementById('assignment-title');
const dueDateInput = document.getElementById('assignment-due-date');
const subjectSelect = document.getElementById('assignment-subject');
const instructorField = document.getElementById('assignment-instructor-field');
const instructorInput = document.getElementById('assignment-instructor');
const statusField = document.getElementById('assignment-status-field');
const statusSelect = document.getElementById('assignment-status');
const dialogStatus = document.getElementById('assignment-dialog-status');
const submitButton = document.getElementById('create-assignment-submit');
const feedbackNodes = [
    document.getElementById('dashboard-assignment-feedback'),
    document.getElementById('all-assignment-feedback'),
].filter(Boolean);
const assignmentLists = [
    document.getElementById('dashboard-assignment-list'),
    document.getElementById('all-assignment-list'),
].filter(Boolean);

if (
    openButton && dialog && dialogTitle && form && titleInput && dueDateInput && subjectSelect &&
    instructorField && instructorInput && statusField && statusSelect && dialogStatus && submitButton &&
    assignmentLists.length
) {
    const allowedStatuses = new Set(['pending', 'in_progress', 'completed']);
    const pendingAssignmentIds = new Set();
    let subjects = [];
    let assignments = [];
    let editingAssignment = null;
    let isSaving = false;
    let feedbackTimer = 0;

    async function requestJson(path, options = {}) {
        const response = await fetch(`${apiBaseUrl}${path}`, {
            credentials: 'include',
            ...options,
        });
        const result = await response.json().catch(() => null);

        if (!response.ok) {
            throw new Error(result?.message || 'The request could not be completed. Please try again.');
        }

        return result;
    }

    function normalizeStatus(value) {
        const status = String(value || 'pending').toLowerCase();
        return allowedStatuses.has(status) ? status : 'pending';
    }

    function updateSubjectOptions() {
        const selectedValue = subjectSelect.value;
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.disabled = true;
        placeholder.defaultSelected = true;
        placeholder.textContent = 'Select subject';
        subjectSelect.replaceChildren(placeholder);

        for (const subject of subjects) {
            const option = document.createElement('option');
            option.value = String(subject.id);
            option.textContent = subject.title;
            subjectSelect.append(option);
        }

        subjectSelect.value = subjects.some((subject) => String(subject.id) === selectedValue)
            ? selectedValue
            : '';
    }

    async function loadSubjects() {
        const result = await requestJson('/api/v1/subjects');
        if (!Array.isArray(result?.data)) throw new Error('Could not load your subjects.');

        subjects = result.data;
        updateSubjectOptions();
        return subjects;
    }

    async function loadAssignments() {
        const result = await requestJson('/api/v1/assignments');
        if (!Array.isArray(result)) throw new Error('Could not load your assignments.');
        return result;
    }

    function getSubjectFor(assignment) {
        if (assignment.subject) return assignment.subject;
        return subjects.find((subject) => String(subject.id) === String(assignment.subject_id)) || null;
    }

    function getSelectedSubject(assignment = editingAssignment) {
        return subjects.find((subject) => String(subject.id) === subjectSelect.value)
            || (assignment?.subject && String(assignment.subject.id) === subjectSelect.value
                ? assignment.subject
                : null);
    }

    function updateInstructorPreview() {
        const selectedSubject = getSelectedSubject();
        instructorInput.value = selectedSubject?.instructor || '';
    }

    function getSubjectImage(subject, fallbackImage) {
        if (fallbackImage) return fallbackImage;
        if (!subject?.logo_path) return './images/logo-titleApp.svg';

        try {
            const logoUrl = new URL(subject.logo_path, apiBaseUrl);
            if (logoUrl.origin !== new URL(apiBaseUrl).origin) return './images/logo-titleApp.svg';
            if (!logoUrl.pathname.startsWith('/uploads/subjects/')) return './images/logo-titleApp.svg';
            return logoUrl.href;
        } catch {
            return './images/logo-titleApp.svg';
        }
    }

    function toDateInputValue(value) {
        const match = String(value ?? '').match(/^(\d{4}-\d{2}-\d{2})/);
        return match ? match[1] : '';
    }

    function formatDueDate(value) {
        const dateValue = toDateInputValue(value);
        const dateParts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue);
        if (!dateParts) return 'Date not set';

        const localDate = new Date(Number(dateParts[1]), Number(dateParts[2]) - 1, Number(dateParts[3]));
        return new Intl.DateTimeFormat(undefined, {
            month: 'short',
            day: 'numeric',
            year: 'numeric',
        }).format(localDate);
    }

    function getStatusLabel(status) {
        return {
            pending: 'Pending',
            in_progress: 'In Progress',
            completed: 'Completed',
        }[normalizeStatus(status)];
    }

    function getStatusIcon(status) {
        return {
            pending: './images/pending-icon.svg',
            in_progress: './images/play-icon.svg',
            completed: './images/completed-icon.svg',
        }[normalizeStatus(status)];
    }

    function createActionButton(source, label, action, modifier = '') {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `assignment-action-button${modifier ? ` ${modifier}` : ''}`;
        button.dataset.assignmentAction = action;
        button.dataset.stanaEffect = '';
        button.setAttribute('aria-label', label);
        button.title = label;

        const image = document.createElement('img');
        image.src = source;
        image.alt = '';
        button.append(image);
        return button;
    }

    function createAssignmentActions(assignment) {
        const status = normalizeStatus(assignment.status);
        const actions = [
            createActionButton('./images/edit-icon.svg', 'Update assignment', 'edit'),
            createActionButton('./images/delete-icon.svg', 'Delete assignment', 'delete'),
        ];

        if (status === 'pending') {
            actions.push(createActionButton(
                './images/play-icon.svg',
                'Start assignment',
                'start',
                'assignment-start-button',
            ));
        } else if (status === 'in_progress') {
            actions.push(
                createActionButton('./images/check-icon.svg', 'Complete assignment', 'complete', 'assignment-action-button--complete'),
                createActionButton('./images/cancel-icon.svg', 'Cancel progress and return to Pending', 'cancel', 'assignment-action-button--cancel'),
            );
        }

        return actions;
    }

    function createAssignmentCard(assignment) {
        const subject = getSubjectFor(assignment);
        const status = normalizeStatus(assignment.status);
        const card = document.createElement('article');
        card.className = 'sample-data';
        card.dataset.assignmentCard = '';
        card.dataset.assignmentStatus = status;
        if (assignment.id != null) card.dataset.assignmentId = String(assignment.id);

        const info = document.createElement('div');
        info.className = 'info-status';

        const assignmentCopy = document.createElement('div');
        assignmentCopy.className = 'sub-img-tAss-ins-due';

        const subjectImage = document.createElement('img');
        subjectImage.className = 'assignment-profile-logo';
        subjectImage.src = getSubjectImage(subject, assignment.sampleImage);
        subjectImage.alt = subject?.title ? `${subject.title} subject` : '';
        subjectImage.addEventListener('error', () => {
            subjectImage.onerror = null;
            subjectImage.src = './images/logo-titleApp.svg';
        }, { once: true });

        const copy = document.createElement('div');
        const title = document.createElement('h5');
        title.className = 'subject-title-assignment';
        const assignmentTitle = assignment.title || 'Untitled assignment';
        title.textContent = subject?.title ? `${subject.title}: ${assignmentTitle}` : assignmentTitle;

        const instructor = document.createElement('p');
        instructor.className = 'instructor';
        instructor.textContent = subject?.instructor || assignment.instructor || '';

        const dueDate = document.createElement('p');
        dueDate.className = 'due-date';
        const dueDateLabel = document.createElement('span');
        dueDateLabel.textContent = 'Due date: ';
        dueDate.append(dueDateLabel, formatDueDate(assignment.due_date));

        copy.append(title, instructor, dueDate);
        assignmentCopy.append(subjectImage, copy);

        const logoStatus = document.createElement('div');
        logoStatus.className = 'logo-status';

        const statusEffect = document.createElement('div');
        statusEffect.className = 'status-effect';
        statusEffect.setAttribute('aria-hidden', 'true');
        statusEffect.hidden = status !== 'pending';
        const sleepAnimation = document.createElement('div');
        sleepAnimation.className = 'sleep-animation';
        for (let index = 1; index <= 4; index += 1) {
            const z = document.createElement('div');
            z.className = `z z-${index}`;
            z.textContent = 'Z';
            sleepAnimation.append(z);
        }
        statusEffect.append(sleepAnimation);

        const statusBadge = document.createElement('div');
        statusBadge.className = 'clock-icon-pending';
        statusBadge.dataset.status = status;
        const statusIcon = document.createElement('img');
        statusIcon.src = getStatusIcon(status);
        statusIcon.alt = '';
        statusIcon.setAttribute('aria-hidden', 'true');
        const statusLabel = document.createElement('p');
        const statusText = document.createElement('b');
        statusText.textContent = getStatusLabel(status);
        statusLabel.append(statusText);
        statusBadge.append(statusIcon, statusLabel);
        logoStatus.append(statusEffect, statusBadge);
        info.append(assignmentCopy, logoStatus);

        const actions = document.createElement('div');
        actions.className = 'start-action';
        actions.append(...createAssignmentActions(assignment));

        card.append(info, actions);
        return card;
    }

    function updateAssignmentStats() {
        const counts = {
            total: assignments.length,
            pending: assignments.filter((item) => normalizeStatus(item.status) === 'pending').length,
            inProgress: assignments.filter((item) => normalizeStatus(item.status) === 'in_progress').length,
            completed: assignments.filter((item) => normalizeStatus(item.status) === 'completed').length,
        };

        const statTargets = [
            ['total-task', counts.total],
            ['pending-task', counts.pending],
            ['in-progress-task', counts.inProgress],
            ['completed-task', counts.completed],
        ];
        for (const [id, count] of statTargets) {
            const target = document.getElementById(id);
            if (target) target.textContent = String(count);
        }
    }

    function createEmptyState() {
        const emptyState = document.createElement('p');
        emptyState.className = 'assignment-empty-state';
        emptyState.textContent = 'No assignments yet. Add one to get started.';
        return emptyState;
    }

    function renderAssignments() {
        for (const list of assignmentLists) {
            list.replaceChildren();

            if (!assignments.length) {
                list.append(createEmptyState());
                continue;
            }

            for (const assignment of assignments) list.append(createAssignmentCard(assignment));
        }
        updateAssignmentStats();
    }

    function showFeedback(message) {
        window.clearTimeout(feedbackTimer);
        feedbackNodes.forEach((node) => { node.textContent = message; });
        if (message) {
            feedbackTimer = window.setTimeout(() => {
                feedbackNodes.forEach((node) => { node.textContent = ''; });
            }, 5000);
        }
    }

    function findAssignmentCards(id) {
        return [...document.querySelectorAll('[data-assignment-card]')]
            .filter((card) => card.dataset.assignmentId === String(id));
    }

    function updateAssignmentStatusInCards(assignment) {
        const status = normalizeStatus(assignment.status);
        for (const card of findAssignmentCards(assignment.id)) {
            card.dataset.assignmentStatus = status;
            const badge = card.querySelector('.clock-icon-pending');
            if (badge) {
                badge.dataset.status = status;
                const icon = badge.querySelector('img');
                const label = badge.querySelector('b');
                if (icon) icon.src = getStatusIcon(status);
                if (label) label.textContent = getStatusLabel(status);
            }

            const statusEffect = card.querySelector('.status-effect');
            if (statusEffect) statusEffect.hidden = status !== 'pending';
        }
        updateAssignmentStats();
    }

    function updateAssignmentActionsInCards(assignment) {
        for (const card of findAssignmentCards(assignment.id)) {
            const actions = card.querySelector('.start-action');
            if (actions) actions.replaceChildren(...createAssignmentActions(assignment));
        }
    }

    function replaceAssignmentInState(updatedAssignment) {
        assignments = assignments.map((assignment) => (
            String(assignment.id) === String(updatedAssignment.id) ? updatedAssignment : assignment
        ));
    }

    function removeAssignmentCards(id) {
        for (const list of assignmentLists) {
            for (const card of list.querySelectorAll('[data-assignment-card]')) {
                if (card.dataset.assignmentId === String(id)) card.remove();
            }
            if (!list.querySelector('[data-assignment-card]')) list.replaceChildren(createEmptyState());
        }
    }

    function createSampleAssignment() {
        return {
            id: 'sample-physics-assignment',
            title: 'Mass-energy equivalence (E = mc\u00B2)',
            due_date: '2026-11-03',
            status: 'pending',
            subject_id: 'sample-physics',
            subject: {
                id: 'sample-physics',
                title: 'Physics & Theoretical Science',
                instructor: 'Albert Einstein',
            },
            sampleImage: './images/drVegapunk.jpeg',
            localOnly: true,
        };
    }

    async function initializeAssignments() {
        const [subjectsResult, assignmentsResult] = await Promise.allSettled([
            loadSubjects(),
            loadAssignments(),
        ]);

        if (subjectsResult.status === 'rejected') subjects = [];
        assignments = assignmentsResult.status === 'fulfilled' ? assignmentsResult.value : [];
        if (new URLSearchParams(window.location.search).get('sampleAssignment') === '1') {
            assignments = [createSampleAssignment(), ...assignments];
        }
        renderAssignments();
    }

    function waitForStanaEffect(control) {
        if (!control || !control.isConnected || !control.classList.contains('is-stana-clicking')) {
            return Promise.resolve();
        }

        const helper = control.querySelector(':scope > .stana-click-effect__helper');
        if (!helper) return Promise.resolve();

        return new Promise((resolve) => {
            let timeoutId = 0;
            const finish = () => {
                helper.removeEventListener('animationend', handleAnimationEnd);
                window.clearTimeout(timeoutId);
                resolve();
            };
            const handleAnimationEnd = (event) => {
                if (event.target === helper && event.animationName === 'stana-helper-fade') finish();
            };
            helper.addEventListener('animationend', handleAnimationEnd);
            timeoutId = window.setTimeout(finish, 500);
        });
    }

    async function saveAssignmentChanges(assignment, changes) {
        const subject = changes.subject || getSubjectFor(assignment);
        const updatedValues = {
            ...assignment,
            ...changes,
            subject,
            subject_id: subject?.id ?? changes.subject_id ?? assignment.subject_id,
            status: normalizeStatus(changes.status ?? assignment.status),
        };

        if (assignment.localOnly) return updatedValues;

        const result = await requestJson(`/api/v1/assignments/${encodeURIComponent(assignment.id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                title: updatedValues.title,
                due_date: toDateInputValue(updatedValues.due_date),
                subject_id: Number(updatedValues.subject_id),
                status: updatedValues.status,
            }),
        });

        if (!result?.data) throw new Error('No updated assignment data was returned.');
        return { ...updatedValues, ...result.data, subject };
    }

    async function changeAssignmentStatus(assignment, nextStatus, control) {
        const id = String(assignment.id);
        if (pendingAssignmentIds.has(id)) return;

        const currentStatus = normalizeStatus(assignment.status);
        const validTransition =
            (currentStatus === 'pending' && nextStatus === 'in_progress') ||
            (currentStatus === 'in_progress' && (nextStatus === 'completed' || nextStatus === 'pending'));
        if (!validTransition) return;

        pendingAssignmentIds.add(id);
        const effectFinished = waitForStanaEffect(control);
        try {
            const current = assignments.find((item) => String(item.id) === id);
            if (!current) return;

            const updated = await saveAssignmentChanges(current, { status: nextStatus });
            replaceAssignmentInState(updated);
            updateAssignmentStatusInCards(updated);
            await effectFinished;
            updateAssignmentActionsInCards(updated);
        } catch (error) {
            showFeedback(error instanceof Error ? error.message : 'Could not update assignment status.');
        } finally {
            pendingAssignmentIds.delete(id);
        }
    }

    async function deleteAssignment(assignment, control) {
        const id = String(assignment.id);
        if (pendingAssignmentIds.has(id)) return;
        if (!window.confirm(`Delete "${assignment.title}"? This cannot be undone.`)) return;

        pendingAssignmentIds.add(id);
        const effectFinished = waitForStanaEffect(control);
        try {
            if (!assignment.localOnly) {
                await requestJson(`/api/v1/assignments/${encodeURIComponent(assignment.id)}`, {
                    method: 'DELETE',
                });
            }

            assignments = assignments.filter((item) => String(item.id) !== id);
            updateAssignmentStats();
            await effectFinished;
            removeAssignmentCards(id);
        } catch (error) {
            showFeedback(error instanceof Error ? error.message : 'Could not delete this assignment.');
        } finally {
            pendingAssignmentIds.delete(id);
        }
    }

    function addSubjectOption(subject) {
        if (!subject || subjects.some((item) => String(item.id) === String(subject.id))) return;

        const option = document.createElement('option');
        option.value = String(subject.id);
        option.textContent = subject.title;
        subjectSelect.append(option);
    }

    async function openAssignmentDialog(assignment = null) {
        editingAssignment = assignment;
        form.reset();
        titleInput.setCustomValidity('');
        dialogStatus.textContent = '';
        dialogTitle.textContent = assignment ? 'Update Assignment' : 'Create Assignment';
        submitButton.textContent = assignment ? 'Save Changes' : 'Create Assignment';
        instructorField.hidden = !assignment;
        statusField.hidden = !assignment;
        statusSelect.value = assignment ? normalizeStatus(assignment.status) : 'pending';
        titleInput.value = assignment?.title || '';
        dueDateInput.value = toDateInputValue(assignment?.due_date);
        dialog.showModal();
        titleInput.focus();

        try {
            await loadSubjects();
            const currentSubject = assignment ? getSubjectFor(assignment) : null;
            addSubjectOption(currentSubject);

            if (assignment) {
                subjectSelect.value = String(assignment.subject_id ?? currentSubject?.id ?? '');
                statusSelect.value = normalizeStatus(assignment.status);
                instructorInput.value = currentSubject?.instructor || assignment.instructor || '';
            } else if (subjects.length === 0) {
                dialogStatus.textContent = 'Create a subject before adding an assignment.';
            }
        } catch (error) {
            if (assignment?.localOnly && assignment.subject) {
                subjects = [];
                updateSubjectOptions();
                addSubjectOption(assignment.subject);
                subjectSelect.value = String(assignment.subject.id);
                instructorInput.value = assignment.subject.instructor || '';
            } else {
                dialogStatus.textContent = error instanceof Error
                    ? error.message
                    : 'Could not load your subjects. Please try again.';
            }
        }
    }

    function showInstructorForSelectedSubject() {
        instructorInput.value = getSelectedSubject()?.instructor || '';
    }

    async function createAssignment(values, subject) {
        const result = await requestJson('/api/v1/assignments', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                title: values.title,
                due_date: values.due_date,
                subject_id: Number(subject.id),
            }),
        });

        if (!result?.data) throw new Error('No assignment data was returned.');
        return {
            ...result.data,
            title: result.data.title || values.title,
            due_date: result.data.due_date || values.due_date,
            status: normalizeStatus(result.data.status),
            subject_id: result.data.subject_id ?? subject.id,
            subject,
        };
    }

    function updateAssignmentInState(updatedAssignment) {
        assignments = assignments.map((assignment) => (
            String(assignment.id) === String(updatedAssignment.id) ? updatedAssignment : assignment
        ));
    }

    openButton.addEventListener('click', () => { void openAssignmentDialog(); });
    subjectSelect.addEventListener('change', showInstructorForSelectedSubject);
    titleInput.addEventListener('input', () => titleInput.setCustomValidity(''));

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        dialogStatus.textContent = '';
        titleInput.setCustomValidity(titleInput.value.trim() ? '' : 'Enter an assignment title.');
        if (!form.reportValidity()) return;

        const selectedSubject = getSelectedSubject();
        if (!selectedSubject) {
            dialogStatus.textContent = 'Choose a subject for this assignment.';
            subjectSelect.focus();
            return;
        }

        isSaving = true;
        submitButton.disabled = true;
        submitButton.textContent = editingAssignment ? 'Saving...' : 'Creating...';

        const values = {
            title: titleInput.value.trim(),
            due_date: dueDateInput.value,
            subject_id: selectedSubject.id,
            status: editingAssignment ? normalizeStatus(statusSelect.value) : 'pending',
            subject: selectedSubject,
        };

        try {
            if (editingAssignment) {
                const updated = await saveAssignmentChanges(editingAssignment, values);
                updateAssignmentInState(updated);
            } else {
                const created = await createAssignment(values, selectedSubject);
                assignments = [created, ...assignments];
            }

            showFeedback('');
            renderAssignments();
            dialog.close();
        } catch (error) {
            dialogStatus.textContent = error instanceof Error
                ? error.message
                : 'Could not save this assignment. Please try again.';
        } finally {
            isSaving = false;
            submitButton.disabled = false;
            submitButton.textContent = editingAssignment ? 'Save Changes' : 'Create Assignment';
        }
    });

    dialog.querySelectorAll('[data-close-assignment-dialog]').forEach((button) => {
        button.addEventListener('click', () => {
            if (!isSaving) dialog.close();
        });
    });

    dialog.addEventListener('click', (event) => {
        if (event.target === dialog && !isSaving) dialog.close();
    });

    dialog.addEventListener('cancel', (event) => {
        if (isSaving) event.preventDefault();
    });

    dialog.addEventListener('close', () => {
        form.reset();
        dialogStatus.textContent = '';
        titleInput.setCustomValidity('');
        editingAssignment = null;
        instructorField.hidden = true;
        statusField.hidden = true;
        dialogTitle.textContent = 'Create Assignment';
        submitButton.disabled = false;
        submitButton.textContent = 'Create Assignment';
    });

    document.addEventListener('click', (event) => {
        if (!(event.target instanceof Element)) return;
        const control = event.target.closest('.start-action > [data-assignment-action]');
        const card = control?.closest('[data-assignment-card]');
        if (!control || !card) return;

        const assignment = assignments.find((item) => String(item.id) === card.dataset.assignmentId);
        if (!assignment || pendingAssignmentIds.has(String(assignment.id))) return;

        // Let the delegated Stana listener handle this click before an action changes the card DOM.
        queueMicrotask(() => {
            const current = assignments.find((item) => String(item.id) === String(assignment.id));
            if (!current) return;

            switch (control.dataset.assignmentAction) {
                case 'edit':
                    void openAssignmentDialog(current);
                    break;
                case 'delete':
                    void deleteAssignment(current, control);
                    break;
                case 'start':
                    void changeAssignmentStatus(current, 'in_progress', control);
                    break;
                case 'complete':
                    void changeAssignmentStatus(current, 'completed', control);
                    break;
                case 'cancel':
                    void changeAssignmentStatus(current, 'pending', control);
                    break;
                default:
                    break;
            }
        });
    });

    void initializeAssignments();
}
