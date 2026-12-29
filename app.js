import { initializeApp } from "https://www.gstatic.com/firebasejs/13.5.1/firebase-app.js";
import {
  getFirestore,
  doc,
  setDoc,
  onSnapshot
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-firestore.js";
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  sendPasswordResetEmail,
  signOut,
  onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/13.5.1/firebase-auth.js";

const firebaseConfig = {
  apiKey: "AIzaSyBvBHVaZ4dQIX-pQsmA5VWrCzKfQHGITRk",
  authDomain: "finances-tracker-95753.firebaseapp.com",
  projectId: "finances-tracker-95753",
  storageBucket: "finances-tracker-95753.firebasestorage.app",
  messagingSenderId: "1030016303263",
  appId: "1:1030016303263:web:d4314cefc099a25197a2aa",
  measurementId: "G-CVGHG0HJK9"
};

const app = initializeApp(firebaseConfig);
const db = getFirestore(app);
const auth = getAuth(app);

const STORAGE_KEY = "finances_tracker_pastel_v7";
const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December"
];

const DEFAULT_CATEGORIES = [
  { name: "Data", color: "#93c5fd", bg: "#e8f2ff", icon: "📶" },
  { name: "Rental Fee", color: "#f9a8d4", bg: "#fdebf4", icon: "🏠" },
  { name: "Grocery", color: "#86efac", bg: "#eafaf0", icon: "🛒" },
  { name: "Online Shopping", color: "#c4b5fd", bg: "#f2edff", icon: "🛍️" },
  { name: "Vas", color: "#fdba74", bg: "#fff2e6", icon: "✨" },
  { name: "Par", color: "#67e8f9", bg: "#e6fafd", icon: "🎯" },
  { name: "Weekly", color: "#fcd34d", bg: "#fff9e0", icon: "🗓️" }
];

const WEEKLY_SUBCATEGORIES = [
  "Pasalubong", "Fare", "Meals", "Snacks", "Boarding", "School", "Extra"
];

const PASTEL_SWATCHES = [
  { color: "#a5b4fc", bg: "#eef0ff" },
  { color: "#f9a8d4", bg: "#fdebf4" },
  { color: "#6ee7b7", bg: "#e7fbf3" },
  { color: "#fcd34d", bg: "#fff8df" },
  { color: "#7dd3fc", bg: "#e8f6ff" }
];

const currentMonthName = MONTHS[new Date().getMonth()];

function defaultState() {
  const budgets = {};
  MONTHS.forEach((m) => {
    budgets[m] = {};
    DEFAULT_CATEGORIES.forEach((c) => {
      budgets[m][c.name] = 0;
    });
  });
  return {
    selectedMonth: currentMonthName,
    activeTab: "home",
    theme: "light",
    categories: DEFAULT_CATEGORIES.map((c) => ({ ...c })),
    weeklySubCategories: [...WEEKLY_SUBCATEGORIES],
    budgets,
    targetMonthlyBudgets: {},
    expenses: [],
    notifications: { enabled: false, time: "20:00" },
    account: { email: "", name: "", signedIn: false },
    usedMonths: [currentMonthName],
    updatedAt: 0
  };
}

let state = loadLocalState();
let currentUser = null;
let authReady = false;
let profileLoaded = false;
let unsubscribeSnapshot = null;
let syncDebounceTimer = null;
let pendingBudgetWrite = false;
let modalTarget = { category: "Weekly", subCategory: null };
let reminderIntervalId = null;

function loadLocalState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    return hydrateState(parsed);
  } catch {
    return defaultState();
  }
}

function hydrateState(raw) {
  const base = defaultState();
  const merged = { ...base, ...(raw || {}) };
  merged.expenses = Array.isArray(merged.expenses) ? merged.expenses : [];
  merged.categories = Array.isArray(merged.categories) && merged.categories.length
    ? merged.categories
    : base.categories;
  merged.weeklySubCategories = Array.isArray(merged.weeklySubCategories) && merged.weeklySubCategories.length
    ? Array.from(new Set(merged.weeklySubCategories.map((s) => String(s).trim()).filter(Boolean)))
    : [...WEEKLY_SUBCATEGORIES];
  merged.budgets = merged.budgets && typeof merged.budgets === "object" ? merged.budgets : base.budgets;
  merged.targetMonthlyBudgets = merged.targetMonthlyBudgets && typeof merged.targetMonthlyBudgets === "object"
    ? merged.targetMonthlyBudgets
    : {};
  merged.usedMonths = Array.isArray(merged.usedMonths) && merged.usedMonths.length
    ? merged.usedMonths
    : [currentMonthName];
  merged.notifications = { ...base.notifications, ...(merged.notifications || {}) };
  merged.account = {
    email: merged.account?.email || "",
    name: merged.account?.name || "",
    signedIn: Boolean(currentUser)
  };
  return merged;
}

function saveLocalState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {}
}

function clearLocalState() {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {}
}

function isBudgetInputFocused() {
  const active = document.activeElement;
  if (!active) return false;
  return active.id === "totalMonthlyBudgetInput" || active.classList?.contains("cat-budget-input");
}

