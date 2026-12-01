(() => {
    const themeStorageKey = 'assignment-notifier-theme';
    const root = document.documentElement;
    const systemTheme = window.matchMedia('(prefers-color-scheme: dark)');

    function readSavedTheme() {
        try {
            const savedTheme = localStorage.getItem(themeStorageKey);
            return savedTheme === 'dark' || savedTheme === 'light' ? savedTheme : null;
        } catch {
            return null;
        }
    }

    function applyTheme(theme) {
        const isDark = theme === 'dark';
        root.dataset.theme = isDark ? 'dark' : 'light';
        root.style.colorScheme = isDark ? 'dark' : 'light';

        const toggle = document.getElementById('theme-toggle');
        const label = document.getElementById('theme-toggle-label');
        const nextTheme = isDark ? 'light' : 'dark';
        const actionLabel = `Switch to ${nextTheme} mode`;

        if (toggle) {
            toggle.setAttribute('aria-pressed', String(isDark));
            toggle.setAttribute('aria-label', actionLabel);
            toggle.title = actionLabel;
        }
        if (label) label.textContent = `${nextTheme[0].toUpperCase()}${nextTheme.slice(1)} mode`;
    }

    applyTheme(readSavedTheme() || (systemTheme.matches ? 'dark' : 'light'));

    document.addEventListener('DOMContentLoaded', () => {
        applyTheme(root.dataset.theme === 'dark' ? 'dark' : 'light');
        const toggle = document.getElementById('theme-toggle');
        toggle?.addEventListener('click', () => {
            const nextTheme = root.dataset.theme === 'dark' ? 'light' : 'dark';
            applyTheme(nextTheme);
            try {
                localStorage.setItem(themeStorageKey, nextTheme);
            } catch {
                // The toggle still works for this page when storage is unavailable.
            }
        });

        systemTheme.addEventListener('change', (event) => {
            if (!readSavedTheme()) applyTheme(event.matches ? 'dark' : 'light');
        });
    }, { once: true });
})();
