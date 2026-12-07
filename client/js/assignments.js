import { createCalendarView, parsePhtDueDate } from './calendar.js';
import { confirmDelete } from './delete-confirmation.js';
import { clearToast, showToast } from './notifications.js';

const apiBaseUrl = window.API_BASE_URL;
const appTimeZone = 'Asia/Manila';
const openButton = document.getElementById('open-assignment-dialog');
const dialog = document.getElementById('assignment-dialog');
const dialogTitle = document.getElementById('assignment-dialog-title');
const form = document.getElementById('create-assignment-form');
const assignmentDetailsDialog = document.getElementById('assignment-details-dialog');
const assignmentDetailsTitle = document.getElementById('assignment-details-title');
const assignmentDetailsStatus = document.getElementById('assignment-details-status');
const assignmentDetailSubject = document.querySelector('[data-assignment-detail="subject"]');
const assignmentDetailInstructor = document.querySelector('[data-assignment-detail="instructor"]');
const assignmentDetailDueDate = document.querySelector('[data-assignment-detail="due-date"]');
const assignmentDetailStatus = document.querySelector('[data-assignment-detail="status"]');
const assignmentDetailStartedAt = document.querySelector('[data-assignment-detail="started-at"]');
const assignmentDetailCompletedAt = document.querySelector('[data-assignment-detail="completed-at"]');
const assignmentDetailTimeSpent = document.querySelector('[data-assignment-detail="time-spent"]');
const titleInput = document.getElementById('assignment-title');
const taskTypeInputs = [...document.querySelectorAll('input[name="task_type_choice"]')];
const customTaskTypeField = document.getElementById('assignment-custom-task-type-field');
const customTaskTypeInput = document.getElementById('assignment-custom-task-type');
const dueDateInput = document.getElementById('assignment-due-date');
const reminderCountInputs = [...document.querySelectorAll('input[name="reminder_count"]')];
const reminderSlotsContainer = document.getElementById('assignment-reminder-slots');
const reminderWarning = document.getElementById('assignment-reminder-warning');
const countdownPreview = document.getElementById('assignment-countdown-preview');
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
    openButton && dialog && dialogTitle && form && assignmentDetailsDialog && assignmentDetailsTitle &&
    assignmentDetailsStatus && assignmentDetailSubject && assignmentDetailInstructor && assignmentDetailDueDate &&
    assignmentDetailStatus &&
    assignmentDetailStartedAt && assignmentDetailCompletedAt && assignmentDetailTimeSpent &&
    titleInput && taskTypeInputs.length && customTaskTypeField && customTaskTypeInput && dueDateInput &&
    reminderCountInputs.length && reminderSlotsContainer && reminderWarning && subjectSelect &&
    instructorField && instructorInput && statusField && statusSelect && dialogStatus && submitButton &&
    assignmentLists.length
) {
    const allowedStatuses = new Set(['pending', 'in_progress', 'completed']);
    const standardTaskTypes = new Set(['Assignment', 'Activity', 'PIT']);
    const pendingAssignmentIds = new Set();
    const sleepPointerPositions = new WeakMap();
    const reduceMotionPreference = window.matchMedia('(prefers-reduced-motion: reduce)');
    let subjects = [];
    let assignments = [];
    let editingAssignment = null;
    let isSaving = false;
    let feedbackTimer = 0;
    let pendingAssignmentToastMessage = '';
    let reminderDrafts = new Map();
    let countdownInterval = 0;
    let countdownRefreshVersion = 0;
    let countdownApiPromise = null;

    function getSelectedTaskType() {
        return taskTypeInputs.find((input) => input.checked)?.value || 'Assignment';
    }

    function updateCustomTaskTypeField() {
        const isOther = getSelectedTaskType() === 'Other';
        customTaskTypeField.hidden = !isOther;
        customTaskTypeInput.required = isOther;
        if (!isOther) {
            customTaskTypeInput.value = '';
            customTaskTypeInput.setCustomValidity('');
        }
    }

    function getTaskTypePayload() {
        const taskType = getSelectedTaskType();
        return taskType === 'Other'
            ? { task_type: taskType, custom_task_type: customTaskTypeInput.value.trim() }
            : { task_type: taskType };
    }

    function resolveTaskType(taskType, customTaskType = '') {
        return taskType === 'Other' ? customTaskType.trim() : taskType || 'Assignment';
    }
    let countdownApi = null;
    const calendarView = createCalendarView({
        getAssignments: () => assignments,
        getSubjectFor,
        getAssignmentStatus: getCalendarAssignmentStatus,
        openAssignmentDetails,
    });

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

    function toDateTimeInputValue(value) {
        const match = String(value ?? '').trim().match(
            /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)?$/,
        );
        if (!match) return '';

        const [, date, hours, minutes, seconds] = match;
        if (!hours) return `${date}T23:59:59`;
        return `${date}T${hours}:${minutes}:${seconds || '00'}`;
    }

    function toDatabaseDateTime(value) {
        const inputValue = toDateTimeInputValue(value);
        return inputValue ? inputValue.replace('T', ' ') : '';
    }

    function formatPhtDateTime(value) {
        const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/.exec(
            toDateTimeInputValue(value),
        );
        if (!match) return 'Date not set';

        const [, year, month, day, hours, minutes, seconds] = match.map(Number);
        const calendarValue = new Date(0);
        calendarValue.setUTCFullYear(year, month - 1, day);
        calendarValue.setUTCHours(hours, minutes, seconds, 0);
        const dateLabel = new Intl.DateTimeFormat('en-US', {
            timeZone: 'UTC',
            month: 'short',
            day: 'numeric',
            year: 'numeric',
        }).format(calendarValue);
        const timeLabel = new Intl.DateTimeFormat('en-US', {
            timeZone: 'UTC',
            hour: 'numeric',
            minute: '2-digit',
            hourCycle: 'h12',
        }).format(calendarValue);
        return `${dateLabel} • ${timeLabel} PHT`;
    }

    function subtractPhtCalendarDays(dateValue, days, temporal) {
        const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})$/.exec(
            toDateTimeInputValue(dateValue),
        );
        if (!match) return '';

        let datePart;
        if (temporal?.PlainDate) {
            datePart = temporal.PlainDate.from(match[1]).subtract({ days }).toString();
        } else {
            const [year, month, day] = match[1].split('-').map(Number);
            const calendarDate = new Date(0);
            calendarDate.setUTCHours(0, 0, 0, 0);
            calendarDate.setUTCFullYear(year, month - 1, day - days);
            datePart = [
                String(calendarDate.getUTCFullYear()).padStart(4, '0'),
                String(calendarDate.getUTCMonth() + 1).padStart(2, '0'),
                String(calendarDate.getUTCDate()).padStart(2, '0'),
            ].join('-');
        }

        return `${datePart}T${match[2]}`;
    }

    function toDateTime(value) {
        const inputValue = toDateTimeInputValue(value);
        const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/.exec(inputValue);
        if (!match) return null;

        const [, year, month, day, hours, minutes, seconds] = match.map(Number);
        const date = new Date(0);
        date.setFullYear(year, month - 1, day);
        date.setHours(hours, minutes, seconds, 0);
        if (
            date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day ||
            date.getHours() !== hours || date.getMinutes() !== minutes || date.getSeconds() !== seconds
        ) return null;
        return date;
    }

    function formatDueDate(value) {
        const dateTime = toDateTimeInputValue(value);
        const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})$/.exec(dateTime);
        if (!match) return 'Date not set';

        const temporal = countdownApi?.temporal;
        if (temporal) {
            try {
                const localDateTime = temporal.PlainDate.from(match[1]).toPlainDateTime(match[2]);
                const instant = localDateTime.toZonedDateTime(appTimeZone).toInstant();
                return new Intl.DateTimeFormat('en-PH', {
                    timeZone: appTimeZone,
                    dateStyle: 'medium',
                    timeStyle: 'medium',
                }).format(new Date(Number(instant.epochMilliseconds))) + ' PHT';
            } catch {
                return 'Date not set';
            }
        }

        const localDate = toDateTime(value);
        if (!localDate) return 'Date not set';

        return new Intl.DateTimeFormat('en-US', {
            timeZone: appTimeZone,
            dateStyle: 'medium',
            timeStyle: 'medium',
        }).format(localDate) + ' PHT';
    }

    function createCountdownElement(dateValue, format = 'compact') {
        const countdown = document.createElement('p');
        countdown.className = 'assignment-countdown';
        countdown.dataset.assignmentCountdown = '';
        countdown.dataset.countdownDate = toDateTimeInputValue(dateValue);
        countdown.dataset.countdownFormat = format;
        countdown.setAttribute('role', 'timer');
        countdown.setAttribute('aria-live', 'off');

        const label = document.createElement('span');
        label.className = 'assignment-countdown-label';
        label.dataset.countdownLabel = '';

        const value = document.createElement('span');
        value.className = 'assignment-countdown-value';
        value.dataset.countdownValue = '';

        countdown.append(label, value);
        return countdown;
    }

    function stopCountdownInterval() {
        if (!countdownInterval) return;
        window.clearInterval(countdownInterval);
        countdownInterval = 0;
    }

    async function loadCountdownApi() {
        if (countdownApi) return countdownApi;
        if (countdownApiPromise) return countdownApiPromise;

        countdownApiPromise = (async () => {
            let temporal = globalThis.Temporal;
            let DurationFormat = globalThis.Intl?.DurationFormat;

            if (!temporal || !DurationFormat) {
                try {
                    const polyfill = await import('../../node_modules/temporal-polyfill/index.js');
                    temporal ||= polyfill.Temporal;
                    DurationFormat ||= polyfill.Intl?.DurationFormat;
                } catch {
                    // Native Temporal still works with a compact fallback formatter.
                }
            }

            if (!temporal) return null;

            const formatters = {};
            let activityFormatter = null;
            if (DurationFormat) {
                for (const style of ['narrow', 'long']) {
                    try {
                        formatters[style] = new DurationFormat(undefined, {
                            style,
                            days: 'numeric',
                            daysDisplay: 'always',
                            hours: 'numeric',
                            hoursDisplay: 'always',
                            minutes: 'numeric',
                            minutesDisplay: 'always',
                            seconds: 'numeric',
                            secondsDisplay: 'always',
                        });
                    } catch {
                        // The fallback below preserves all four units if needed.
                    }
                }
                try {
                    activityFormatter = new DurationFormat(undefined, {
                        style: 'narrow',
                        days: 'numeric',
                        daysDisplay: 'auto',
                        hours: 'numeric',
                        hoursDisplay: 'auto',
                        minutes: 'numeric',
                        minutesDisplay: 'always',
                        seconds: 'numeric',
                        secondsDisplay: 'always',
                    });
                } catch {
                    // The compact formatter below remains available.
                }
            }

            countdownApi = { temporal, formatters, activityFormatter };
            return countdownApi;
        })();

        return countdownApiPromise;
    }

    function getCountdownDeadline(dateValue, temporal) {
        const dateTime = toDateTimeInputValue(dateValue);
        const match = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2}:\d{2})$/.exec(dateTime);
        if (!match) return null;

        const now = temporal.Now.zonedDateTimeISO(appTimeZone);
        const localDateTime = temporal.PlainDate.from(match[1]).toPlainDateTime(match[2]);
        return localDateTime.toZonedDateTime(appTimeZone);
    }

    function formatCountdownDuration(duration, formatters, style) {
        const formatter = formatters[style];
        if (formatter) return formatter.format(duration);

        const { days = 0, hours = 0, minutes = 0, seconds = 0 } = duration;
        if (style === 'long') {
            const parts = [
                [days, 'day'],
                [hours, 'hour'],
                [minutes, 'minute'],
                [seconds, 'second'],
            ];
            return parts.map(([amount, unit]) => `${amount} ${unit}${amount === 1 ? '' : 's'}`).join(', ');
        }

        return `${days}d ${hours}h ${minutes}m ${seconds}s`;
    }

    function getLocalTimeZone() {
        return appTimeZone;
    }

    function formatStartedAt(value) {
        if (!value) return '';
        const temporal = countdownApi?.temporal;
        const startValue = String(value).replace(' ', 'T');
        const hasTimeZone = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(startValue);
        let startedDate = null;

        if (temporal) {
            try {
                const instant = hasTimeZone
                    ? temporal.Instant.from(startValue)
                    : temporal.PlainDateTime.from(startValue).toZonedDateTime(appTimeZone).toInstant();
                startedDate = new Date(Number(instant.epochMilliseconds));
            } catch {
                // Fall back to the native Date parser for a valid server timestamp.
            }
        }

        if (!startedDate || !Number.isFinite(startedDate.getTime())) {
            const serialized = hasTimeZone ? startValue : `${startValue}+08:00`;
            startedDate = new Date(serialized);
        }
        if (!Number.isFinite(startedDate.getTime())) return '';

        return new Intl.DateTimeFormat('en-PH', {
            timeZone: appTimeZone,
            dateStyle: 'medium',
            timeStyle: 'medium',
        }).format(startedDate) + ' PHT';
    }

    function getSecondsSinceStart(assignment, now = Date.now()) {
        if (normalizeStatus(assignment.status) !== 'in_progress' || !assignment.started_at) return 0;
        const temporal = countdownApi?.temporal;
        if (temporal) {
            try {
                const startValue = String(assignment.started_at).replace(' ', 'T');
                const startedAt = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(startValue)
                    ? temporal.Instant.from(startValue)
                    : temporal.PlainDateTime.from(startValue)
                        .toZonedDateTime(getLocalTimeZone())
                        .toInstant();
                const currentInstant = temporal.Instant.fromEpochMilliseconds(now);
                const elapsed = currentInstant.since(startedAt, {
                    smallestUnit: 'second',
                    roundingMode: 'floor',
                });
                return Math.max(0, Math.floor(elapsed.total({ unit: 'seconds' })));
            } catch {
                // Keep the timer usable if a legacy or malformed timestamp reaches the client.
            }
        }
        const startedAt = Date.parse(assignment.started_at);
        if (!Number.isFinite(startedAt)) return 0;
        return Math.max(0, Math.floor((now - startedAt) / 1000));
    }

    function getLocalDateTimeString(date = new Date()) {
        const parts = new Intl.DateTimeFormat('en-CA', {
            calendar: 'gregory',
            numberingSystem: 'latn',
            timeZone: appTimeZone,
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hourCycle: 'h23',
        }).formatToParts(date);
        const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
        return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}:${values.second}`;
    }

    function getTotalActivitySeconds(assignment, now = Date.now()) {
        const accumulated = Math.max(0, Number(assignment.time_spent_seconds) || 0);
        return accumulated + getSecondsSinceStart(assignment, now);
    }

    function formatActivityDuration(totalSeconds) {
        const seconds = Math.max(0, Math.floor(totalSeconds));
        const temporal = countdownApi?.temporal;
        const formatter = countdownApi?.activityFormatter;
        if (temporal && formatter) {
            try {
                return formatter.format(temporal.Duration.from({ seconds }));
            } catch {
                // Use the compact fallback for durations beyond a formatter's supported range.
            }
        }
        const days = Math.floor(seconds / 86400);
        const hours = Math.floor((seconds % 86400) / 3600);
        const minutes = Math.floor((seconds % 3600) / 60);
        const remainingSeconds = seconds % 60;
        const units = [];

        if (days) units.push(`${days}d`);
        if (hours || days) units.push(`${hours}h`);
        if (minutes || hours || days) units.push(`${minutes}m`);
        units.push(`${remainingSeconds}s`);
        return units.join(' ');
    }

    function createActivityTimer(assignment) {
        const timer = document.createElement('p');
        timer.className = 'assignment-time-spent';
        timer.dataset.assignmentTimeSpent = '';
        timer.setAttribute('role', 'timer');
        timer.setAttribute('aria-live', 'off');

        const label = document.createElement('span');
        label.dataset.activityTimerLabel = '';
        label.textContent = 'Time spent:';

        const value = document.createElement('span');
        value.dataset.activityTimerValue = '';
        value.textContent = formatActivityDuration(getTotalActivitySeconds(assignment));

        const startLabel = document.createElement('span');
        startLabel.dataset.activityStartLabel = '';
        startLabel.textContent = 'Started (PHT):';

        const startValue = document.createElement('span');
        startValue.dataset.activityStartValue = '';
        startValue.textContent = formatStartedAt(assignment.started_at);
        startLabel.hidden = normalizeStatus(assignment.status) !== 'in_progress' || !assignment.started_at;
        startValue.hidden = startLabel.hidden;

        timer.append(label, value, startLabel, startValue);
        timer.hidden = normalizeStatus(assignment.status) !== 'in_progress' &&
            getTotalActivitySeconds(assignment) === 0;
        return timer;
    }

    function updateActivityTimers() {
        const now = Date.now();
        let hasActiveTimer = false;

        for (const timer of document.querySelectorAll('[data-assignment-time-spent]')) {
            const card = timer.closest('[data-assignment-card]');
            const assignment = assignments.find((item) => String(item.id) === card?.dataset.assignmentId);
            if (!assignment) {
                timer.hidden = true;
                continue;
            }

            const status = normalizeStatus(assignment.status);
            const totalSeconds = getTotalActivitySeconds(assignment, now);
            timer.hidden = status !== 'in_progress' && totalSeconds === 0;
            const label = timer.querySelector('[data-activity-timer-label]');
            const value = timer.querySelector('[data-activity-timer-value]');
            const startLabel = timer.querySelector('[data-activity-start-label]');
            const startValue = timer.querySelector('[data-activity-start-value]');
            if (label) label.textContent = 'Time spent:';
            if (value) value.textContent = formatActivityDuration(totalSeconds);
            const hasActiveStart = status === 'in_progress' && Boolean(assignment.started_at);
            if (startLabel) {
                startLabel.hidden = !hasActiveStart;
                startLabel.textContent = 'Started (PHT):';
            }
            if (startValue) {
                startValue.hidden = !hasActiveStart;
                startValue.textContent = hasActiveStart ? formatStartedAt(assignment.started_at) : '';
            }
            if (status === 'in_progress') hasActiveTimer = true;
        }

        return hasActiveTimer;
    }

    function updateCountdownElements(api) {
        const countdowns = [...document.querySelectorAll('[data-assignment-countdown]')]
            .filter((node) => node.isConnected && !node.hidden);
        const syncedOverdueActions = new Set();
        let hasFutureDeadline = false;

        for (const countdown of countdowns) {
            const label = countdown.querySelector('[data-countdown-label]');
            const value = countdown.querySelector('[data-countdown-value]');
            if (!label || !value) continue;

            const assignmentCard = countdown.closest('[data-assignment-card]');
            if (assignmentCard?.dataset.assignmentStatus === 'completed') {
                countdown.dataset.countdownState = 'completed';
                label.textContent = '';
                value.textContent = '';
                continue;
            }

            let deadline;
            try {
                deadline = getCountdownDeadline(countdown.dataset.countdownDate, api.temporal);
            } catch {
                deadline = null;
            }

            if (!deadline) {
                countdown.dataset.countdownState = 'invalid';
                label.textContent = countdown.dataset.countdownFormat === 'long'
                    ? 'Choose a valid due date.'
                    : 'Due date unavailable';
                value.textContent = '';
                continue;
            }

            const now = api.temporal.Now.zonedDateTimeISO(deadline.timeZoneId);
            if (api.temporal.ZonedDateTime.compare(now, deadline) >= 0) {
                const previousState = countdown.dataset.countdownState;
                countdown.dataset.countdownState = 'overdue';
                label.textContent = 'Overdue';
                value.textContent = '';

                const assignmentId = assignmentCard?.dataset.assignmentId;
                if (
                    previousState !== 'overdue' &&
                    assignmentCard?.dataset.assignmentStatus === 'pending' &&
                    assignmentId &&
                    !syncedOverdueActions.has(assignmentId)
                ) {
                    const assignment = assignments.find((item) => String(item.id) === assignmentId);
                    if (assignment) {
                        syncedOverdueActions.add(assignmentId);
                        updateAssignmentActionsInCards(assignment);
                    }
                }
                continue;
            }

            const urgencyLimit = now.add({ hours: 24 });
            const state = api.temporal.ZonedDateTime.compare(deadline, urgencyLimit) <= 0
                ? 'urgent'
                : 'running';
            countdown.dataset.countdownState = state;

            const remaining = now.until(deadline, {
                largestUnit: 'day',
                smallestUnit: 'second',
                roundingMode: 'ceil',
            });

            label.textContent = 'Due in';
            value.textContent = formatCountdownDuration(
                remaining,
                api.formatters,
                countdown.dataset.countdownFormat === 'long' ? 'long' : 'narrow',
            );
            hasFutureDeadline = true;
        }

        return hasFutureDeadline;
    }

    function refreshCountdownManager() {
        const refreshVersion = ++countdownRefreshVersion;
        stopCountdownInterval();

        const hasCountdowns = [...document.querySelectorAll('[data-assignment-countdown]')]
            .some((node) => node.isConnected && !node.hidden);
        const hasActivityTimers = assignments.some((item) => normalizeStatus(item.status) === 'in_progress');
        if (!hasCountdowns && !hasActivityTimers) return;

        void loadCountdownApi().then((api) => {
            if (refreshVersion !== countdownRefreshVersion) return;
            if (!api) {
                for (const countdown of document.querySelectorAll('[data-assignment-countdown]')) {
                    if (!countdown.isConnected || countdown.hidden) continue;
                    countdown.dataset.countdownState = 'invalid';
                    const label = countdown.querySelector('[data-countdown-label]');
                    const value = countdown.querySelector('[data-countdown-value]');
                    if (label) label.textContent = 'Countdown unavailable';
                    if (value) value.textContent = '';
                }
            }

            const hasFutureDeadline = api ? updateCountdownElements(api) : false;
            const hasActiveTimer = updateActivityTimers();
            if (!hasFutureDeadline && !hasActiveTimer) return;

            countdownInterval = window.setInterval(() => {
                if (refreshVersion !== countdownRefreshVersion) {
                    stopCountdownInterval();
                    return;
                }

                const hasFuture = api ? updateCountdownElements(api) : false;
                const hasActive = updateActivityTimers();
                if (!hasFuture && !hasActive) stopCountdownInterval();
            }, 1000);
        });
    }

    function updateCountdownPreview() {
        const dateValue = dueDateInput.value;
        if (countdownPreview) {
            countdownPreview.dataset.countdownDate = dateValue;
            countdownPreview.hidden = !dateValue;
        }
        updateReminderPreview();
        refreshCountdownManager();
    }

    function getSelectedReminderCount() {
        const selected = reminderCountInputs.find((input) => input.checked);
        return selected ? Number(selected.value) : 0;
    }

    function setReminderDrafts(reminders = []) {
        reminderDrafts = new Map(reminders.map((reminder) => [
            Number(reminder.slot_number),
            toDateTimeInputValue(reminder.remind_at),
        ]));
    }

    function rememberReminderInputs() {
        for (const input of reminderSlotsContainer.querySelectorAll('[data-reminder-slot-input]')) {
            reminderDrafts.set(Number(input.dataset.reminderSlotNumber), input.value);
        }
    }

    function renderReminderSlots() {
        const slotCount = getSelectedReminderCount();
        const slots = [];

        for (let slotNumber = 1; slotNumber <= slotCount; slotNumber += 1) {
            const fieldset = document.createElement('fieldset');
            fieldset.className = 'assignment-reminder-slot subject-field';
            fieldset.dataset.reminderSlot = String(slotNumber);

            const legend = document.createElement('legend');
            legend.textContent = `Reminder ${slotNumber}`;

            const deadline = document.createElement('p');
            deadline.className = 'assignment-reminder-deadline';
            const deadlineLabel = document.createElement('span');
            deadlineLabel.textContent = 'Current deadline:';
            const deadlineValue = document.createElement('strong');
            deadlineValue.dataset.reminderDeadline = '';
            deadline.append(deadlineLabel, deadlineValue);

            const presets = document.createElement('div');
            presets.className = 'assignment-reminder-presets';
            presets.setAttribute('role', 'group');
            presets.setAttribute('aria-label', `Reminder ${slotNumber} presets`);
            for (const daysBefore of [10, 5, 1]) {
                const button = document.createElement('button');
                button.type = 'button';
                button.dataset.reminderDays = String(daysBefore);
                button.dataset.reminderSlotNumber = String(slotNumber);
                button.textContent = `${daysBefore} day${daysBefore === 1 ? '' : 's'} before`;
                presets.append(button);
            }

            const inputId = `assignment-reminder-${slotNumber}`;
            const helpId = `${inputId}-help`;
            const label = document.createElement('label');
            label.htmlFor = inputId;
            label.textContent = `Custom reminder date and time (PHT)`;

            const input = document.createElement('input');
            input.id = inputId;
            input.name = `reminders[${slotNumber}].remind_at`;
            input.type = 'datetime-local';
            input.step = '1';
            input.autocomplete = 'off';
            input.required = true;
            input.dataset.reminderSlotInput = '';
            input.dataset.reminderSlotNumber = String(slotNumber);
            input.setAttribute('aria-describedby', `${helpId} assignment-reminder-warning`);
            input.value = reminderDrafts.get(slotNumber) || '';

            const help = document.createElement('span');
            help.className = 'assignment-date-help';
            help.id = helpId;
            help.textContent = 'Choose a preset or set an exact time. Times use PHT.';

            fieldset.append(legend, deadline, presets, label, input, help);
            slots.push(fieldset);
        }

        reminderSlotsContainer.replaceChildren(...slots);
        updateReminderPreview();
    }

    function updateReminderPreview({ validate = false, showWarning = false } = {}) {
        const dueValue = dueDateInput.value ? toDateTimeInputValue(dueDateInput.value) : '';
        const dueDateTime = dueValue ? toDatabaseDateTime(dueValue) : '';
        const warnings = [];

        for (const input of reminderSlotsContainer.querySelectorAll('[data-reminder-slot-input]')) {
            const slotNumber = Number(input.dataset.reminderSlotNumber);
            const deadlineValue = input.closest('[data-reminder-slot]')?.querySelector('[data-reminder-deadline]') ||
                input.closest('.assignment-reminder-slot')?.querySelector('[data-reminder-deadline]');
            if (deadlineValue) {
                deadlineValue.textContent = dueValue ? formatPhtDateTime(dueValue) : 'Choose a deadline above.';
            }

            const reminderValue = input.value ? toDatabaseDateTime(input.value) : '';
            const isAfterDeadline = Boolean(dueDateTime && reminderValue && reminderValue > dueDateTime);
            const message = isAfterDeadline
                ? `Reminder ${slotNumber} must be scheduled on or before the assignment deadline.`
                : '';
            if (message) warnings.push(message);
            input.setCustomValidity(validate ? message : '');
            if (validate && message) input.setAttribute('aria-invalid', 'true');
            else input.removeAttribute('aria-invalid');
        }

        reminderWarning.textContent = showWarning ? warnings.join(' ') : '';
        reminderWarning.hidden = !showWarning || warnings.length === 0;
        return warnings.length > 0;
    }

    async function applyReminderPreset(slotNumber, daysBefore) {
        const dueValue = toDateTimeInputValue(dueDateInput.value);
        const input = reminderSlotsContainer.querySelector(
            `[data-reminder-slot-input][data-reminder-slot-number="${slotNumber}"]`,
        );
        if (!dueValue || !input) {
            dialogStatus.textContent = 'Choose a deadline before selecting a reminder preset.';
            dueDateInput.focus();
            return;
        }

        try {
            const api = await loadCountdownApi();
            if (!input.isConnected) return;
            const latestDueValue = toDateTimeInputValue(dueDateInput.value);
            const presetValue = subtractPhtCalendarDays(latestDueValue, daysBefore, api?.temporal);
            if (!presetValue) throw new Error('Could not calculate the reminder date.');
            input.value = presetValue;
            rememberReminderInputs();
            dialogStatus.textContent = '';
            updateReminderPreview({ validate: true, showWarning: true });
        } catch (error) {
            dialogStatus.textContent = error instanceof Error
                ? error.message
                : 'Could not calculate the reminder date.';
        }
    }

    function getReminderPayload() {
        const reminders = [...reminderSlotsContainer.querySelectorAll('[data-reminder-slot-input]')]
            .map((input) => ({
                slot_number: Number(input.dataset.reminderSlotNumber),
                remind_at: toDatabaseDateTime(input.value),
            }));
        return { reminder_count: getSelectedReminderCount(), reminders };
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

    function getAssignmentDeadlineState(assignment, now = Date.now()) {
        const deadline = parsePhtDueDate(assignment.due_date);
        if (!deadline) return 'invalid';
        return now >= deadline.instant.getTime() ? 'overdue' : 'upcoming';
    }

    function getCalendarAssignmentStatus(assignment, now = Date.now()) {
        const status = normalizeStatus(assignment.status);
        if (status === 'pending' && getAssignmentDeadlineState(assignment, now) === 'overdue') {
            return { label: 'Overdue', className: 'overdue' };
        }
        return {
            label: getStatusLabel(status),
            className: status.replace('_', '-'),
        };
    }

    function canStartAssignment(assignment) {
        return normalizeStatus(assignment.status) === 'pending' &&
            getAssignmentDeadlineState(assignment) === 'upcoming';
    }

    function showStartBlockedFeedback(assignment) {
        const reason = getAssignmentDeadlineState(assignment);
        showFeedback(reason === 'overdue'
            ? 'This assignment is overdue and cannot be started.'
            : 'A valid future due date is required before starting this assignment.');
    }

    function createAssignmentActions(assignment) {
        const status = normalizeStatus(assignment.status);
        const actions = [
            createActionButton('./images/edit-icon.svg', 'Update assignment', 'edit'),
            createActionButton('./images/delete-icon.svg', 'Delete assignment', 'delete'),
        ];

        if (status === 'pending' && canStartAssignment(assignment)) {
            actions.push(createActionButton(
                './images/play-icon.svg',
                'Start assignment',
                'start',
                'assignment-start-button',
            ));
        } else if (status === 'in_progress') {
            actions.push(
                createActionButton('./images/check-icon.svg', 'Complete assignment', 'complete', 'assignment-action-button--complete'),
                createActionButton('./images/cancel-icon.svg', 'Pause activity and return to Pending', 'cancel', 'assignment-action-button--cancel'),
            );
        }

        return actions;
    }

    function positionSleepContainer(card, clientX, clientY) {
        if (card.dataset.assignmentStatus !== 'pending') return;
        const sleepAnimation = card.querySelector('.sleep-animation');
        if (!sleepAnimation) return;

        const cardRect = card.getBoundingClientRect();
        const pointerX = clientX - cardRect.left - card.clientLeft;
        const pointerY = clientY - cardRect.top - card.clientTop;

        card.style.setProperty('--sleep-x', `${(pointerX + 8).toFixed(1)}px`);
        card.style.setProperty('--sleep-y', `${(pointerY - 52).toFixed(1)}px`);
    }

    function clearSleepContainerPosition(card) {
        card.style.removeProperty('--sleep-x');
        card.style.removeProperty('--sleep-y');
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
        copy.className = 'assignment-card-copy';
        const title = document.createElement('h5');
        title.className = 'subject-title-assignment';
        const assignmentTitle = assignment.title || 'Untitled assignment';
        const displayedTitle = subject?.title ? `${subject.title}: ${assignmentTitle}` : assignmentTitle;
        if (status === 'completed') {
            const detailsTrigger = document.createElement('button');
            detailsTrigger.type = 'button';
            detailsTrigger.className = 'assignment-details-trigger';
            detailsTrigger.dataset.assignmentDetailsTrigger = '';
            detailsTrigger.setAttribute('aria-label', `View details for ${displayedTitle}`);
            detailsTrigger.textContent = displayedTitle;
            title.append(detailsTrigger);
        } else {
            title.textContent = displayedTitle;
        }

        const taskTypeBadge = document.createElement('span');
        taskTypeBadge.className = 'assignment-task-type-badge';
        taskTypeBadge.textContent = assignment.task_type?.trim() || 'Assignment';

        const heading = document.createElement('div');
        heading.className = 'assignment-card-heading';
        heading.append(title, taskTypeBadge);

        const instructor = document.createElement('p');
        instructor.className = 'instructor';
        instructor.textContent = subject?.instructor || assignment.instructor || '';

        const dueDate = document.createElement('p');
        dueDate.className = 'due-date';
        dueDate.textContent = formatDueDate(assignment.due_date);

        copy.append(heading, instructor, dueDate);
        if (status !== 'completed') {
            copy.append(createCountdownElement(assignment.due_date));
        }
        copy.append(createActivityTimer(assignment));
        assignmentCopy.append(subjectImage, copy);

        const logoStatus = document.createElement('div');
        logoStatus.className = 'logo-status';

        const statusEffect = document.createElement('div');
        statusEffect.className = 'status-effect';
        statusEffect.setAttribute('aria-hidden', 'true');
        statusEffect.hidden = status !== 'pending';
        const sleepAnimation = document.createElement('div');
        sleepAnimation.className = 'sleep-animation';
        const sleepPositioner = document.createElement('div');
        sleepPositioner.className = 'sleep-animation-positioner';
        for (let index = 1; index <= 4; index += 1) {
            const z = document.createElement('div');
            z.className = `z z-${index}`;
            z.textContent = 'Z';
            sleepAnimation.append(z);
        }
        sleepPositioner.append(sleepAnimation);
        statusEffect.append(sleepPositioner);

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
        info.append(assignmentCopy);

        const sideActions = document.createElement('div');
        sideActions.className = 'assignment-side-actions';
        sideActions.append(logoStatus);

        const actions = document.createElement('div');
        actions.className = 'start-action';
        actions.append(...createAssignmentActions(assignment));
        sideActions.append(actions);

        card.append(info, sideActions);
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

    function openAssignmentDetails(assignment) {
        const status = normalizeStatus(assignment.status);
        const displayStatus = getCalendarAssignmentStatus(assignment);
        const subject = getSubjectFor(assignment);
        assignmentDetailsTitle.textContent = assignment.title || 'Assignment details';
        assignmentDetailsStatus.textContent = `${displayStatus.label} assignment`;
        assignmentDetailSubject.textContent = subject?.title || '—';
        assignmentDetailInstructor.textContent = subject?.instructor || assignment.instructor || '—';
        assignmentDetailDueDate.textContent = formatDueDate(assignment.due_date) || '—';
        assignmentDetailStatus.textContent = displayStatus.label;

        const startedAt = status === 'completed'
            ? assignment.completed_session_started_at
            : status === 'in_progress' ? assignment.started_at : null;
        assignmentDetailStartedAt.textContent = startedAt
            ? formatStartedAt(startedAt) || `${String(startedAt).replace('T', ' ')} PHT`
            : status === 'pending' ? 'Not started yet' : 'Not recorded for this assignment';
        const completedAt = status === 'completed' ? assignment.completed_at : null;
        assignmentDetailCompletedAt.textContent = completedAt
            ? formatStartedAt(completedAt) || `${String(completedAt).replace('T', ' ')} PHT`
            : status === 'completed' ? 'Not recorded for this assignment' : 'Not completed yet';
        assignmentDetailTimeSpent.textContent = formatActivityDuration(
            Math.max(0, status === 'in_progress'
                ? getTotalActivitySeconds(assignment)
                : Number(assignment.time_spent_seconds) || 0),
        );

        if (!assignmentDetailsDialog.open) assignmentDetailsDialog.showModal();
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
        updateActivityTimers();
        updateAssignmentStats();
        refreshCountdownManager();
        calendarView.render();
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
            const title = card.querySelector('.subject-title-assignment');
            if (title) {
                const subject = getSubjectFor(assignment);
                const assignmentTitle = assignment.title || 'Untitled assignment';
                const displayedTitle = subject?.title
                    ? `${subject.title}: ${assignmentTitle}`
                    : assignmentTitle;

                if (status === 'completed') {
                    let detailsTrigger = title.querySelector('[data-assignment-details-trigger]');
                    if (!detailsTrigger) {
                        detailsTrigger = document.createElement('button');
                        detailsTrigger.type = 'button';
                        detailsTrigger.className = 'assignment-details-trigger';
                        detailsTrigger.dataset.assignmentDetailsTrigger = '';
                        title.replaceChildren(detailsTrigger);
                    }
                    detailsTrigger.setAttribute('aria-label', `View details for ${displayedTitle}`);
                    detailsTrigger.textContent = displayedTitle;
                } else {
                    title.textContent = displayedTitle;
                }
            }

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
            if (status !== 'pending') clearSleepContainerPosition(card);
            if (status === 'pending' && card.matches(':hover')) {
                const pointer = sleepPointerPositions.get(card);
                if (pointer) {
                    positionSleepContainer(card, pointer.clientX, pointer.clientY);
                }
            }

            const copy = card.querySelector('.sub-img-tAss-ins-due > div');
            let countdown = card.querySelector('[data-assignment-countdown]');
            if (status === 'completed') {
                countdown?.remove();
            } else {
                if (!countdown && copy) {
                    const dueDate = copy.querySelector('.due-date');
                    countdown = createCountdownElement(assignment.due_date);
                    dueDate?.after(countdown);
                }
                if (countdown) countdown.dataset.countdownDate = toDateTimeInputValue(assignment.due_date);
            }
        }
        updateActivityTimers();
        updateAssignmentStats();
        refreshCountdownManager();
        calendarView.render();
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
        refreshCountdownManager();
        calendarView.render();
    }

    function createSampleAssignment() {
        return {
            id: 'sample-physics-assignment',
            title: 'Mass-energy equivalence (E = mc\u00B2)',
            due_date: '2026-11-03',
            status: 'pending',
            started_at: null,
            completed_session_started_at: null,
            completed_at: null,
            time_spent_seconds: 0,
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
            loadCountdownApi(),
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
            task_type: resolveTaskType(changes.task_type, changes.custom_task_type),
            subject,
            subject_id: subject?.id ?? changes.subject_id ?? assignment.subject_id,
            status: normalizeStatus(changes.status ?? assignment.status),
        };

        if (assignment.localOnly) {
            const oldStatus = normalizeStatus(assignment.status);
            const newStatus = normalizeStatus(updatedValues.status);
            if (newStatus === 'in_progress' && oldStatus !== 'in_progress') {
                if (getAssignmentDeadlineState(updatedValues) !== 'upcoming') {
                    throw new Error('This assignment is overdue and cannot be started or resumed. Update its due date first.');
                }
                updatedValues.started_at = getLocalDateTimeString();
                updatedValues.completed_session_started_at = null;
                updatedValues.completed_at = null;
            } else if (oldStatus === 'in_progress' && newStatus === 'completed') {
                updatedValues.time_spent_seconds = Math.min(
                    4294967295,
                    (Number(assignment.time_spent_seconds) || 0) + getSecondsSinceStart(assignment),
                );
                updatedValues.completed_session_started_at = assignment.started_at;
                updatedValues.completed_at = getLocalDateTimeString();
                updatedValues.started_at = null;
            } else if (oldStatus === 'in_progress' && newStatus === 'pending') {
                updatedValues.started_at = null;
                updatedValues.completed_session_started_at = null;
                updatedValues.completed_at = null;
            } else if (newStatus !== 'in_progress') {
                updatedValues.started_at = null;
                if (newStatus !== 'completed') {
                    updatedValues.completed_session_started_at = null;
                    updatedValues.completed_at = null;
                }
            }
            return updatedValues;
        }

        const result = await requestJson(`/api/v1/assignments/${encodeURIComponent(assignment.id)}`, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                title: updatedValues.title,
                task_type: changes.task_type,
                ...(changes.task_type === 'Other' ? { custom_task_type: changes.custom_task_type } : {}),
                due_date: toDatabaseDateTime(updatedValues.due_date),
                reminder_count: updatedValues.reminder_count,
                reminders: updatedValues.reminders,
                subject_id: Number(updatedValues.subject_id),
                status: updatedValues.status,
                time_zone: getLocalTimeZone(),
            }),
        });

        if (!result?.data) throw new Error('No updated assignment data was returned.');
        return { ...updatedValues, ...result.data, subject };
    }

    async function changeAssignmentStatus(assignment, nextStatus, control) {
        const id = String(assignment.id);
        if (pendingAssignmentIds.has(id)) return;
        clearToast();

        const currentStatus = normalizeStatus(assignment.status);
        const validTransition =
            (currentStatus === 'pending' && nextStatus === 'in_progress') ||
            (currentStatus === 'in_progress' && (nextStatus === 'completed' || nextStatus === 'pending'));
        if (!validTransition) return;
        if (nextStatus === 'in_progress' && !canStartAssignment(assignment)) {
            updateAssignmentActionsInCards(assignment);
            showStartBlockedFeedback(assignment);
            return;
        }

        pendingAssignmentIds.add(id);
        const effectFinished = waitForStanaEffect(control);
        try {
            const current = assignments.find((item) => String(item.id) === id);
            if (!current) return;

            let updated;
            if (current.localOnly) {
                updated = { ...current, status: nextStatus };
                if (nextStatus === 'in_progress') {
                    updated.started_at = getLocalDateTimeString();
                    updated.completed_session_started_at = null;
                    updated.completed_at = null;
                } else if (nextStatus === 'completed') {
                    updated.time_spent_seconds = Math.min(
                        4294967295,
                        (Number(current.time_spent_seconds) || 0) + getSecondsSinceStart(current),
                    );
                    updated.completed_session_started_at = current.started_at;
                    updated.completed_at = getLocalDateTimeString();
                    updated.started_at = null;
                } else {
                    updated.started_at = null;
                    updated.completed_session_started_at = null;
                    updated.completed_at = null;
                }
            } else {
                const action = nextStatus === 'in_progress'
                    ? 'start'
                    : nextStatus === 'completed' ? 'complete' : 'pause';
                const result = await requestJson(
                    `/api/v1/assignments/${encodeURIComponent(current.id)}/activity`,
                    {
                        method: 'PATCH',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            action,
                            time_zone: getLocalTimeZone(),
                        }),
                    },
                );
                if (!result?.data) throw new Error('No updated assignment data was returned.');
                updated = { ...current, ...result.data, subject: getSubjectFor(current) };
            }

            replaceAssignmentInState(updated);
            updateAssignmentStatusInCards(updated);
            await effectFinished;
            updateAssignmentActionsInCards(updated);
            showToast(`Assignment marked as ${getStatusLabel(nextStatus)}.`, 'success');
        } catch (error) {
            showToast(error instanceof Error ? error.message : 'Could not update assignment status.', 'error');
        } finally {
            pendingAssignmentIds.delete(id);
        }
    }

    async function deleteAssignment(assignment, control) {
        const id = String(assignment.id);
        if (pendingAssignmentIds.has(id)) return;

        const deleted = await confirmDelete({
            itemType: 'assignment',
            itemName: assignment.title,
            onDelete: async () => {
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
                } finally {
                    pendingAssignmentIds.delete(id);
                }
            },
        });

        if (deleted) showToast('Assignment deleted successfully.', 'success');
    }

    function addSubjectOption(subject) {
        if (!subject || subjects.some((item) => String(item.id) === String(subject.id))) return;

        const option = document.createElement('option');
        option.value = String(subject.id);
        option.textContent = subject.title;
        subjectSelect.append(option);
    }

    async function openAssignmentDialog(assignment = null) {
        showFeedback('');
        clearToast();
        pendingAssignmentToastMessage = '';
        editingAssignment = assignment;
        form.reset();
        titleInput.setCustomValidity('');
        const taskType = standardTaskTypes.has(assignment?.task_type)
            ? assignment.task_type
            : assignment?.task_type
                ? 'Other'
                : 'Assignment';
        taskTypeInputs.forEach((input) => { input.checked = input.value === taskType; });
        customTaskTypeInput.value = taskType === 'Other' ? assignment.task_type : '';
        updateCustomTaskTypeField();
        dialogStatus.textContent = '';
        dialogTitle.textContent = assignment ? 'Update Assignment' : 'Create Assignment';
        submitButton.textContent = assignment ? 'Save Changes' : 'Create Assignment';
        instructorField.hidden = !assignment;
        statusField.hidden = !assignment;
        statusSelect.value = assignment ? normalizeStatus(assignment.status) : 'pending';
        titleInput.value = assignment?.title || '';
        dueDateInput.value = toDateTimeInputValue(assignment?.due_date);
        const currentReminders = assignment?.reminders || [];
        const reminderCount = assignment
            ? Number(assignment.reminder_count ?? currentReminders.length)
            : 1;
        const selectedReminderCount = reminderCountInputs.find((input) => Number(input.value) === reminderCount);
        if (selectedReminderCount) selectedReminderCount.checked = true;
        setReminderDrafts(currentReminders);
        renderReminderSlots();
        dialog.showModal();
        updateCountdownPreview();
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
                task_type: values.task_type,
                ...(values.task_type === 'Other' ? { custom_task_type: values.custom_task_type } : {}),
                due_date: toDatabaseDateTime(values.due_date),
                reminder_count: values.reminder_count,
                reminders: values.reminders,
                subject_id: Number(subject.id),
            }),
        });

        if (!result?.data) throw new Error('No assignment data was returned.');
        return {
            ...result.data,
            title: result.data.title || values.title,
            task_type: result.data.task_type || resolveTaskType(values.task_type, values.custom_task_type),
            due_date: result.data.due_date || values.due_date,
            reminder_count: result.data.reminder_count ?? values.reminder_count,
            reminders: result.data.reminders ?? values.reminders,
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
    taskTypeInputs.forEach((input) => {
        input.addEventListener('change', updateCustomTaskTypeField);
    });
    customTaskTypeInput.addEventListener('input', () => {
        customTaskTypeInput.setCustomValidity(
            customTaskTypeInput.value.trim() ? '' : 'Specify the custom task type.',
        );
    });
    subjectSelect.addEventListener('change', showInstructorForSelectedSubject);
    dueDateInput.addEventListener('input', updateCountdownPreview);
    dueDateInput.addEventListener('change', () => updateReminderPreview({ validate: true, showWarning: true }));
    reminderCountInputs.forEach((input) => {
        input.addEventListener('change', () => {
            rememberReminderInputs();
            renderReminderSlots();
        });
    });
    reminderSlotsContainer.addEventListener('input', (event) => {
        if (!(event.target instanceof HTMLInputElement) || !event.target.matches('[data-reminder-slot-input]')) return;
        rememberReminderInputs();
        updateReminderPreview();
    });
    reminderSlotsContainer.addEventListener('change', (event) => {
        if (!(event.target instanceof HTMLInputElement) || !event.target.matches('[data-reminder-slot-input]')) return;
        rememberReminderInputs();
        updateReminderPreview({ validate: true, showWarning: true });
    });
    reminderSlotsContainer.addEventListener('click', (event) => {
        if (!(event.target instanceof Element)) return;
        const button = event.target.closest('[data-reminder-days][data-reminder-slot-number]');
        if (!button) return;
        void applyReminderPreset(
            Number(button.dataset.reminderSlotNumber),
            Number(button.dataset.reminderDays),
        );
    });
    titleInput.addEventListener('input', () => titleInput.setCustomValidity(''));

    form.addEventListener('submit', async (event) => {
        event.preventDefault();
        dialogStatus.textContent = '';
        titleInput.setCustomValidity(titleInput.value.trim() ? '' : 'Enter an assignment title.');
        if (getSelectedTaskType() === 'Other') {
            customTaskTypeInput.setCustomValidity(
                customTaskTypeInput.value.trim() ? '' : 'Specify the custom task type.',
            );
        }
        updateReminderPreview({ validate: true, showWarning: true });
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
            ...getTaskTypePayload(),
            due_date: dueDateInput.value,
            ...getReminderPayload(),
            subject_id: selectedSubject.id,
            status: editingAssignment ? normalizeStatus(statusSelect.value) : 'pending',
            subject: selectedSubject,
        };

        try {
            if (editingAssignment) {
                const updated = await saveAssignmentChanges(editingAssignment, values);
                updateAssignmentInState(updated);
                pendingAssignmentToastMessage = 'Assignment updated successfully.';
            } else {
                const created = await createAssignment(values, selectedSubject);
                assignments = [created, ...assignments];
            }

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
        updateCustomTaskTypeField();
        setReminderDrafts([]);
        renderReminderSlots();
        if (countdownPreview) {
            countdownPreview.hidden = true;
            countdownPreview.dataset.countdownDate = '';
        }
        refreshCountdownManager();
        dialogStatus.textContent = '';
        titleInput.setCustomValidity('');
        editingAssignment = null;
        instructorField.hidden = true;
        statusField.hidden = true;
        dialogTitle.textContent = 'Create Assignment';
        submitButton.disabled = false;
        submitButton.textContent = 'Create Assignment';
        if (pendingAssignmentToastMessage) {
            showToast(pendingAssignmentToastMessage, 'success');
            pendingAssignmentToastMessage = '';
        }
    });

    assignmentDetailsDialog.querySelector('[data-close-assignment-details]')?.addEventListener('click', () => {
        assignmentDetailsDialog.close();
    });

    assignmentDetailsDialog.addEventListener('click', (event) => {
        if (event.target === assignmentDetailsDialog) assignmentDetailsDialog.close();
    });

    document.addEventListener('click', (event) => {
        if (!(event.target instanceof Element)) return;
        const card = event.target.closest('[data-assignment-card][data-assignment-status="completed"]');
        if (!card || event.target.closest('.start-action')) return;

        const detailsTrigger = event.target.closest('[data-assignment-details-trigger]');
        const interactiveControl = event.target.closest('button, a, input, select, textarea, [role="button"]');
        if (interactiveControl && !detailsTrigger) return;

        const assignment = assignments.find((item) => String(item.id) === card.dataset.assignmentId);
        if (assignment) openAssignmentDetails(assignment);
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
                    if (normalizeStatus(current.status) !== 'pending') break;
                    if (!canStartAssignment(current)) {
                        updateAssignmentActionsInCards(current);
                        showStartBlockedFeedback(current);
                        break;
                    }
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

    document.addEventListener('pointerover', (event) => {
        if (!(event.target instanceof Element) || event.pointerType === 'touch') return;
        const card = event.target.closest('[data-assignment-card]');
        if (!card) return;
        if (event.relatedTarget instanceof Node && card.contains(event.relatedTarget)) return;

        const pointer = { clientX: event.clientX, clientY: event.clientY };
        sleepPointerPositions.set(card, pointer);
        if (card.dataset.assignmentStatus === 'pending') {
            positionSleepContainer(card, pointer.clientX, pointer.clientY);
        }
    });

    document.addEventListener('pointermove', (event) => {
        if (!(event.target instanceof Element) || event.pointerType === 'touch') return;
        const card = event.target.closest('[data-assignment-card]');
        if (!card) return;

        const pointer = { clientX: event.clientX, clientY: event.clientY };
        sleepPointerPositions.set(card, pointer);
        if (reduceMotionPreference.matches) return;
        positionSleepContainer(card, pointer.clientX, pointer.clientY);
    });

    document.addEventListener('pointerout', (event) => {
        if (!(event.target instanceof Element) || event.pointerType === 'touch') return;
        const card = event.target.closest('[data-assignment-card]');
        if (!card || (event.relatedTarget instanceof Node && card.contains(event.relatedTarget))) return;

        sleepPointerPositions.delete(card);
        clearSleepContainerPosition(card);
    });

    void initializeAssignments();
}