function scheduleCloudSave() {
  saveLocalState();
  if (!currentUser) return;
  pendingBudgetWrite = true;
  clearTimeout(syncDebounceTimer);
  syncDebounceTimer = setTimeout(async () => {
    try {
      state.updatedAt = Date.now();
      const docRef = doc(db, "financesTrackerUsers", currentUser.uid);
      await setDoc(docRef, {
        account: {
          email: currentUser.email || state.account.email,
          name: state.account.name || ""
        },
        budgets: state.budgets,
        targetMonthlyBudgets: state.targetMonthlyBudgets || {},
        categories: state.categories,
        weeklySubCategories: state.weeklySubCategories,
        expenses: state.expenses,
        notifications: state.notifications,
        theme: state.theme,
        usedMonths: state.usedMonths,
        updatedAt: state.updatedAt
      }, { merge: true });
      setSyncIndicator(true, "Cloud Synced");
    } catch {
      setSyncIndicator(false, "Offline Cache");
    } finally {
      pendingBudgetWrite = false;
    }
  }, 450);
}

function setSyncIndicator(online, text) {
  const dot = document.getElementById("syncDot");
  const label = document.getElementById("syncStatusText");
  if (dot) dot.className = `w-2 h-2 rounded-full ${online ? "bg-emerald-400" : "bg-amber-400"}`;
  if (label) label.textContent = text;
}

function bindFirestoreListener() {
  if (unsubscribeSnapshot) {
    unsubscribeSnapshot();
    unsubscribeSnapshot = null;
  }
  if (!currentUser) return;

  const docRef = doc(db, "financesTrackerUsers", currentUser.uid);
  unsubscribeSnapshot = onSnapshot(docRef, (snap) => {
    profileLoaded = true;
    if (!snap.exists()) {
      setSyncIndicator(true, "Cloud Ready");
      renderAll();
      return;
    }
    const remote = snap.data();
    if (isBudgetInputFocused() || pendingBudgetWrite) return;
    const localUpdated = state.updatedAt || 0;
    const remoteUpdated = remote.updatedAt || 0;
    if (remoteUpdated >= localUpdated) {
      state = hydrateState({
        ...state,
        ...remote,
        selectedMonth: state.selectedMonth || currentMonthName,
        activeTab: state.activeTab || "home"
      });
      saveLocalState();
      renderAll();
      checkDailyReminder();
    }
    setSyncIndicator(true, "Cloud Synced");
  }, () => {
    profileLoaded = true;
    setSyncIndicator(false, "Local Only");
    renderAll();
  });
}

function formatPeso(value) {
  const num = Number(value) || 0;
  return "₱" + num.toLocaleString("en-PH", {
    minimumFractionDigits: num % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2
  });
}

function getMonthBudgets(month) {
  if (!state.budgets[month]) state.budgets[month] = {};
  state.categories.forEach((c) => {
    const val = Number(state.budgets[month][c.name]);
    state.budgets[month][c.name] = Number.isFinite(val) ? val : 0;
  });
  return state.budgets[month];
}

function getMonthExpenses(month) {
  return state.expenses.filter((e) => e.month === month);
}

function getCategorySpent(month, categoryName) {
  return getMonthExpenses(month)
    .filter((e) => e.category === categoryName)
    .reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
}

function computeRolloverEWallet() {
  const monthsToCheck = Array.from(new Set([...(state.usedMonths || []), state.selectedMonth]));
  const items = [];
  let total = 0;
  monthsToCheck.forEach((m) => {
    const bMap = getMonthBudgets(m);
    const budgetSum = Object.values(bMap).reduce((a, b) => a + (Number(b) || 0), 0);
    const spentSum = getMonthExpenses(m).reduce((a, e) => a + (Number(e.amount) || 0), 0);
    if (budgetSum > 0 || spentSum > 0) {
      const diff = budgetSum - spentSum;
      total += diff;
      items.push({ month: m, diff });
    }
  });
  return { total, items };
}

function updateLiveBudgetTotals() {
  const currentBudgets = getMonthBudgets(currentMonthName);
  const totalBudget = state.categories.reduce((sum, c) => sum + (Number(currentBudgets[c.name]) || 0), 0);
  const summaryEl = document.getElementById("budgetAllocatedSummary");
  if (summaryEl) summaryEl.textContent = formatPeso(totalBudget);

  const diffBadge = document.getElementById("budgetDiffBadge");
  if (diffBadge) {
    const targetBudget = Number(state.targetMonthlyBudgets?.[currentMonthName] ?? totalBudget) || 0;
    const diff = targetBudget - totalBudget;
    diffBadge.textContent = diff === 0
      ? "Balanced"
      : diff > 0
        ? `${formatPeso(diff)} unallocated`
        : `${formatPeso(Math.abs(diff))} over target`;
  }
}

function applyTheme(theme) {
  const isDark = theme === "dark";
  const bg = isDark ? "#14121d" : "#f6f4fc";
  document.documentElement.style.backgroundColor = bg;
  document.body.style.backgroundColor = bg;
  document.body.classList.toggle("theme-dark", isDark);
}

