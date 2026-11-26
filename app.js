import { initializeApp } from "https://www.gstatic.com/firebasejs/10.13.2/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-auth.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  addDoc,
  deleteDoc,
  query,
  orderBy,
  limit
} from "https://www.gstatic.com/firebasejs/10.13.2/firebase-firestore.js";
import { firebaseConfig } from "./firebase-config.js";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

let isDemoMode = false;
let currentAdminUser = null;
let cachedUsers = [];
let cachedAuditLogs = [];
let cachedAdmins = [];
let cachedFlags = {
  maintenanceMode: false,
  maintenanceMessage: "Scheduled maintenance in progress. Offline mode remains available.",
  smsImportGlobalEnabled: true,
  cloudAiGlobalEnabled: true,
  partnerSyncGlobalEnabled: false,
  freeOcrMonthlyLimit: 5,
  minSupportedVersion: "3.0.0",
  announcementActive: false,
  announcementTitle: "",
  announcementBody: ""
};
let cachedPricing = {
  monthlyLabel: "₹99",
  yearlyLabel: "₹799",
  lifetimeLabel: "₹1,999",
  yearlyBadge: "Save 33%",
  promoText: ""
};

// DOM Shortcuts
const $ = (id) => document.getElementById(id);
const show = (el) => el.classList.remove("hidden");
const hide = (el) => el.classList.add("hidden");

function toast(message) {
  const el = $("toast");
  el.textContent = message;
  show(el);
  clearTimeout(window.__toastTimer);
  window.__toastTimer = setTimeout(() => hide(el), 3400);
}

function escapeHtml(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function formatTime(ms) {
  if (!ms) return "—";
  return new Date(ms).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });
}

// Theme Handling (Light / Dark)
const savedTheme = localStorage.getItem("smartspend_admin_theme") || "light";
document.documentElement.setAttribute("data-theme", savedTheme);
$("themeToggleBtn").textContent = savedTheme === "dark" ? "Light Mode" : "Dark Mode";

$("themeToggleBtn").addEventListener("click", () => {
  const next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem("smartspend_admin_theme", next);
  $("themeToggleBtn").textContent = next === "dark" ? "Light Mode" : "Dark Mode";
});

// Mobile Sidebar Drawer
$("menuBtn").addEventListener("click", () => {
  $("sidebar").classList.toggle("open");
  $("sidebarBackdrop").classList.toggle("open");
});
$("sidebarBackdrop").addEventListener("click", () => {
  $("sidebar").classList.remove("open");
  $("sidebarBackdrop").classList.remove("open");
});

// Navigation Tabs
const tabTitles = {
  overview: "Overview & Health",
  users: "Users & Pro Plans",
  flags: "Feature Flags & Broadcasts",
  pricing: "Pricing & Paywall",
  backend: "FastAPI AI Backend",
  audit: "Admin Audit & Access"
};

document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.addEventListener("click", () => {
    const tab = btn.dataset.tab;
    document.querySelectorAll(".nav-item").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    document.querySelectorAll(".tab-panel").forEach((p) => hide(p));
    show($(`tab-${tab}`));
    $("pageTitle").textContent = tabTitles[tab] || "Admin Panel";
    $("sidebar").classList.remove("open");
    $("sidebarBackdrop").classList.remove("open");
  });
});

// ==============================================================================
// AUTHENTICATION & ADMIN VERIFICATION
// ==============================================================================
$("loginForm").addEventListener("submit", async (e) => {
  e.preventDefault();
  hide($("loginAlert"));
  hide($("loginInfo"));
  const email = $("adminEmail").value.trim();
  const password = $("adminPassword").value;
  $("loginBtn").disabled = true;
  $("loginBtn").textContent = "Verifying Admin Credentials...";

  try {
    isDemoMode = false;
    await signInWithEmailAndPassword(auth, email, password);
  } catch (err) {
    $("loginAlert").textContent = friendlyAuthError(err.message);
    show($("loginAlert"));
  } finally {
    $("loginBtn").disabled = false;
    $("loginBtn").textContent = "Sign In to Admin Panel";
  }
});

$("forgotPwBtn").addEventListener("click", async () => {
  hide($("loginAlert"));
  hide($("loginInfo"));
  const email = $("adminEmail").value.trim();
  if (!email) {
    $("loginAlert").textContent = "Enter your admin email address first.";
    show($("loginAlert"));
    return;
  }
  try {
    await sendPasswordResetEmail(auth, email);
    $("loginInfo").textContent = `Password reset email sent to ${email}.`;
    show($("loginInfo"));
  } catch (err) {
    $("loginAlert").textContent = friendlyAuthError(err.message);
    show($("loginAlert"));
  }
});

