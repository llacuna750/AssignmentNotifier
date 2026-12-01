const calendarTimeZone = 'Asia/Manila';
const pad2 = (value) => String(value).padStart(2, '0');
const phtDatePartsFormatter = new Intl.DateTimeFormat('en-CA', {
    calendar: 'gregory',
    numberingSystem: 'latn',
    timeZone: calendarTimeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
});

function getPhtDateKey(date = new Date()) {
    const parts = phtDatePartsFormatter.formatToParts(date);
    const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
    return `${values.year}-${values.month}-${values.day}`;
}

function dateKeyFromUtcDate(date) {
    return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

function makeUtcDateFromKey(dateKey) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
    if (!match) return null;
    const [, year, month, day] = match.map(Number);
    const date = new Date(Date.UTC(year, month - 1, day, 12));
    if (
        date.getUTCFullYear() !== year ||
        date.getUTCMonth() !== month - 1 ||
        date.getUTCDate() !== day
    ) return null;
    return date;
}

export function parsePhtDueDate(value) {
    const match = String(value ?? '').trim().match(
        /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/,
    );
    if (!match) return null;

    const [, rawYear, rawMonth, rawDay, rawHour, rawMinute, rawSecond] = match;
    const dateKey = `${rawYear}-${rawMonth}-${rawDay}`;
    if (!makeUtcDateFromKey(dateKey)) return null;

    const hasTime = rawHour !== undefined;
    const hour = hasTime ? Number(rawHour) : 23;
    const minute = hasTime ? Number(rawMinute) : 59;
    const second = hasTime ? Number(rawSecond || 0) : 59;
    if (hour > 23 || minute > 59 || second > 59) return null;

    // Assignments store a timezone-free DATETIME whose wall time is PHT (UTC+8).
    const isoPht = `${dateKey}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}+08:00`;
    const instant = new Date(isoPht);
    if (!Number.isFinite(instant.getTime())) return null;

    return { dateKey, instant };
}