function renderAuthGate() {
  const loginScreen = document.getElementById("loginScreen");
  const nameScreen = document.getElementById("nameSetupScreen");
  const mainApp = document.getElementById("app");
  if (!loginScreen || !nameScreen || !mainApp) return false;

  if (!authReady) {
    loginScreen.classList.add("hidden");
    loginScreen.classList.remove("flex");
    nameScreen.classList.add("hidden");
    nameScreen.classList.remove("flex");
    mainApp.classList.add("hidden");
    mainApp.classList.remove("flex");
    return false;
  }

  if (!currentUser) {
    loginScreen.classList.remove("hidden");
    loginScreen.classList.add("flex");
    nameScreen.classList.add("hidden");
    nameScreen.classList.remove("flex");
    mainApp.classList.add("hidden");
    mainApp.classList.remove("flex");
    return false;
  }

  if (!profileLoaded && !state.account?.name) {
    loginScreen.classList.add("hidden");
    loginScreen.classList.remove("flex");
    nameScreen.classList.add("hidden");
    nameScreen.classList.remove("flex");
    mainApp.classList.add("hidden");
    mainApp.classList.remove("flex");
    return false;
  }

  if (!state.account?.name) {
    loginScreen.classList.add("hidden");
    loginScreen.classList.remove("flex");
    nameScreen.classList.remove("hidden");
    nameScreen.classList.add("flex");
    mainApp.classList.add("hidden");
    mainApp.classList.remove("flex");
    return false;
  }

  loginScreen.classList.add("hidden");
  loginScreen.classList.remove("flex");
  nameScreen.classList.add("hidden");
  nameScreen.classList.remove("flex");
  mainApp.classList.remove("hidden");
  mainApp.classList.add("flex");
  return true;
}

function renderAll() {
  applyTheme(state.theme);
  if (!renderAuthGate()) return;

  const themeBtn = document.getElementById("themeToggleBtn");
  if (themeBtn) themeBtn.textContent = state.theme === "dark" ? "Pastel Light" : "Dusk Dark";

  ["home", "charts", "budget", "account"].forEach((tab) => {
    const el = document.getElementById(`view-${tab}`);
    if (el) el.classList.toggle("hidden", state.activeTab !== tab);
  });
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.tab === state.activeTab);
  });

  const monthStrip = document.getElementById("monthSelectorStrip");
  if (monthStrip) {
    const showMonthStrip = state.activeTab === "home" || state.activeTab === "charts";
    monthStrip.classList.toggle("hidden", !showMonthStrip);
  }

  const monthSelect = document.getElementById("monthSelect");
  if (monthSelect && monthSelect.options.length !== MONTHS.length) {
    monthSelect.innerHTML = MONTHS.map((m) => `<option value="${m}">${m}</option>`).join("");
  }
  if (monthSelect) monthSelect.value = state.selectedMonth;

  const isCurrent = state.selectedMonth === currentMonthName;
  const pill = document.getElementById("monthModePill");
  if (pill) {
    pill.textContent = isCurrent ? "Current Month · Editable" : `${state.selectedMonth} · View Only`;
  }
  const overviewBadge = document.getElementById("overviewBadge");
  if (overviewBadge) overviewBadge.textContent = `${state.selectedMonth.toUpperCase()} OVERVIEW`;

  const monthBudgets = getMonthBudgets(state.selectedMonth);
  const allocatedBudget = state.categories.reduce((sum, c) => sum + (Number(monthBudgets[c.name]) || 0), 0);
  const targetBudget = Number(state.targetMonthlyBudgets?.[state.selectedMonth]);
  const monthlyBudget = targetBudget > 0 ? targetBudget : allocatedBudget;

  const totalSpent = getMonthExpenses(state.selectedMonth).reduce((sum, e) => sum + (Number(e.amount) || 0), 0);
  const remaining = monthlyBudget - totalSpent;
  const pct = monthlyBudget > 0 ? Math.round((totalSpent / monthlyBudget) * 100) : 0;

  document.getElementById("headerUtilizationBadge").textContent = `${pct}%`;
  document.getElementById("homeTotalSpent").textContent = formatPeso(totalSpent);
  document.getElementById("homeTotalBudget").textContent = formatPeso(monthlyBudget);
  const remEl = document.getElementById("homeRemaining");
  remEl.textContent = formatPeso(remaining);
  remEl.className = `text-[12px] sm:text-sm font-extrabold tracking-tight mt-1 whitespace-nowrap overflow-hidden text-ellipsis ${remaining < 0 ? "text-rose-600" : "text-[#176946]"}`;
  document.getElementById("monthlyCategoryTotalsPill").textContent = `${formatPeso(totalSpent)} / ${formatPeso(allocatedBudget)}`;

  renderHomeCategories(monthBudgets);
  renderLedger();
  renderCharts(monthBudgets, allocatedBudget, totalSpent);
  const currentBudgets = getMonthBudgets(currentMonthName);
  renderBudgetTab(currentBudgets);
  renderAccountTab();
}