$("demoModeBtn").addEventListener("click", () => {
  isDemoMode = true;
  currentAdminUser = { uid: "demo_admin_uid", email: "demo-admin@smartspend.app" };
  loadDemoData();
  enterAdminShell();
  toast("Preview Demo Mode active (changes stay in memory).");
});

$("logoutBtn").addEventListener("click", async () => {
  if (!isDemoMode) {
    await signOut(auth);
  }
  isDemoMode = false;
  currentAdminUser = null;
  hide($("adminShell"));
  show($("loginView"));
  toast("Signed out cleanly.");
});

onAuthStateChanged(auth, async (user) => {
  if (isDemoMode) return;
  if (!user) {
    hide($("adminShell"));
    show($("loginView"));
    return;
  }

  try {
    const adminDoc = await getDoc(doc(db, "admins", user.uid));
    if (!adminDoc.exists() || adminDoc.data()?.active !== true) {
      await signOut(auth);
      $("loginAlert").innerHTML =
        `Access denied for <strong>${escapeHtml(user.email)}</strong>.<br>` +
        `To authorize yourself as Super Admin, create Firestore document <code>admins/${escapeHtml(user.uid)}</code> with field <code>active: true</code> (boolean) and <code>email: "${escapeHtml(user.email)}"</code>.`;
      show($("loginAlert"));
      return;
    }

    currentAdminUser = user;
    enterAdminShell();
    await loadAllLiveData();
  } catch (err) {
    await signOut(auth);
    $("loginAlert").textContent = `Admin verification error: ${err.message}. Make sure Firestore Rules are published and admins/${user.uid} exists.`;
    show($("loginAlert"));
  }
});

function enterAdminShell() {
  hide($("loginView"));
  show($("adminShell"));
  $("adminIdentity").textContent = `${currentAdminUser.email} (${currentAdminUser.uid.slice(0, 10)}...)`;
  $("modeBadge").textContent = isDemoMode ? "Demo Preview" : "Live: smart-spend-496ab";
  $("modeBadge").className = isDemoMode ? "pill pill-amber" : "pill pill-mint";
}

function friendlyAuthError(msg = "") {
  if (msg.includes("invalid-credential") || msg.includes("wrong-password")) return "Invalid email or password.";
  if (msg.includes("operation-not-allowed")) return "Enable Email/Password sign-in in Firebase Console -> Authentication -> Sign-in method.";
  return msg;
}

// ==============================================================================
// DATA LOADING (LIVE FIRESTORE + DEMO MODE)
// ==============================================================================
$("refreshAllBtn").addEventListener("click", async () => {
  if (isDemoMode) {
    renderAll();
    toast("Demo dashboard refreshed.");
  } else {
    await loadAllLiveData();
    toast("Synced live data from Firestore.");
  }
});

async function loadAllLiveData() {
  try {
    const [usersSnap, flagsSnap, pricingSnap, auditSnap, adminsSnap] = await Promise.all([
      getDocs(collection(db, "users")),
      getDoc(doc(db, "app_config", "global")),
      getDoc(doc(db, "app_config", "pricing")),
      getDocs(query(collection(db, "admin_audit_logs"), orderBy("createdAt", "desc"), limit(50))),
      getDocs(collection(db, "admins"))
    ]);

    cachedUsers = usersSnap.docs.map((d) => ({ uid: d.id, ...d.data() }));
    if (flagsSnap.exists()) cachedFlags = { ...cachedFlags, ...flagsSnap.data() };
    if (pricingSnap.exists()) cachedPricing = { ...cachedPricing, ...pricingSnap.data() };
    cachedAuditLogs = auditSnap.docs.map((d) => ({ id: d.id, ...d.data() }));
    cachedAdmins = adminsSnap.docs.map((d) => ({ uid: d.id, ...d.data() }));

    renderAll();
  } catch (err) {
    toast(`Firestore load error: ${err.message}`);
  }
}

