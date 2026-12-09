const apiBaseUrl = window.API_BASE_URL;
const status = document.getElementById("admin-status");
const usersBody = document.getElementById("users-table-body");
const auditBody = document.getElementById("audit-table-body");
const refreshButton = document.getElementById("refresh-admin-data");
let currentUserId = null;

function showStatus(message, tone = "info") {
  status.textContent = message;
  status.dataset.tone = tone;
}

async function apiRequest(path, options = {}) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    credentials: "include",
    ...options,
    headers: {
      Accept: "application/json",
      ...(options.body ? { "Content-Type": "application/json" } : {}),
      ...options.headers,
    },
  });
  const result = await response.json().catch(() => null);
  if (!response.ok) {
    if (response.status === 401) window.location.replace("/login.html");
    throw new Error(result?.message || "The request could not be completed.");
  }
  return result?.data;
}

function addCell(row, value) {
  const cell = document.createElement("td");
  cell.textContent = value == null || value === "" ? "—" : String(value);
  row.append(cell);
  return cell;
}

function renderUsers(users) {
  usersBody.replaceChildren();
  if (!users.length) {
    const row = document.createElement("tr");
    const cell = addCell(row, "No accounts found.");
    cell.colSpan = 5;
    usersBody.append(row);
    return;
  }

  for (const user of users) {
    const row = document.createElement("tr");
    addCell(row, user.name);
    addCell(row, user.email);
    addCell(row, user.role === "admin" ? "Admin" : "Staff");
    addCell(row, user.created_at);

    const actionCell = document.createElement("td");
    const controls = document.createElement("div");
    controls.className = "role-controls";
    const label = document.createElement("label");
    const select = document.createElement("select");
    const selectId = `role-user-${user.id}`;
    label.htmlFor = selectId;
    label.textContent = `Role for ${user.name}`;
    select.id = selectId;
    select.setAttribute("aria-label", label.textContent);

    for (const [value, title] of [["staff", "Staff"], ["admin", "Admin"]]) {
      const option = document.createElement("option");
      option.value = value;
      option.textContent = title;
      option.selected = user.role === value;
      select.append(option);
    }

    const save = document.createElement("button");
    save.className = "role-save";
    save.type = "button";
    save.textContent = "Save role";
    save.addEventListener("click", async () => {
      save.disabled = true;
      try {
        const updatedUser = await apiRequest(`/api/v1/users/${encodeURIComponent(user.id)}/role`, {
          method: "PATCH",
          body: JSON.stringify({ role: select.value }),
        });
        showStatus(`Updated ${user.name} to ${select.value === "admin" ? "Admin" : "Staff"}.`, "success");
        if (Number(updatedUser?.id) === Number(currentUserId) && updatedUser.role !== "admin") {
          window.location.assign("/index.html");
          return;
        }
        await loadAdminData();
      } catch (error) {
        showStatus(error.message, "error");
      } finally {
        save.disabled = false;
      }
    });

    controls.append(label, select, save);
    actionCell.append(controls);
    row.append(actionCell);
    usersBody.append(row);
  }
}

function formatDetails(details) {
  if (typeof details === "string") {
    try { details = JSON.parse(details); } catch { return details; }
  }
  return JSON.stringify(details ?? {}, null, 2);
}

// Feature 5: red warning banner when intrusion alerts exist in the audit log.
const alertBanner = document.createElement("div");
alertBanner.setAttribute("role", "alert");
alertBanner.hidden = true;
Object.assign(alertBanner.style, {
  margin: "0 0 1rem",
  padding: "1rem 1.2rem",
  borderRadius: "0.8rem",
  background: "#a32323",
  color: "#ffffff",
  fontWeight: "700",
});
status.after(alertBanner);

function renderIntrusionBanner(events) {
  const alerts = events.filter((event) => event.action === "security.intrusion_alert");
  if (!alerts.length) {
    alertBanner.hidden = true;
    return;
  }
  const latest = alerts[0];
  alertBanner.textContent =
    `⚠ Intrusion alert: ${alerts.length} suspicious activity alert(s) detected. ` +
    `Latest: ${latest.created_at} from IP ${latest.ip_address || "unknown"} (repeated failed sign-ins).`;
  alertBanner.hidden = false;
}