function renderHomeCategories(monthBudgets) {
  const grid = document.getElementById("monthlyCategoriesGrid");
  grid.innerHTML = state.categories.map((cat) => {
    const budget = Number(monthBudgets[cat.name]) || 0;
    const spent = getCategorySpent(state.selectedMonth, cat.name);
    const ratio = budget > 0 ? Math.min(100, (spent / budget) * 100) : 0;
    const over = budget > 0 && spent > budget;
    return `
      <button type="button" data-open-cat="${cat.name}" class="text-left rounded-3xl p-3.5 border border-[var(--border-soft)] bg-[var(--card-bg)] shadow-sm hover:scale-[1.01] transition space-y-2.5">
        <div class="flex items-center justify-between">
          <span class="w-10 h-10 rounded-2xl flex items-center justify-center text-lg" style="background:${cat.bg}">${cat.icon || "✨"}</span>
          <span class="text-[11px] font-extrabold px-2 py-0.5 rounded-full ${over ? "bg-rose-100 text-rose-700" : "bg-[#efeaf9] text-[#5e4fa2]"}">${Math.round(ratio)}%</span>
        </div>
        <div>
          <div class="text-sm font-extrabold truncate">${cat.name}</div>
          <div class="text-xs text-[var(--text-muted)] font-semibold">${formatPeso(spent)} / ${formatPeso(budget)}</div>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${ratio}%; background:${over ? "#fb7185" : cat.color}"></div>
        </div>
      </button>
    `;
  }).join("");

  grid.querySelectorAll("[data-open-cat]").forEach((btn) => {
    btn.addEventListener("click", () => openExpenseModal(btn.dataset.openCat, null));
  });
}

function renderLedger() {
  const filterSelect = document.getElementById("ledgerFilterSelect");
  const currentFilter = filterSelect.value || "ALL";
  filterSelect.innerHTML = `<option value="ALL">All Categories</option>` +
    state.categories.map((c) => `<option value="${c.name}">${c.name}</option>`).join("");
  filterSelect.value = state.categories.some((c) => c.name === currentFilter) ? currentFilter : "ALL";

  const list = document.getElementById("expenseLedgerList");
  const rows = getMonthExpenses(state.selectedMonth)
    .filter((e) => filterSelect.value === "ALL" || e.category === filterSelect.value)
    .slice()
    .reverse();

  if (!rows.length) {
    list.innerHTML = `<div class="text-xs text-[var(--text-muted)] py-3 text-center">No expenses logged for ${state.selectedMonth} yet.</div>`;
    return;
  }

  list.innerHTML = rows.map((e) => `
    <div class="flex items-center justify-between gap-2 rounded-2xl px-3 py-2.5 bg-[var(--surface-soft)] border border-[var(--border-soft)]">
      <div class="min-w-0">
        <div class="text-xs font-extrabold truncate">${e.category}${e.subCategory ? ` · ${e.subCategory}` : ""}</div>
        <div class="text-[11px] text-[var(--text-muted)] truncate">${e.period || "Monthly Bill"}${e.note ? ` — ${e.note}` : ""}</div>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <span class="text-xs font-extrabold">${formatPeso(e.amount)}</span>
        <button type="button" data-del-id="${e.id}" class="text-xs text-rose-500 font-bold px-1.5">✕</button>
      </div>
    </div>
  `).join("");

  list.querySelectorAll("[data-del-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.expenses = state.expenses.filter((x) => x.id !== btn.dataset.delId);
      renderAll();
      scheduleCloudSave();
    });
  });
}

function buildPieSlicesSvg(segments, centerText, centerSubText) {
  const r = 68;
  const circ = 2 * Math.PI * r;
  let offset = 0;
  const circles = segments.map((seg) => {
    const len = Math.max(0, seg.fraction) * circ;
    const el = `<circle cx="100" cy="100" r="${r}" fill="none" stroke="${seg.color}" stroke-width="24" stroke-dasharray="${len} ${circ}" stroke-dashoffset="${-offset}" transform="rotate(-90 100 100)"/>`;
    offset += len;
    return el;
  }).join("");

  return circles +
    `<text x="100" y="98" text-anchor="middle" fill="currentColor" font-size="14" font-weight="800">${centerText}</text>` +
    `<text x="100" y="116" text-anchor="middle" fill="currentColor" opacity="0.7" font-size="10" font-weight="700">${centerSubText}</text>`;
}