function loadDemoData() {
  const now = Date.now();
  cachedUsers = [
    { uid: "uid_adarsh_01", displayName: "Adarsh Anand", email: "adarsh@smartspend.app", subscriptionTier: "PRO_YEARLY", isSuspended: false, updatedAt: now - 3600000 },
    { uid: "uid_priya_02", displayName: "Priya Sharma", email: "priya.sharma@example.in", subscriptionTier: "FREE", isSuspended: false, updatedAt: now - 86400000 },
    { uid: "uid_rohit_03", displayName: "Rohit Verma", email: "rohit.v@example.in", subscriptionTier: "PRO_LIFETIME", isSuspended: false, updatedAt: now - 172800000 },
    { uid: "uid_test_04", displayName: "Test Abuse Account", email: "spam@example.in", subscriptionTier: "FREE", isSuspended: true, updatedAt: now - 259200000 }
  ];
  cachedAdmins = [{ uid: "demo_admin_uid", email: "demo-admin@smartspend.app", role: "SUPER_ADMIN", active: true }];
  cachedAuditLogs = [
    { id: "log_1", action: "GRANT_PRO", adminEmail: "demo-admin@smartspend.app", detail: "Upgraded uid_adarsh_01 to PRO_YEARLY", createdAt: now - 1800000 },
    { id: "log_2", action: "UPDATE_FLAGS", adminEmail: "demo-admin@smartspend.app", detail: "Set freeOcrMonthlyLimit=5, partnerSync=false", createdAt: now - 7200000 }
  ];
  renderAll();
}

async function recordAdminAudit(action, detail) {
  const entry = {
    action,
    detail,
    adminUid: currentAdminUser.uid,
    adminEmail: currentAdminUser.email,
    createdAt: Date.now()
  };
  cachedAuditLogs.unshift({ id: `local_${Date.now()}`, ...entry });
  if (!isDemoMode) {
    await addDoc(collection(db, "admin_audit_logs"), entry);
  }
  renderAuditAndAdmins();
  renderOverview();
}

// ==============================================================================
// RENDERING FUNCTIONS
// ==============================================================================
function renderAll() {
  renderOverview();
  renderUsersTable();
  populateFlagInputs();
  populatePricingInputs();
  renderAuditAndAdmins();
}

function renderOverview() {
  const total = cachedUsers.length;
  const pro = cachedUsers.filter((u) => (u.subscriptionTier || "FREE").startsWith("PRO")).length;
  const free = total - pro;

  $("kpiTotalUsers").textContent = total;
  $("kpiProUsers").textContent = pro;
  $("kpiFreeUsers").textContent = free;
  $("kpiMaintenance").textContent = cachedFlags.maintenanceMode ? "ON" : "OFF";
  $("kpiMaintenance").style.color = cachedFlags.maintenanceMode ? "var(--coral)" : "var(--mint-dark)";
  $("kpiMinVersion").textContent = `Min App Version: ${cachedFlags.minSupportedVersion}`;

  $("overviewFlagsList").innerHTML = `
    <div style="display:flex; justify-content:space-between;"><span>SMS Import Global</span><span class="pill ${cachedFlags.smsImportGlobalEnabled ? "pill-mint" : "pill-coral"}">${cachedFlags.smsImportGlobalEnabled ? "Enabled" : "Disabled"}</span></div>
    <div style="display:flex; justify-content:space-between;"><span>Cloud AI Insights</span><span class="pill ${cachedFlags.cloudAiGlobalEnabled ? "pill-mint" : "pill-coral"}">${cachedFlags.cloudAiGlobalEnabled ? "Enabled" : "Fallback Only"}</span></div>
    <div style="display:flex; justify-content:space-between;"><span>Partner / AA Sync</span><span class="pill ${cachedFlags.partnerSyncGlobalEnabled ? "pill-mint" : "pill-amber"}">${cachedFlags.partnerSyncGlobalEnabled ? "Active" : "Disabled (Safe)"}</span></div>
    <div style="display:flex; justify-content:space-between;"><span>Free OCR Limit</span><span class="pill pill-indigo">${cachedFlags.freeOcrMonthlyLimit} scans / month</span></div>
    <div style="display:flex; justify-content:space-between;"><span>Broadcast Banner</span><span class="pill ${cachedFlags.announcementActive ? "pill-indigo" : "pill-amber"}">${cachedFlags.announcementActive ? "Live" : "Hidden"}</span></div>
  `;

  $("overviewAuditList").innerHTML = cachedAuditLogs.slice(0, 5).map((log) => `
    <div style="padding:10px; border-radius:10px; background:var(--surface-alt);">
      <div style="display:flex; justify-content:space-between; font-weight:600;">
        <span style="color:var(--indigo);">${escapeHtml(log.action)}</span>
        <span style="font-size:11.5px; color:var(--text-muted);">${formatTime(log.createdAt)}</span>
      </div>
      <div style="margin-top:4px;">${escapeHtml(log.detail)}</div>
    </div>
  `).join("") || `<p style="color:var(--text-muted);">No admin audit events recorded yet.</p>`;
}

