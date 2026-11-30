const apiBaseUrl = "http://localhost:3000";
const welcomeHeading = document.getElementById("dashboard-welcome");

async function loadDashboardWelcome() {
  try {
    const response = await fetch(`${apiBaseUrl}/api/v1/users/me`, {
      method: "GET",
      credentials: "include",
      headers: { Accept: "application/json" },
    });

    if (!response.ok) return;

    const result = await response.json().catch(() => null);
    const name = typeof result?.data?.name === "string"
      ? result.data.name.trim()
      : "";

    if (name) welcomeHeading.textContent = `Welcome back, ${name}!`;
  } catch {
    // Keep the static greeting if the profile request is unavailable.
  }
}

if (welcomeHeading) void loadDashboardWelcome();