function renderCharts(monthBudgets, allocatedBudget, totalSpent) {
  const { total, items } = computeRolloverEWallet();
  document.getElementById("ewalletTotalBadge").textContent = formatPeso(total);
  document.getElementById("ewalletBreakdownList").innerHTML = items.length
    ? items.map((it) => `
      <div class="flex items-center justify-between text-xs px-3 py-1.5 rounded-xl bg-[var(--surface-soft)]">
        <span class="font-bold">${it.month}</span>
        <span class="font-extrabold ${it.diff < 0 ? "text-rose-500" : "text-emerald-600"}">${it.diff >= 0 ? "+" : ""}${formatPeso(it.diff)}</span>
      </div>
    `).join("")
    : `<div class="text-xs text-[var(--text-muted)]">No rollover activity yet.</div>`;

  // Chart 1: Spending Distribution (100% = total spent)
  const svg = document.getElementById("donutChartSvg");
  const legend = document.getElementById("donutLegend");
  const entries = state.categories.map((c) => ({
    name: c.name,
    color: c.color,
    value: getCategorySpent(state.selectedMonth, c.name)
  })).filter((x) => x.value > 0);

  if (!totalSpent) {
    svg.innerHTML = `<circle cx="100" cy="100" r="68" fill="none" stroke="#e6dff5" stroke-width="24"/><text x="100" y="105" text-anchor="middle" fill="#6e6685" font-size="13" font-weight="700">No Spend</text>`;
    legend.innerHTML = "";
  } else {
    const segments = entries.map((e) => ({ ...e, fraction: e.value / totalSpent }));
    svg.innerHTML = buildPieSlicesSvg(segments, formatPeso(totalSpent), "SPENT");
    legend.innerHTML = entries.map((e) => `<span class="inline-flex items-center gap-1.5 font-bold"><i class="w-2.5 h-2.5 rounded-full inline-block" style="background:${e.color}"></i>${e.name}</span>`).join("");
  }

  // Chart 2: Budget Pie (100% = Total Monthly Budget target)
  const budgetPieSvg = document.getElementById("budgetPieChartSvg");
  const budgetPieLegend = document.getElementById("budgetPieLegend");
  const budgetPieSub = document.getElementById("budgetPieSubtitle");

  const targetBudget = Number(state.targetMonthlyBudgets?.[state.selectedMonth]);
  const monthlyBudget = targetBudget > 0 ? targetBudget : allocatedBudget;

  if (!monthlyBudget) {
    budgetPieSub.textContent = "Set budget";
    budgetPieSvg.innerHTML = `<circle cx="100" cy="100" r="68" fill="none" stroke="#e6dff5" stroke-width="24"/><text x="100" y="105" text-anchor="middle" fill="#6e6685" font-size="13" font-weight="700">No Budget</text>`;
    budgetPieLegend.innerHTML = "";
  } else {
    const usedPct = Math.round((totalSpent / monthlyBudget) * 100);
    budgetPieSub.textContent = `${usedPct}% of ${formatPeso(monthlyBudget)}`;

    const remainingBudget = Math.max(0, monthlyBudget - totalSpent);
    const overspent = Math.max(0, totalSpent - monthlyBudget);

    // Scale spent slices so spent + remaining equal exact 100% of monthlyBudget
    const scale = totalSpent > monthlyBudget && totalSpent > 0
      ? monthlyBudget / totalSpent
      : 1;

    const segments = entries.map((e) => ({
      name: e.name,
      color: e.color,
      value: e.value,
      fraction: (e.value * scale) / monthlyBudget
    }));

    if (remainingBudget > 0) {
      segments.push({
        name: "Remaining",
        color: "#b8ebd5",
        value: remainingBudget,
        fraction: remainingBudget / monthlyBudget
      });
    }

    const centerSub = overspent > 0 ? `OVER ${formatPeso(overspent)}` : "OF BUDGET";
    budgetPieSvg.innerHTML = buildPieSlicesSvg(segments, `${usedPct}%`, centerSub);
    budgetPieLegend.innerHTML =
      segments.map((s) =>
        `<span class="inline-flex items-center gap-1.5 font-bold"><i class="w-2.5 h-2.5 rounded-full inline-block" style="background:${s.color}"></i>${s.name} (${formatPeso(s.value)})</span>`
      ).join("") +
      (overspent > 0
        ? `<span class="inline-flex items-center gap-1.5 font-bold text-rose-500"><i class="w-2.5 h-2.5 rounded-full inline-block bg-rose-400"></i>Overspent (${formatPeso(overspent)})</span>`
        : "");
  }

  document.getElementById("utilizationBarsList").innerHTML = state.categories.map((c) => {
    const b = Number(monthBudgets[c.name]) || 0;
    const s = getCategorySpent(state.selectedMonth, c.name);
    const pct = b > 0 ? Math.min(100, (s / b) * 100) : 0;
    const over = b > 0 && s > b;
    return `
      <div class="space-y-1">
        <div class="flex justify-between text-xs font-bold">
          <span>${c.name}</span>
          <span class="${over ? "text-rose-500" : "text-[var(--text-muted)]"}">${formatPeso(s)} / ${formatPeso(b)}</span>
        </div>
        <div class="progress-track">
          <div class="progress-fill" style="width:${pct}%; background:${over ? "#fb7185" : c.color}"></div>
        </div>
      </div>
    `;
  }).join("");
}