$("userSearchInput").addEventListener("input", renderUsersTable);
$("userTierFilter").addEventListener("change", renderUsersTable);

function renderUsersTable() {
  const q = $("userSearchInput").value.trim().toLowerCase();
  const filter = $("userTierFilter").value;

  const filtered = cachedUsers.filter((u) => {
    const tier = u.subscriptionTier || "FREE";
    const isPro = tier.startsWith("PRO");
    if (filter === "FREE" && isPro) return false;
    if (filter === "PRO" && !isPro) return false;
    if (filter === "SUSPENDED" && !u.isSuspended) return false;
    if (q) {
      const hay = `${u.displayName || ""} ${u.email || ""} ${u.uid || ""}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const tbody = $("usersTableBody");
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="5" style="text-align:center; color:var(--text-muted); padding:24px;">No matching registered users found.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((u) => {
    const tier = u.subscriptionTier || "FREE";
    const statusPill = u.isSuspended
      ? `<span class="pill pill-coral">Suspended</span>`
      : `<span class="pill pill-mint">Active</span>`;
    return `
      <tr>
        <td><strong>${escapeHtml(u.displayName || "SmartSpend User")}</strong></td>
        <td>
          <div>${escapeHtml(u.email || "—")}</div>
          <div style="font-size:11px; color:var(--text-muted);">${escapeHtml(u.uid)}</div>
        </td>
        <td>
          <select class="tier-select" data-uid="${escapeHtml(u.uid)}" style="padding:6px 10px; border-radius:8px; border:1px solid var(--border); background:var(--surface-alt); color:var(--text);">
            ${["FREE", "PRO_MONTHLY", "PRO_YEARLY", "PRO_LIFETIME"].map((t) =>
              `<option value="${t}" ${tier === t ? "selected" : ""}>${t}</option>`
            ).join("")}
          </select>
        </td>
        <td>${statusPill}</td>
        <td>
          <button class="btn btn-sm ${u.isSuspended ? "btn-mint" : "btn-danger"} suspend-btn" data-uid="${escapeHtml(u.uid)}">
            ${u.isSuspended ? "Unsuspend" : "Suspend"}
          </button>
        </td>
      </tr>
    `;
  }).join("");

  tbody.querySelectorAll(".tier-select").forEach((sel) => {
    sel.addEventListener("change", async (e) => {
      const uid = e.target.dataset.uid;
      const newTier = e.target.value;
      const target = cachedUsers.find((u) => u.uid === uid);
      if (target) target.subscriptionTier = newTier;
      if (!isDemoMode) {
        await updateDoc(doc(db, "users", uid), { subscriptionTier: newTier, updatedAt: Date.now() });
      }
      await recordAdminAudit("CHANGE_PLAN", `Set ${uid} subscriptionTier to ${newTier}`);
      renderOverview();
      toast(`Updated plan to ${newTier}`);
    });
  });

  tbody.querySelectorAll(".suspend-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const uid = btn.dataset.uid;
      const target = cachedUsers.find((u) => u.uid === uid);
      if (!target) return;
      target.isSuspended = !target.isSuspended;
      if (!isDemoMode) {
        await updateDoc(doc(db, "users", uid), { isSuspended: target.isSuspended, updatedAt: Date.now() });
      }
      await recordAdminAudit(target.isSuspended ? "SUSPEND_USER" : "UNSUSPEND_USER", `User ${uid} suspended=${target.isSuspended}`);
      renderUsersTable();
      toast(target.isSuspended ? "Account suspended." : "Account restored.");
    });
  });
}

// ==============================================================================
// FEATURE FLAGS, ANNOUNCEMENTS & PRICING SAVES
// ==============================================================================
function populateFlagInputs() {
  $("flagMaintenance").checked = !!cachedFlags.maintenanceMode;
  $("flagMaintenanceMsg").value = cachedFlags.maintenanceMessage || "";
  $("flagSmsImport").checked = cachedFlags.smsImportGlobalEnabled !== false;
  $("flagCloudAi").checked = cachedFlags.cloudAiGlobalEnabled !== false;
  $("flagPartnerSync").checked = !!cachedFlags.partnerSyncGlobalEnabled;
  $("flagFreeOcrLimit").value = cachedFlags.freeOcrMonthlyLimit ?? 5;
  $("flagMinVersion").value = cachedFlags.minSupportedVersion || "3.0.0";
  $("flagAnnouncementActive").checked = !!cachedFlags.announcementActive;
  $("flagAnnouncementTitle").value = cachedFlags.announcementTitle || "";
  $("flagAnnouncementBody").value = cachedFlags.announcementBody || "";
}

async function persistGlobalFlags(actionLabel) {
  cachedFlags = {
    maintenanceMode: $("flagMaintenance").checked,
    maintenanceMessage: $("flagMaintenanceMsg").value.trim(),
    smsImportGlobalEnabled: $("flagSmsImport").checked,
    cloudAiGlobalEnabled: $("flagCloudAi").checked,
    partnerSyncGlobalEnabled: $("flagPartnerSync").checked,
    freeOcrMonthlyLimit: Number($("flagFreeOcrLimit").value) || 5,
    minSupportedVersion: $("flagMinVersion").value.trim() || "3.0.0",
    announcementActive: $("flagAnnouncementActive").checked,
    announcementTitle: $("flagAnnouncementTitle").value.trim(),
    announcementBody: $("flagAnnouncementBody").value.trim(),
    updatedAt: Date.now()
  };

  if (!isDemoMode) {
    await setDoc(doc(db, "app_config", "global"), cachedFlags, { merge: true });
  }
  await recordAdminAudit(actionLabel, `maintenance=${cachedFlags.maintenanceMode}, ocrLimit=${cachedFlags.freeOcrMonthlyLimit}, broadcast=${cachedFlags.announcementActive}`);
  renderOverview();
  toast("Global app config published live!");
}

$("saveFlagsBtn").addEventListener("click", () => persistGlobalFlags("UPDATE_FLAGS"));
$("saveAnnouncementBtn").addEventListener("click", () => persistGlobalFlags("UPDATE_BROADCAST"));

function populatePricingInputs() {
  $("priceMonthly").value = cachedPricing.monthlyLabel || "₹99";
  $("priceYearly").value = cachedPricing.yearlyLabel || "₹799";
  $("priceLifetime").value = cachedPricing.lifetimeLabel || "₹1,999";
  $("priceYearlyBadge").value = cachedPricing.yearlyBadge || "Save 33%";
  $("pricePromoText").value = cachedPricing.promoText || "";
}

$("savePricingBtn").addEventListener("click", async () => {
  cachedPricing = {
    monthlyLabel: $("priceMonthly").value.trim() || "₹99",
    yearlyLabel: $("priceYearly").value.trim() || "₹799",
    lifetimeLabel: $("priceLifetime").value.trim() || "₹1,999",
    yearlyBadge: $("priceYearlyBadge").value.trim() || "Save 33%",
    promoText: $("pricePromoText").value.trim(),
    updatedAt: Date.now()
  };
  if (!isDemoMode) {
    await setDoc(doc(db, "app_config", "pricing"), cachedPricing, { merge: true });
  }
  await recordAdminAudit("UPDATE_PRICING", `Monthly=${cachedPricing.monthlyLabel}, Yearly=${cachedPricing.yearlyLabel}, Lifetime=${cachedPricing.lifetimeLabel}`);
  toast("Paywall pricing config saved!");
});

// ==============================================================================
// FASTAPI AI BACKEND MONITOR & LIVE TESTER
// ==============================================================================
$("testBackendBtn").addEventListener("click", async () => {
  const baseUrl = $("backendUrlInput").value.trim().replace(/\/$/, "");
  const adminKey = $("backendAdminKeyInput").value.trim();
  $("backendResultBox").textContent = "Contacting FastAPI server...";
  try {
    const healthRes = await fetch(`${baseUrl}/health`);
    const healthJson = await healthRes.json();
    let statsJson = null;
    if (adminKey) {
      const statsRes = await fetch(`${baseUrl}/admin/stats`, { headers: { "X-Admin-Key": adminKey } });
      statsJson = await statsRes.json();
    }
    $("backendResultBox").textContent = JSON.stringify({ health: healthJson, adminStats: statsJson }, null, 2);
  } catch (err) {
    $("backendResultBox").textContent = `Connection failed: ${err.message}\nMake sure your FastAPI backend is running and reachable over HTTPS/localhost.`;
  }
});

$("loadBackendLogsBtn").addEventListener("click", async () => {
  const baseUrl = $("backendUrlInput").value.trim().replace(/\/$/, "");
  const adminKey = $("backendAdminKeyInput").value.trim();
  if (!adminKey) {
    toast("Enter your FastAPI X-Admin-Key first.");
    return;
  }
  try {
    const res = await fetch(`${baseUrl}/admin/audit-logs`, { headers: { "X-Admin-Key": adminKey } });
    const data = await res.json();
    $("backendResultBox").textContent = JSON.stringify(data, null, 2);
  } catch (err) {
    $("backendResultBox").textContent = `Failed to load backend logs: ${err.message}`;
  }
});

$("runCatTestBtn").addEventListener("click", async () => {
  const baseUrl = $("backendUrlInput").value.trim().replace(/\/$/, "");
  const tokenText = $("testMerchantInput").value.trim();
  $("catTestResultBox").textContent = "Running request...";
  try {
    const authRes = await fetch(`${baseUrl}/auth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user_id: currentAdminUser?.uid || "admin_tester" })
    });
    const { access_token } = await authRes.json();
    const catRes = await fetch(`${baseUrl}/transactions/categorize`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${access_token}` },
      body: JSON.stringify({ merchant_token: tokenText, amount_paise: 45000, is_expense: true })
    });
    const body = await catRes.json();
    $("catTestResultBox").textContent = `HTTP ${catRes.status}\n` + JSON.stringify(body, null, 2);
  } catch (err) {
    $("catTestResultBox").textContent = `Request failed: ${err.message}`;
  }
});

// ==============================================================================
// ADMIN ACCESS & AUDIT TRAIL
// ==============================================================================
$("addAdminBtn").addEventListener("click", async () => {
  const uid = $("newAdminUid").value.trim();
  const email = $("newAdminEmail").value.trim();
  if (!uid || !email) {
    toast("Enter both Firebase UID and Admin Email.");
    return;
  }
  const rec = { uid, email, role: "ADMIN", active: true, addedAt: Date.now() };
  cachedAdmins.push(rec);
  if (!isDemoMode) {
    await setDoc(doc(db, "admins", uid), rec, { merge: true });
  }
  await recordAdminAudit("ADD_ADMIN", `Granted admin access to ${email} (${uid})`);
  $("newAdminUid").value = "";
  $("newAdminEmail").value = "";
  toast(`Authorized ${email} as Admin.`);
});

function renderAuditAndAdmins() {
  $("adminsList").innerHTML = cachedAdmins.map((a) => `
    <div style="display:flex; justify-content:space-between; align-items:center; padding:10px 12px; border-radius:10px; background:var(--surface-alt);">
      <div>
        <div style="font-weight:600; font-size:13.5px;">${escapeHtml(a.email || a.uid)}</div>
        <div style="font-size:11px; color:var(--text-muted);">${escapeHtml(a.uid)} • ${escapeHtml(a.role || "ADMIN")}</div>
      </div>
      ${a.uid !== currentAdminUser?.uid ? `<button class="btn btn-danger btn-sm revoke-admin-btn" data-uid="${escapeHtml(a.uid)}">Revoke</button>` : `<span class="pill pill-mint">You</span>`}
    </div>
  `).join("");

  $("adminsList").querySelectorAll(".revoke-admin-btn").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const uid = btn.dataset.uid;
      cachedAdmins = cachedAdmins.filter((a) => a.uid !== uid);
      if (!isDemoMode) {
        await deleteDoc(doc(db, "admins", uid));
      }
      await recordAdminAudit("REVOKE_ADMIN", `Revoked admin privileges from ${uid}`);
      toast("Admin access revoked.");
    });
  });

  $("auditTableBody").innerHTML = cachedAuditLogs.map((log) => `
    <tr>
      <td>${formatTime(log.createdAt)}</td>
      <td><span class="pill pill-indigo">${escapeHtml(log.action)}</span></td>
      <td>${escapeHtml(log.adminEmail || "—")}</td>
      <td>${escapeHtml(log.detail)}</td>
    </tr>
  `).join("") || `<tr><td colspan="4" style="text-align:center; color:var(--text-muted);">No audit records yet.</td></tr>`;
}

$("exportAuditCsvBtn").addEventListener("click", () => {
  const rows = [["Timestamp", "Action", "AdminEmail", "Detail"]];
  cachedAuditLogs.forEach((l) => rows.push([formatTime(l.createdAt), l.action, l.adminEmail || "", l.detail || ""]));
  const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `smartspend_admin_audit_${Date.now()}.csv`;
  a.click();
});
