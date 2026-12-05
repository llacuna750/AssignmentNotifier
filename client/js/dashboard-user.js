const apiBaseUrl = window.API_BASE_URL;
const welcomeHeading = document.getElementById("dashboard-welcome");
const adminLink = document.getElementById("admin-link");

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
      ? result.data.name.trim().split(/\s+/u)[0]
      : "";
    const role = result?.data?.role;

    if (name) welcomeHeading.textContent = `Welcome back, ${name}!`;
    if (adminLink) adminLink.hidden = role !== "admin";
  } catch {
    // Keep the static greeting if the profile request is unavailable.
  }
}

if (welcomeHeading) void loadDashboardWelcome();

const profileDialog = document.getElementById("profile-dialog");
const profileLoadStatus = document.getElementById("profile-load-status");
const profileFullName = document.getElementById("profile-full-name");
const profileEmail = document.getElementById("profile-email");
const profileRole = document.getElementById("profile-role");
const passwordChangeForm = document.getElementById("password-change-form");
const passwordChangeStatus = document.getElementById("password-change-status");
const newPasswordInput = document.getElementById("new-password");
const confirmPasswordInput = document.getElementById("confirm-new-password");

document.getElementById("open-profile-dialog")?.addEventListener("click", async (event) => {
  if (!profileDialog) return;
  const navigation = event.currentTarget.closest("nav");
  if (navigation?.matches(":popover-open")) navigation.hidePopover();
  if (!profileDialog.open) profileDialog.showModal();

  profileLoadStatus.textContent = "Loading account details…";
  profileLoadStatus.removeAttribute("data-tone");
  passwordChangeStatus.textContent = "";
  passwordChangeStatus.removeAttribute("data-tone");

  try {
    const response = await fetch(apiBaseUrl + "/api/v1/users/me", {
      method: "GET",
      credentials: "include",
      headers: { Accept: "application/json" },
    });
    const result = await response.json().catch(() => null);

    if (!response.ok || !result?.data) {
      throw new Error(result?.message || "Your account details could not be loaded.");
    }

    const user = result.data;
    const fullName = typeof user.name === "string" ? user.name.trim() : "";
    const email = typeof user.email === "string" ? user.email.trim() : "";
    const role = user.role;

    profileFullName.textContent = fullName || "Not available";
    profileEmail.textContent = email || "Not available";
    profileRole.textContent = role === "admin"
      ? "Admin"
      : role === "staff"
        ? "Staff"
        : "Not available";
    profileLoadStatus.textContent = "";
  } catch (error) {
    profileLoadStatus.textContent = error.message || "Your account details could not be loaded.";
    profileLoadStatus.dataset.tone = "error";
  }
});

profileDialog?.querySelectorAll("[data-close-profile-dialog]").forEach((button) => {
  button.addEventListener("click", () => profileDialog.close());
});

function validatePasswordConfirmation() {
  const hasConfirmation = Boolean(confirmPasswordInput.value);
  const mismatch = hasConfirmation && newPasswordInput.value !== confirmPasswordInput.value;
  confirmPasswordInput.setCustomValidity(mismatch ? "The new passwords do not match." : "");
}

newPasswordInput?.addEventListener("input", validatePasswordConfirmation);
confirmPasswordInput?.addEventListener("input", validatePasswordConfirmation);
passwordChangeForm?.addEventListener("reset", () => {
  setTimeout(validatePasswordConfirmation);
});

profileDialog?.addEventListener("close", () => {
  passwordChangeForm?.reset();
  passwordChangeStatus.textContent = "";
  passwordChangeStatus.removeAttribute("data-tone");
});

passwordChangeForm?.addEventListener("submit", async (event) => {
  event.preventDefault();
  validatePasswordConfirmation();
  if (!passwordChangeForm.reportValidity()) return;

  const submitButton = passwordChangeForm.querySelector('[type="submit"]');
  submitButton.disabled = true;
  passwordChangeStatus.removeAttribute("data-tone");
  passwordChangeStatus.textContent = "Updating password…";

  try {
    const response = await fetch(`${apiBaseUrl}/api/v1/users/me/password`, {
      method: "PATCH",
      credentials: "include",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({
        currentPassword: passwordChangeForm.elements.currentPassword.value,
        newPassword: newPasswordInput.value,
      }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) throw new Error(result?.message || "Password could not be changed.");

    passwordChangeForm.reset();
    passwordChangeStatus.textContent = result.message || "Password changed successfully.";
    passwordChangeStatus.dataset.tone = "success";
  } catch (error) {
    passwordChangeStatus.textContent = error.message || "Network error. Please try again.";
    passwordChangeStatus.dataset.tone = "error";
  } finally {
    submitButton.disabled = false;
  }
});