function renderBudgetTab(currentBudgets) {
  document.getElementById("budgetMonthLabel").textContent = currentMonthName;

  const totalInput = document.getElementById("totalMonthlyBudgetInput");
  if (document.activeElement !== totalInput) {
    const totalBudget = state.categories.reduce((sum, c) => sum + (Number(currentBudgets[c.name]) || 0), 0);
    const targetVal = state.targetMonthlyBudgets?.[currentMonthName] ?? totalBudget;
    totalInput.value = targetVal ? String(targetVal) : "";
  }

  updateLiveBudgetTotals();

  const container = document.getElementById("budgetCategoryInputs");
  const existingInputs = container.querySelectorAll(".cat-budget-input");
  const needsRebuild = existingInputs.length !== state.categories.length;

  if (needsRebuild) {
    container.innerHTML = state.categories.map((cat) => `
      <div class="flex items-center justify-between gap-3 rounded-2xl px-3 py-2 border border-[var(--border-soft)] bg-[var(--surface-soft)]">
        <div class="flex items-center gap-2 min-w-0">
          <span class="text-base">${cat.icon || "✨"}</span>
          <span class="text-xs font-extrabold truncate">${cat.name}</span>
        </div>
        <input
          type="number"
          inputmode="decimal"
          min="0"
          step="any"
          data-cat-budget="${cat.name}"
          value="${Number(currentBudgets[cat.name]) || 0}"
          class="cat-budget-input w-28 rounded-xl px-2.5 py-1.5 text-right text-sm font-bold border border-[var(--border-soft)] bg-[var(--card-bg)] text-[var(--text-main)]"
        />
      </div>
    `).join("");

    container.querySelectorAll(".cat-budget-input").forEach((inp) => {
      inp.addEventListener("input", () => {
        const catName = inp.dataset.catBudget;
        const val = Math.max(0, Number(inp.value) || 0);
        getMonthBudgets(currentMonthName)[catName] = val;
        updateLiveBudgetTotals();
        scheduleCloudSave();
      });
    });
  } else {
    container.querySelectorAll(".cat-budget-input").forEach((inp) => {
      if (document.activeElement !== inp) {
        inp.value = String(Number(currentBudgets[inp.dataset.catBudget]) || 0);
      }
    });
  }

  const defaults = new Set(DEFAULT_CATEGORIES.map((d) => d.name));
  const customChips = document.getElementById("customCategoryChips");
  customChips.innerHTML = state.categories
    .filter((c) => !defaults.has(c.name))
    .map((c) => `
      <span class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-[#efeaf9] text-[#5e4fa2]">
        ${c.name}
        <button type="button" data-remove-cat="${c.name}" class="font-extrabold">✕</button>
      </span>
    `).join("");

  customChips.querySelectorAll("[data-remove-cat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const name = btn.dataset.removeCat;
      state.categories = state.categories.filter((c) => c.name !== name);
      renderAll();
      scheduleCloudSave();
    });
  });
}

function renderAccountTab() {
  const displayName = state.account?.name || "User";
  const email = currentUser?.email || state.account?.email || "";
  document.getElementById("profileDisplayName").textContent = displayName;
  document.getElementById("profileEmail").textContent = email;
  document.getElementById("profileAvatar").textContent = displayName.charAt(0).toUpperCase() || "U";
  document.getElementById("reminderEnabledToggle").checked = Boolean(state.notifications?.enabled);
  document.getElementById("reminderTimeInput").value = state.notifications?.time || "20:00";
}

function populateWeeklySubCategorySelect(selectedValue) {
  const select = document.getElementById("expenseSubCategorySelect");
  if (!select) return;
  const subs = state.weeklySubCategories?.length ? state.weeklySubCategories : WEEKLY_SUBCATEGORIES;
  select.innerHTML = subs.map((sub) => `<option value="${sub}">${sub}</option>`).join("");
  if (selectedValue && subs.includes(selectedValue)) {
    select.value = selectedValue;
  } else {
    select.value = subs[0] || "";
  }
}

function openExpenseModal(category, subCategory) {
  modalTarget = { category, subCategory };
  document.getElementById("modalCategorySubtitle").textContent = category;
  document.getElementById("modalTitle").textContent = `Log ${category}`;
  document.getElementById("expenseAmountInput").value = "";
  document.getElementById("expenseNoteInput").value = "";

  const weeklyBox = document.getElementById("weeklySubCategoryBox");
  const isWeekly = category === "Weekly";
  weeklyBox.classList.toggle("hidden", !isWeekly);
  if (isWeekly) {
    document.getElementById("newWeeklySubCategoryInput").value = "";
    populateWeeklySubCategorySelect(subCategory);
  }

  const modal = document.getElementById("expenseModal");
  modal.classList.remove("hidden");
  modal.classList.add("flex");
}

function closeExpenseModal() {
  const modal = document.getElementById("expenseModal");
  modal.classList.add("hidden");
  modal.classList.remove("flex");
}

function formatAuthError(code) {
  switch (code) {
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/weak-password":
      return "Password must be at least 6 characters.";
    case "auth/wrong-password":
    case "auth/invalid-credential":
      return "Incorrect email or password.";
    case "auth/too-many-requests":
      return "Too many attempts. Please wait a moment and try again.";
    default:
      return "Could not sign in. Please check your connection and try again.";
  }
}

function setLoginStatus(message, tone = "muted") {
  const statusEl = document.getElementById("loginStatus");
  if (!statusEl) return;

  if (!message) {
    statusEl.textContent = "";
    statusEl.removeAttribute("data-tone");
    statusEl.classList.add("hidden");
    return;
  }

  statusEl.textContent = message;
  statusEl.dataset.tone = tone;
  statusEl.classList.remove("hidden");
  statusEl.style.color =
    tone === "success"
      ? "#1f7a53"
      : tone === "error"
        ? "#e11d48"
        : "var(--text-muted)";
}

