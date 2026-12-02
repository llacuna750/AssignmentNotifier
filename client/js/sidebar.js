import { sidebarStateValidator, toggleSideBarState, sidebarView } from './stateSidebar.js';

// * Initializes sidebar behavior and keeps the navigation state in sync with the viewport.
export function sidebarStateChanger () {
    // * Locate the controls responsible for opening and updating the sidebar.
    const hamburger = document.getElementById('hamburger');
    const navigation = document.getElementById('home-assTask-calender');
    if (!hamburger || !navigation) return;

    // * Detect whether the layout is in its mobile navigation mode.
    const mobileNav = window.matchMedia('(max-width: 64rem)');

    // * Use the default only when there is no saved state yet.
    if (localStorage.getItem('lastAction') === null) {
        sidebarStateValidator('Close Sidebar');
    }
    
    // * Applies the appropriate popover or desktop sidebar behavior for the current viewport.
    function syncNavigationMode() {
        if (mobileNav.matches) {
            navigation.setAttribute('popover', 'auto');
            hamburger.setAttribute('popovertarget', navigation.id);
        } else {
            if (navigation.matches(':popover-open')) navigation.hidePopover();
            navigation.removeAttribute('popover');
            hamburger.removeAttribute('popovertarget');
        }
        sidebarView();
    }

    hamburger.addEventListener('click', function () {
        // * On mobile the button's native popover behavior opens the nav.
        if (mobileNav.matches) return;

        // * Toggle and render the desktop sidebar state.
        toggleSideBarState();
        sidebarView();
    });

    // * Keep accessibility state and layout updates synchronized with navigation changes.
    navigation.addEventListener('toggle', sidebarView);
    mobileNav.addEventListener('change', syncNavigationMode);
    syncNavigationMode();
}

sidebarStateChanger()

// * Configures the sign-out button and reports sign-out status to the user.
function sidebarSignOut() {
    // * Locate the button and optional status message for sign-out feedback.
    const signOutButton = document.getElementById('sign-out');
    const statusMessage = document.getElementById('sign-out-status');
    if (!signOutButton) return;

    // * Send the sign-out request and prevent repeated submissions while it is pending.
    signOutButton.addEventListener('click', async () => {
        signOutButton.disabled = true;
        signOutButton.setAttribute('aria-busy', 'true');
        if (statusMessage) statusMessage.textContent = '';

        try {
            // * Ask the server to end the current authenticated session.
            const response = await fetch(`${window.API_BASE_URL}/api/v1/auth/sign-out`, {
                method: 'POST',
                credentials: 'include',
            });

            // * Convert a failed sign-out response into an error the interface can display.
            if (!response.ok) {
                const result = await response.json().catch(() => ({}));
                throw new Error(result.message || 'Could not sign out. Please try again.');
            }

            // * Return the user to the login page after sign-out succeeds.
            window.location.replace('./login.html');
        } catch (error) {
            // * Show a server or network error when sign-out fails.
            if (statusMessage) {
                statusMessage.textContent = error instanceof Error
                    ? error.message
                    : 'Could not sign out. Please try again.';
            }
        } finally {
            // * Restore the sign-out control after the request finishes.
            signOutButton.disabled = false;
            signOutButton.removeAttribute('aria-busy');
        }
    });
}

sidebarSignOut(); 

// * Initializes in-page navigation between dashboard and other app views.
function pageNavigation() {
    // * Collect the navigation links and the view sections they control.
    const links = [...document.querySelectorAll('[data-view-link]')];
    const views = [...document.querySelectorAll('[data-view]')];

    if (!links.length || !views.length) return;

    // * Shows one view, updates navigation state, and optionally moves keyboard focus.
    function activateView(viewName, moveFocus = false) {
        const activeView = views.find((view) => view.dataset.view === viewName);
        if (!activeView) return false;

        views.forEach((view) => {
            view.hidden = view !== activeView;
        });

        // * Update active-link semantics and the shared dashboard navigation styling.
        links.forEach((link) => {
            const isActive = link.dataset.viewLink === viewName;
            const navItem = link.querySelector('div');

            if (isActive) {
                link.setAttribute('aria-current', 'page');
            } else {
                link.removeAttribute('aria-current');
            }

            // * Reuse the existing active-nav style and color from the dashboard.
            navItem?.classList.toggle('dashboardIcon', isActive);
        });

        const activeLink = links.find((link) => link.dataset.viewLink === viewName);
        document.title = `${activeLink?.getAttribute('aria-label') || 'Dashboard'} | Assignment Notifier App`;

        // * Move focus to the activated view only for direct user navigation.
        if (moveFocus) activeView.focus({ preventScroll: true });
        return true;
    }

    // * Handle navigation-link clicks without performing a full page reload.
    links.forEach((link) => {
        link.addEventListener('click', (event) => {
            if (
                event.button !== 0 ||
                event.metaKey ||
                event.ctrlKey ||
                event.shiftKey ||
                event.altKey
            ) return;

            event.preventDefault();

            // * Close a mobile popover navigation after the user chooses a view.
            const navigation = link.closest('nav');
            if (navigation?.matches(':popover-open')) navigation.hidePopover();

            const viewName = link.dataset.viewLink;
            if (window.location.hash !== `#${viewName}`) {
                window.history.pushState(null, '', `#${viewName}`);
            }

            activateView(viewName, true);
        });
    });

    function activateFromLocation() {
        const viewName = window.location.hash.slice(1);
        if (!activateView(viewName, true)) activateView('dashboard');
    }

    window.addEventListener('popstate', activateFromLocation);
    window.addEventListener('hashchange', activateFromLocation);

    const initialView = window.location.hash.slice(1);
    if (!activateView(initialView)) activateView('dashboard');
}

pageNavigation();

/*
for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    console.log(key, localStorage.getItem(key));
}                                                                                                                                                                                                                                                                                                           

localStorage.setItem('key1', 'talusi')
localStorage.setItem('2', 'jabol')
localStorage.setItem('k3', 'jakoy')


1. Get existing items or start with an empty array
let items = JSON.parse(localStorage.getItem('myList')) || [];

2. Add the new item
items.push('New Value');

3. Save it back with the same key
localStorage.setItem('myList', JSON.stringify(items));


let books = JSON.parse(localStorage.getItem("books")) || [];



function saveBooks() {
    localStorage.setItem("books", JSON.stringify(books));
}

books.push('dang')

const athlete1 = { name: "Alice", age: "50" };
const athlete2 = { name: "Dave", age: "51" };
const athlete3 = { name: "Nicky", age: "49" };

// * Map Object
const finishers = new Map();

finishers.set(athlete1, 10000);
finishers.set(athlete2, 7000);

console.log(finishers);
saveBooks()
*/