export function createCalendarView({
    getAssignments,
    getSubjectFor,
    getAssignmentStatus,
    openAssignmentDetails,
}) {
    const root = document.getElementById('assignment-calendar');
    const monthLabel = document.getElementById('calendar-month-label');
    const selectedDateLabel = document.getElementById('calendar-selected-date');
    const daySummary = document.getElementById('calendar-day-summary');
    const grid = document.getElementById('calendar-grid');
    const dayList = document.getElementById('calendar-day-assignments');
    const todayButton = document.getElementById('calendar-today-button');

    if (!root || !monthLabel || !selectedDateLabel || !daySummary || !grid || !dayList || !todayButton) {
        return { render() {} };
    }

    let selectedDate = getPhtDateKey();
    let visibleMonth = selectedDate.slice(0, 7);

    const monthFormatter = new Intl.DateTimeFormat('en-PH', {
        calendar: 'gregory',
        timeZone: 'UTC',
        month: 'long',
        year: 'numeric',
    });
    const fullDateFormatter = new Intl.DateTimeFormat('en-PH', {
        calendar: 'gregory',
        timeZone: 'UTC',
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
    });
    const dueTimeFormatter = new Intl.DateTimeFormat('en-PH', {
        timeZone: calendarTimeZone,
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
    });

    function getAssignmentsByPhtDate() {
        const grouped = new Map();
        for (const assignment of getAssignments()) {
            const due = parsePhtDueDate(assignment.due_date);
            if (!due) continue;
            if (!grouped.has(due.dateKey)) grouped.set(due.dateKey, []);
            grouped.get(due.dateKey).push({ assignment, due });
        }
        for (const items of grouped.values()) {
            items.sort((a, b) => a.due.instant.getTime() - b.due.instant.getTime());
        }
        return grouped;
    }

    function renderDayList(grouped) {
        const selectedDayItems = grouped.get(selectedDate) || [];
        const date = makeUtcDateFromKey(selectedDate);
        selectedDateLabel.textContent = date ? fullDateFormatter.format(date) : selectedDate;
        daySummary.textContent = `${selectedDayItems.length} assignment${selectedDayItems.length === 1 ? '' : 's'} due`;
        dayList.replaceChildren();

        if (!selectedDayItems.length) {
            const emptyItem = document.createElement('li');
            const emptyText = document.createElement('p');
            emptyText.className = 'calendar-empty-day';
            emptyText.textContent = 'No assignments due on this day.';
            emptyItem.append(emptyText);
            dayList.append(emptyItem);
            return;
        }

        const now = Date.now();
        for (const { assignment, due } of selectedDayItems) {
            const subject = getSubjectFor(assignment);
            const status = getAssignmentStatus(assignment, now);
            const subjectTitle = subject?.title ? `${subject.title}: ` : '';
            const assignmentTitle = assignment.title || 'Untitled assignment';
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'calendar-assignment';
            button.dataset.calendarAssignmentId = String(assignment.id);
            button.setAttribute(
                'aria-label',
                `${subjectTitle}${assignmentTitle}. Due ${dueTimeFormatter.format(due.instant)} PHT. ${status.label}. View details.`,
            );

            const title = document.createElement('span');
            title.className = 'calendar-assignment-title';
            title.textContent = `${subjectTitle}${assignmentTitle}`;

            const time = document.createElement('span');
            time.className = 'calendar-assignment-time';
            time.textContent = `Due ${dueTimeFormatter.format(due.instant)} PHT`;

            const badge = document.createElement('span');
            badge.className = `calendar-status calendar-status--${status.className}`;
            badge.textContent = status.label;

            button.append(title, time, badge);
            const item = document.createElement('li');
            item.append(button);
            dayList.append(item);
        }
    }

    function renderMonthGrid(grouped) {
        const [year, month] = visibleMonth.split('-').map(Number);
        const monthStart = new Date(Date.UTC(year, month - 1, 1, 12));
        const firstWeekday = monthStart.getUTCDay();
        const monthDate = monthFormatter.format(monthStart);
        monthLabel.textContent = monthDate;
        grid.setAttribute('aria-label', `${monthDate} calendar dates`);
        grid.replaceChildren();

        for (let index = 0; index < 42; index += 1) {
            const dayDate = new Date(Date.UTC(year, month - 1, index - firstWeekday + 1, 12));
            const dateKey = dateKeyFromUtcDate(dayDate);
            const dayItems = grouped.get(dateKey) || [];
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'calendar-day';
            button.dataset.calendarDate = dateKey;
            button.dataset.outsideMonth = String(dateKey.slice(0, 7) !== visibleMonth);
            button.dataset.calendarToday = String(dateKey === getPhtDateKey());
            button.setAttribute('aria-pressed', String(dateKey === selectedDate));
            const assignmentCount = dayItems.length;
            const countLabel = assignmentCount === 1
                ? '1 assignment due'
                : `${assignmentCount} assignments due`;
            const date = makeUtcDateFromKey(dateKey);
            button.setAttribute(
                'aria-label',
                `${date ? fullDateFormatter.format(date) : dateKey}, ${countLabel}`,
            );

            const number = document.createElement('span');
            number.className = 'calendar-day-number';
            number.textContent = String(dayDate.getUTCDate());

            const count = document.createElement('span');
            count.className = 'calendar-day-count';
            count.textContent = assignmentCount ? String(assignmentCount) : '';
            count.setAttribute('aria-hidden', 'true');

            button.append(number, count);
            grid.append(button);
        }
    }

    function render() {
        const grouped = getAssignmentsByPhtDate();
        renderMonthGrid(grouped);
        renderDayList(grouped);
    }

    function refreshVisibleStatuses() {
        const now = Date.now();
        const assignmentsById = new Map(
            getAssignments().map((assignment) => [String(assignment.id), assignment]),
        );

        for (const button of dayList.querySelectorAll('[data-calendar-assignment-id]')) {
            const assignment = assignmentsById.get(button.dataset.calendarAssignmentId);
            const due = assignment && parsePhtDueDate(assignment.due_date);
            const badge = button.querySelector('.calendar-status');
            if (!assignment || !due || !badge) continue;

            const status = getAssignmentStatus(assignment, now);
            badge.className = `calendar-status calendar-status--${status.className}`;
            badge.textContent = status.label;

            const subject = getSubjectFor(assignment);
            const subjectTitle = subject?.title ? `${subject.title}: ` : '';
            const assignmentTitle = assignment.title || 'Untitled assignment';
            button.setAttribute(
                'aria-label',
                `${subjectTitle}${assignmentTitle}. Due ${dueTimeFormatter.format(due.instant)} PHT. ${status.label}. View details.`,
            );
        }
    }

    function moveMonth(amount) {
        const [year, month] = visibleMonth.split('-').map(Number);
        const nextMonth = new Date(Date.UTC(year, month - 1 + amount, 1, 12));
        const nextYear = nextMonth.getUTCFullYear();
        const nextMonthNumber = nextMonth.getUTCMonth() + 1;
        const nextMonthKey = `${nextYear}-${pad2(nextMonthNumber)}`;
        const selectedDay = Number(selectedDate.slice(-2));
        const monthDays = new Date(Date.UTC(nextYear, nextMonthNumber, 0, 12)).getUTCDate();
        visibleMonth = nextMonthKey;
        selectedDate = `${nextMonthKey}-${pad2(Math.min(selectedDay, monthDays))}`;
        render();
    }

    root.addEventListener('click', (event) => {
        if (!(event.target instanceof Element)) return;

        const monthButton = event.target.closest('[data-calendar-month-step]');
        if (monthButton && root.contains(monthButton)) {
            moveMonth(Number(monthButton.dataset.calendarMonthStep) || 0);
            return;
        }

        const dateButton = event.target.closest('[data-calendar-date]');
        if (dateButton && root.contains(dateButton)) {
            selectedDate = dateButton.dataset.calendarDate;
            visibleMonth = selectedDate.slice(0, 7);
            render();
            return;
        }

        const assignmentButton = event.target.closest('[data-calendar-assignment-id]');
        if (assignmentButton && root.contains(assignmentButton)) {
            const assignment = getAssignments().find(
                (item) => String(item.id) === assignmentButton.dataset.calendarAssignmentId,
            );
            if (assignment) openAssignmentDetails(assignment);
        }
    });

    todayButton.addEventListener('click', () => {
        selectedDate = getPhtDateKey();
        visibleMonth = selectedDate.slice(0, 7);
        render();
    });

    render();

    let lastToday = getPhtDateKey();
    const statusRefresh = window.setInterval(() => {
        const calendarView = root.closest('[data-view="calendar"]');
        if (!calendarView || calendarView.hidden) return;

        const today = getPhtDateKey();
        if (today !== lastToday) {
            lastToday = today;
            render();
            return;
        }

        refreshVisibleStatuses();
    }, 60_000);
    window.addEventListener('pagehide', () => window.clearInterval(statusRefresh), { once: true });

    return { render };
}