async function handleForgotPassword() {
  const emailInput = document.getElementById("loginEmailInput");
  const errorEl = document.getElementById("loginErrorMsg");
  const btn = document.getElementById("forgotPasswordBtn");
  const email = (emailInput?.value || "").trim();

  if (errorEl) {
    errorEl.textContent = "";
    errorEl.classList.add("hidden");
  }

  if (!email || !email.includes("@")) {
    setLoginStatus("Enter your Gmail address first to reset your password.", "error");
    emailInput?.focus();
    return;
  }

  try {
    if (btn) btn.disabled = true;
    setLoginStatus("Sending password reset link...", "muted");
    await sendPasswordResetEmail(auth, email);
    setLoginStatus(`Reset link sent to ${email}. Check your inbox or Spam folder.`, "success");
  } catch (err) {
    const messages = {
      "auth/invalid-email": "That Gmail address doesn't look valid.",
      "auth/user-not-found": "No account found with that email.",
      "auth/too-many-requests": "Too many attempts. Wait a bit and try again."
    };
    setLoginStatus(messages[err?.code] || formatAuthError(err?.code), "error");
  } finally {
    if (btn) btn.disabled = false;
  }
}

function wireEvents() {
  // Sign In (auto-creates account if first-time email)
  document.getElementById("loginSubmitBtn").addEventListener("click", async () => {
    const email = document.getElementById("loginEmailInput").value.trim();
    const password = document.getElementById("loginPasswordInput").value;
    const err = document.getElementById("loginErrorMsg");
    const btn = document.getElementById("loginSubmitBtn");

    setLoginStatus("");

    if (!email || !email.includes("@")) {
      err.textContent = "Please enter a valid Gmail address.";
      err.classList.remove("hidden");
      return;
    }
    if (!password || password.length < 6) {
      err.textContent = "Please enter a password (at least 6 characters).";
      err.classList.remove("hidden");
      return;
    }

    err.classList.add("hidden");
    btn.disabled = true;

    try {
      await signInWithEmailAndPassword(auth, email, password);
    } catch (signInErr) {
      if (signInErr.code === "auth/user-not-found" || signInErr.code === "auth/invalid-credential") {
        try {
          await createUserWithEmailAndPassword(auth, email, password);
        } catch (createErr) {
          err.textContent = createErr.code === "auth/email-already-in-use"
            ? "Incorrect password for this account."
            : formatAuthError(createErr.code);
          err.classList.remove("hidden");
        }
      } else {
        err.textContent = formatAuthError(signInErr.code);
        err.classList.remove("hidden");
      }
    } finally {
      btn.disabled = false;
    }
  });

  document.getElementById("forgotPasswordBtn")?.addEventListener("click", handleForgotPassword);
  document.getElementById("loginEmailInput")?.addEventListener("input", () => setLoginStatus(""));

  // Name Setup
  document.getElementById("saveDisplayNameBtn").addEventListener("click", () => {
    const name = document.getElementById("setupDisplayNameInput").value.trim();
    const err = document.getElementById("nameErrorMsg");
    if (!name) {
      err.textContent = "Please enter the name you'd like to be called.";
      err.classList.remove("hidden");
      return;
    }
    err.classList.add("hidden");
    state.account.name = name;
    state.activeTab = "home";
    scheduleCloudSave();
    renderAll();
  });

  // Bottom Navigation
  document.querySelectorAll(".nav-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.activeTab = btn.dataset.tab;
      renderAll();
      saveLocalState();
    });
  });

  document.getElementById("goToBudgetBtn").addEventListener("click", () => {
    state.activeTab = "budget";
    renderAll();
  });

  document.getElementById("monthSelect").addEventListener("change", (e) => {
    state.selectedMonth = e.target.value;
    if (!state.usedMonths.includes(state.selectedMonth)) state.usedMonths.push(state.selectedMonth);
    renderAll();
    scheduleCloudSave();
  });

  document.getElementById("ledgerFilterSelect").addEventListener("change", () => renderLedger());

  // Budget tab always updates currentMonthName (with live totals, keeping keyboard open)
  document.getElementById("totalMonthlyBudgetInput").addEventListener("input", (e) => {
    const val = Math.max(0, Number(e.target.value) || 0);
    state.targetMonthlyBudgets = state.targetMonthlyBudgets || {};
    state.targetMonthlyBudgets[currentMonthName] = val;
    updateLiveBudgetTotals();
    scheduleCloudSave();
  });

  document.getElementById("addCategoryBtn").addEventListener("click", () => {
    const inp = document.getElementById("newCategoryNameInput");
    const name = inp.value.trim();
    if (!name) return;
    if (!state.categories.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
      const swatch = PASTEL_SWATCHES[state.categories.length % PASTEL_SWATCHES.length];
      state.categories.push({ name, color: swatch.color, bg: swatch.bg, icon: "🏷️" });
      getMonthBudgets(currentMonthName)[name] = 0;
    }
    inp.value = "";
    renderAll();
    scheduleCloudSave();
  });

  // Add custom Weekly sub-category inside Expense Modal
  document.getElementById("addWeeklySubCategoryBtn").addEventListener("click", () => {
    const inp = document.getElementById("newWeeklySubCategoryInput");
    const name = inp.value.trim();
    if (!name) return;
    const exists = state.weeklySubCategories.some((s) => s.toLowerCase() === name.toLowerCase());
    if (!exists) {
      state.weeklySubCategories.push(name);
      scheduleCloudSave();
    }
    populateWeeklySubCategorySelect(name);
    inp.value = "";
  });

  document.getElementById("themeToggleBtn").addEventListener("click", () => {
    state.theme = state.theme === "dark" ? "light" : "dark";
    applyTheme(state.theme);
    renderAll();
    scheduleCloudSave();
  });

  document.getElementById("reminderEnabledToggle").addEventListener("change", async (e) => {
    const wantsEnabled = e.target.checked;
    if (wantsEnabled) {
      const granted = await requestReminderPermission();
      if (!granted) {
        e.target.checked = false;
        alert("Please allow notifications in your browser/device settings to enable Daily Reminders.");
        return;
      }
      localStorage.removeItem("finances_tracker_last_reminder_date");
    }
    state.notifications = { ...(state.notifications || {}), enabled: wantsEnabled };
    scheduleCloudSave();
    if (wantsEnabled) startReminderScheduler();
  });

  document.getElementById("reminderTimeInput").addEventListener("change", (e) => {
    state.notifications = { ...(state.notifications || {}), time: e.target.value };
    localStorage.removeItem("finances_tracker_last_reminder_date");
    scheduleCloudSave();
    startReminderScheduler();
  });

  document.getElementById("toggleHelpBtn").addEventListener("click", () => {
    const content = document.getElementById("helpContent");
    const chevron = document.getElementById("helpChevron");
    const hidden = content.classList.toggle("hidden");
    chevron.textContent = hidden ? "Show" : "Hide";
  });

  // Log Out button (clears local cache safely; cloud data stays in Firestore)
  document.getElementById("accountLogoutBtn").addEventListener("click", async () => {
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
    clearTimeout(syncDebounceTimer);
    pendingBudgetWrite = false;
    profileLoaded = false;
    await signOut(auth);
    clearLocalState();
    state = defaultState();
    document.getElementById("loginEmailInput").value = "";
    document.getElementById("loginPasswordInput").value = "";
    document.getElementById("setupDisplayNameInput").value = "";
    setLoginStatus("");
    renderAll();
  });

  document.getElementById("closeModalBtn").addEventListener("click", closeExpenseModal);
  document.querySelectorAll(".preset-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const amtInput = document.getElementById("expenseAmountInput");
      amtInput.value = String((Number(amtInput.value) || 0) + Number(btn.dataset.preset));
    });
  });

  document.getElementById("saveExpenseBtn").addEventListener("click", () => {
    const amount = Number(document.getElementById("expenseAmountInput").value);
    if (!amount || amount <= 0) return;
    const period = document.getElementById("expensePeriodSelect").value;
    const note = document.getElementById("expenseNoteInput").value.trim();
    const subCategory = modalTarget.category === "Weekly"
      ? (document.getElementById("expenseSubCategorySelect")?.value || modalTarget.subCategory || null)
      : null;

    state.expenses.push({
      id: "exp_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6),
      month: state.selectedMonth,
      category: modalTarget.category,
      subCategory,
      amount,
      period,
      note,
      createdAt: Date.now()
    });
    if (!state.usedMonths.includes(state.selectedMonth)) state.usedMonths.push(state.selectedMonth);
    closeExpenseModal();
    renderAll();
    scheduleCloudSave();
  });
}