function renderAuditEvents(events) {
  renderIntrusionBanner(events);
  auditBody.replaceChildren();
  if (!events.length) {
    const row = document.createElement("tr");
    const cell = addCell(row, "No audit events recorded yet.");
    cell.colSpan = 6;
    auditBody.append(row);
    return;
  }

  for (const event of events) {
    const row = document.createElement("tr");
    addCell(row, event.created_at);
    addCell(row, event.actor_name || (event.actor_user_id ? `User ${event.actor_user_id}` : "System / unknown user"));
    addCell(row, event.action);
    addCell(row, event.target_id ? `${event.target_type} #${event.target_id}` : event.target_type);
    const details = addCell(row, formatDetails(event.details_json));
    details.className = "audit-details";
    addCell(row, event.ip_address);
    if (event.action === "security.intrusion_alert") {
      row.style.outline = "2px solid #e04545";
      row.style.fontWeight = "700";
    }
    auditBody.append(row);
  }
}

async function loadAdminData() {
  refreshButton.disabled = true;
  showStatus("Loading administration data…");
  try {
    const [currentUser, users, events] = await Promise.all([
      apiRequest("/api/v1/users/me"),
      apiRequest("/api/v1/users/"),
      apiRequest("/api/v1/admin/audit?limit=100"),
    ]);
    currentUserId = currentUser?.id ?? null;
    renderUsers(Array.isArray(users) ? users : []);
    renderAuditEvents(Array.isArray(events) ? events : []);
    showStatus("Administration data is up to date.", "success");
  } catch (error) {
    showStatus(error.message, "error");
  } finally {
    refreshButton.disabled = false;
  }
}

// Feature 7: Backup and Restore panel (Admin only).
const backupPanel = document.createElement("section");
backupPanel.className = "admin-panel";
const backupHeading = document.createElement("h2");
backupHeading.textContent = "Backup and restore";
const backupHelp = document.createElement("p");
backupHelp.textContent =
  "Download a copy of the database, or restore one from a backup file. Restoring replaces all current data.";
const backupMessage = document.createElement("p");
backupMessage.setAttribute("role", "status");
const downloadButton = document.createElement("button");
downloadButton.type = "button";
downloadButton.className = "refresh-button";
downloadButton.textContent = "Download backup";
const restoreInput = document.createElement("input");
restoreInput.type = "file";
restoreInput.accept = "application/json,.json";
restoreInput.hidden = true;
const restoreButton = document.createElement("button");
restoreButton.type = "button";
restoreButton.className = "refresh-button";
restoreButton.textContent = "Restore from file";
restoreButton.style.marginInlineStart = "0.75rem";
backupPanel.append(backupHeading, backupHelp, downloadButton, restoreButton, restoreInput, backupMessage);
document.querySelector("main").append(backupPanel);

downloadButton.addEventListener("click", async () => {
  backupMessage.textContent = "Preparing backup…";
  try {
    const response = await fetch(`${apiBaseUrl}/api/v1/admin/backup`, { credentials: "include" });
    if (!response.ok) throw new Error("The backup could not be created.");
    const blob = await response.blob();
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `assignment-notifier-backup-${new Date().toISOString().replace(/[:.]/g, "-")}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
    backupMessage.textContent = "Backup downloaded.";
    void loadAdminData();
  } catch (error) {
    backupMessage.textContent = error.message;
  }
});

restoreButton.addEventListener("click", () => restoreInput.click());

restoreInput.addEventListener("change", async () => {
  const file = restoreInput.files[0];
  restoreInput.value = "";
  if (!file) return;
  if (!window.confirm(`Restore "${file.name}"? This replaces ALL current data.`)) return;
  backupMessage.textContent = "Restoring…";
  try {
    const backup = JSON.parse(await file.text());
    await apiRequest("/api/v1/admin/backup/restore", {
      method: "POST",
      body: JSON.stringify(backup),
    });
    backupMessage.textContent = "Backup restored successfully.";
    void loadAdminData();
  } catch (error) {
    backupMessage.textContent = error instanceof SyntaxError ? "That file is not valid JSON." : error.message;
  }
});

refreshButton.addEventListener("click", () => void loadAdminData());
void loadAdminData();