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

function renderAuditEvents(events) {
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

refreshButton.addEventListener("click", () => void loadAdminData());
void loadAdminData();