// Listen for Firebase Auth state changes
onAuthStateChanged(auth, (user) => {
  authReady = true;
  currentUser = user;
  if (user) {
    state.account = {
      ...state.account,
      email: user.email || state.account.email,
      signedIn: true
    };
    bindFirestoreListener();
  } else {
    if (unsubscribeSnapshot) {
      unsubscribeSnapshot();
      unsubscribeSnapshot = null;
    }
    clearTimeout(syncDebounceTimer);
    pendingBudgetWrite = false;
    profileLoaded = false;
    state = defaultState();
    clearLocalState();
  }
  renderAll();
});

function canUseNotifications() {
  return typeof window !== "undefined" && "Notification" in window;
}

async function requestReminderPermission() {
  if (!canUseNotifications()) return false;
  if (Notification.permission === "granted") return true;
  if (Notification.permission === "denied") return false;
  const result = await Notification.requestPermission();
  return result === "granted";
}

function getTodayDateKey() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

async function showDailyReminderNotification() {
  const title = "Finances Tracker Reminder";
  const body = `Don't forget to log your ${state.selectedMonth} expenses today.`;
  const options = { body, tag: "daily-expense-reminder" };

  try {
    if (navigator.serviceWorker?.controller) {
      const reg = await navigator.serviceWorker.ready;
      await reg.showNotification(title, options);
      return;
    }
  } catch (err) {
    console.warn("SW notification failed, falling back:", err);
  }

  if (canUseNotifications() && Notification.permission === "granted") {
    new Notification(title, options);
  }
}

function checkDailyReminder() {
  if (!state.notifications?.enabled) return;
  if (!canUseNotifications() || Notification.permission !== "granted") return;

  const targetTime = state.notifications.time || "20:00";
  const now = new Date();
  const currentHHMM = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const todayKey = getTodayDateKey();
  const lastSentKey = localStorage.getItem("finances_tracker_last_reminder_date");

  if (currentHHMM === targetTime && lastSentKey !== todayKey) {
    localStorage.setItem("finances_tracker_last_reminder_date", todayKey);
    showDailyReminderNotification();
  }
}

function startReminderScheduler() {
  if (reminderIntervalId) clearInterval(reminderIntervalId);
  checkDailyReminder();
  reminderIntervalId = setInterval(checkDailyReminder, 30000);
}

wireEvents();
startReminderScheduler();
