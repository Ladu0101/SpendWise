import {
  ArcElement,
  BarController,
  BarElement,
  CategoryScale,
  Chart,
  DoughnutController,
  Filler,
  Legend,
  LineController,
  LineElement,
  LinearScale,
  PointElement,
  Tooltip,
} from "chart.js";
import {
  EXPENSE_CATEGORIES,
  INCOME_CATEGORIES,
  LOCAL_STORAGE_KEY,
  PAYMENT_METHODS,
  createDemoData,
  formatKES,
  getBudgetProgress,
  getMonthKey,
  getPercentChange,
  getTotals,
  monthKeyOffset,
  normalizeFinanceData,
  toDateInputValue,
} from "./finance.mjs";
import {
  hasSupabaseConfig,
  hasPartialSupabaseConfig,
  loadRemoteFinanceData,
  saveRemoteFinanceData,
  supabase,
} from "./backend.mjs";

Chart.register(ArcElement, BarController, BarElement, CategoryScale, DoughnutController, Filler, Legend, LineController, LineElement, LinearScale, PointElement, Tooltip);
Chart.defaults.color = "#778598";
Chart.defaults.font.family = '"Segoe UI", system-ui, sans-serif';

const CATEGORY_ICONS = {
  Food: "⌂", Transport: "↗", Bills: "▤", Education: "▱", Health: "✚",
  "Airtime & Data": "⌁", Shopping: "◈", Entertainment: "♪",
  Salary: "↙", Freelance: "✳", Business: "▦", Gifts: "◇", Other: "·",
};
const CATEGORY_COLORS = ["#4678d1", "#16a36a", "#f0a144", "#8d68cf", "#e65a68", "#4cacc0", "#ce7f49", "#687991", "#b687b4"];
const VIEW_TITLES = {
  dashboard: "Welcome back!", transactions: "My Transactions", income: "Income",
  expenses: "Expenses", budgets: "Budgets", goals: "Savings Goals",
  reports: "Reports & Analytics", insights: "Financial Insights", settings: "Settings",
};
const EMPTY_STATE = { transactions: [], budgets: [], goals: [], settings: { currency: "KES", language: "en" } };
const byId = (id) => document.getElementById(id);
let state = normalizeFinanceData(EMPTY_STATE);
let currentUser = null;
let currentView = "dashboard";
let authMode = "signin";
let activeCharts = {};
let toastTimeout;
let lastKnownDate = "";
let transactionDateEdited = false;
let budgetMonthEdited = false;
let saveQueue = Promise.resolve();

function escapeHTML(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[character]);
}

function showToast(message, isError = false) {
  const toast = byId("toast");
  toast.textContent = message;
  toast.classList.toggle("is-error", isError);
  toast.hidden = false;
  window.clearTimeout(toastTimeout);
  toastTimeout = window.setTimeout(() => { toast.hidden = true; }, 3600);
}

function showStorageWarning(message) {
  const warning = byId("storage-warning");
  warning.textContent = message;
  warning.hidden = false;
}

function setSyncStatus(message, isError = false) {
  const status = byId("sync-status");
  status.textContent = message;
  status.classList.toggle("is-error", isError);
}

function setConnectionBanner(message) {
  const banner = byId("connection-banner");
  banner.textContent = message;
  banner.hidden = !message;
}

function cacheKey(userId = currentUser?.id) {
  return userId ? `${LOCAL_STORAGE_KEY}:${userId}` : LOCAL_STORAGE_KEY;
}

function readLocalCache(userId) {
  try {
    const stored = localStorage.getItem(cacheKey(userId));
    if (!stored) return null;
    const parsed = JSON.parse(stored);
    if (parsed && parsed.data) return { data: normalizeFinanceData(parsed.data), updatedAt: parsed.updatedAt ?? "" };
    return { data: normalizeFinanceData(parsed), updatedAt: "" };
  } catch (error) {
    showStorageWarning(`Saved data could not be read from this device: ${error.message}`);
    return null;
  }
}

function writeLocalCache(data, updatedAt, userId) {
  try {
    localStorage.setItem(cacheKey(userId), JSON.stringify({ data, updatedAt }));
    return true;
  } catch (error) {
    showStorageWarning(`Your data could not be saved in this browser: ${error.message}`);
    showToast("Browser storage is unavailable. Changes may not survive a refresh.", true);
    return false;
  }
}

function emptyData() {
  return normalizeFinanceData(EMPTY_STATE);
}

function displayAuthError(message) {
  byId("auth-error").textContent = message;
  byId("auth-error").hidden = false;
  byId("auth-success").hidden = true;
}

function displayAuthSuccess(message) {
  byId("auth-success").textContent = message;
  byId("auth-success").hidden = false;
  byId("auth-error").hidden = true;
}

function setAuthMode(mode) {
  authMode = mode;
  const signup = mode === "signup";
  byId("auth-title").textContent = signup ? "Create your account" : "Welcome back!";
  byId("auth-description").textContent = signup
    ? "Create a secure account to keep your finances in sync."
    : "Sign in to securely access your personal dashboard.";
  byId("auth-submit").textContent = signup ? "Create account" : "Sign in securely";
  byId("auth-password").autocomplete = signup ? "new-password" : "current-password";
  byId("auth-switch-label").textContent = signup ? "Already have an account?" : "New to SpendWise?";
  byId("auth-switch").textContent = signup ? "Sign in" : "Create an account";
  byId("auth-error").hidden = true;
  byId("auth-success").hidden = true;
}

function updateProfile(user) {
  const email = user?.email || "Demo account";
  const name = user?.user_metadata?.full_name || user?.email?.split("@")[0] || "Demo User";
  byId("profile-initial").textContent = name.slice(0, 1).toUpperCase();
  byId("top-profile-initial").textContent = name.slice(0, 1).toUpperCase();
  byId("profile-name").textContent = name;
  byId("profile-email").textContent = email;
  byId("settings-email").textContent = user?.email || "Demo mode — no account connected";
  byId("settings-account-description").textContent = user ? "Signed in with secure Supabase authentication." : "Sample workspace. Connect Supabase to enable secure accounts.";
  byId("settings-data-description").textContent = user
    ? "Your data is protected by account-level row security and cached on this device."
    : "Demo data is saved in this browser only. It is not uploaded or shared.";
  byId("privacy-copy").textContent = user
    ? "Only your signed-in account can access your finance data."
    : "Demo data stays in this browser until Supabase is configured.";
  byId("transaction-storage-note").textContent = user
    ? "Saved to your secure account and cached on this device."
    : "Demo data is saved in this browser only.";
  byId("logout-button").title = user ? "Sign out" : "Demo mode";
  byId("logout-button").setAttribute("aria-label", user ? "Sign out" : "Demo mode");
}

function showApp() {
  byId("auth-view").hidden = true;
  byId("auth-loading").hidden = true;
  byId("app-shell").hidden = false;
  updateProfile(currentUser);
}

function showLogin() {
  byId("app-shell").hidden = true;
  byId("auth-loading").hidden = true;
  byId("auth-view").hidden = false;
  setAuthMode("signin");
}

function dateLabel(date) {
  return date.toLocaleDateString("en", { weekday: "long", month: "long", day: "numeric" }).toUpperCase();
}

function refreshCurrentDate() {
  const now = new Date();
  const today = toDateInputValue(now);
  byId("today-label").textContent = dateLabel(now);
  if (today === lastKnownDate) return;
  lastKnownDate = today;
  if (byId("transaction-dialog").open && !transactionDateEdited && !byId("transaction-id").value) {
    byId("transaction-date").value = today;
  }
  if (!budgetMonthEdited) byId("budget-month").value = getMonthKey(now);
  renderAll();
}

function scheduleDateRefresh() {
  const now = new Date();
  const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  window.setTimeout(() => {
    refreshCurrentDate();
    scheduleDateRefresh();
  }, nextMidnight.getTime() - now.getTime() + 100);
}

function loadDemoWorkspace() {
  const cached = readLocalCache(null);
  if (cached) return cached.data;
  const older = localStorage.getItem("spendwise:data:v1");
  if (older) {
    try {
      const migrated = normalizeFinanceData(JSON.parse(older));
      writeLocalCache(migrated, new Date().toISOString(), null);
      return migrated;
    } catch (error) {
      showStorageWarning(`Older saved transactions could not be migrated: ${error.message}`);
    }
  }
  const demo = createDemoData();
  writeLocalCache(demo, new Date().toISOString(), null);
  return demo;
}

async function loadAccountWorkspace(user) {
  const local = readLocalCache(user.id);
  try {
    const remote = await loadRemoteFinanceData(user.id);
    const remoteData = remote?.data ? normalizeFinanceData(remote.data) : null;
    const localIsNewer = local?.updatedAt && (!remote?.updatedAt || local.updatedAt > remote.updatedAt);
    state = localIsNewer ? local.data : remoteData ?? local?.data ?? emptyData();
    const timestamp = localIsNewer ? local.updatedAt : remote?.updatedAt ?? new Date().toISOString();
    writeLocalCache(state, timestamp, user.id);
    setConnectionBanner("");
    setSyncStatus(localIsNewer ? "Syncing saved changes…" : "Securely synced");
    showApp();
    renderAll();
    if (localIsNewer) await persistToRemote(state, timestamp, user.id);
  } catch (error) {
    state = local?.data ?? emptyData();
    showApp();
    renderAll();
    setConnectionBanner(`Cloud data could not be loaded: ${error.message}. Your local copy is available; check the Supabase setup before continuing.`);
    setSyncStatus("Cloud connection needs attention", true);
  }
}

async function persistToRemote(data, updatedAt, userId) {
  const operation = saveQueue.catch(() => {}).then(() => saveRemoteFinanceData(userId, data, updatedAt));
  saveQueue = operation;
  try {
    await operation;
    if (currentUser?.id === userId) {
      setSyncStatus(`Securely synced · ${new Date().toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`);
      setConnectionBanner("");
    }
  } catch (error) {
    if (currentUser?.id === userId) {
      setSyncStatus("Saved on this device · cloud sync pending", true);
      setConnectionBanner(`Cloud sync failed: ${error.message}. Your latest changes are still cached on this device.`);
    }
  }
}

async function persistFinanceData(nextData) {
  const normalized = normalizeFinanceData(nextData);
  const updatedAt = new Date().toISOString();
  if (!writeLocalCache(normalized, updatedAt, currentUser?.id)) return false;
  state = normalized;
  renderAll();
  if (currentUser && supabase) await persistToRemote(normalized, updatedAt, currentUser.id);
  return true;
}

async function applySession(session) {
  const user = session?.user ?? null;
  if (!user) {
    currentUser = null;
    showLogin();
    return;
  }
  currentUser = user;
  byId("auth-view").hidden = true;
  byId("app-shell").hidden = true;
  byId("auth-loading").hidden = false;
  updateProfile(user);
  await loadAccountWorkspace(user);
}

async function initializeAuth() {
  byId("auth-loading").hidden = false;
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error) throw error;
    await applySession(data.session);
    supabase.auth.onAuthStateChange((_event, session) => {
      window.setTimeout(() => {
        applySession(session).catch((error) => displayAuthError(`Could not load your account: ${error.message}`));
      }, 0);
    });
  } catch (error) {
    showLogin();
    displayAuthError(`Secure sign-in could not be initialized: ${error.message}`);
  }
}

function selectedPeriodTransactions(period) {
  const current = new Date();
  if (period === "all") return state.transactions;
  if (period === "lastMonth") {
    const key = monthKeyOffset(current, -1);
    return state.transactions.filter((transaction) => transaction.date.slice(0, 7) === key);
  }
  if (period === "6months") {
    const firstMonth = monthKeyOffset(current, -5);
    const lastMonth = getMonthKey(current);
    return state.transactions.filter((transaction) => transaction.date.slice(0, 7) >= firstMonth && transaction.date.slice(0, 7) <= lastMonth);
  }
  const month = getMonthKey(current);
  return state.transactions.filter((transaction) => transaction.date.slice(0, 7) === month);
}

function transactionsForMonth(month) {
  return state.transactions.filter((transaction) => transaction.date.slice(0, 7) === month);
}

function budgetsForMonth(month) {
  return state.budgets.filter((budget) => budget.month === month);
}

function expensesByCategory(transactions) {
  return transactions.filter((transaction) => transaction.type === "expense").reduce((categories, transaction) => {
    categories[transaction.category] = (categories[transaction.category] || 0) + transaction.amount;
    return categories;
  }, {});
}

function monthlyTotals(month) {
  return getTotals(transactionsForMonth(month));
}

function monthlyExpenses(month) {
  return monthlyTotals(month).expenses;
}

function monthlySavingsContributions(month) {
  return state.goals.reduce((sum, goal) => sum + (goal.contributions || [])
    .filter((contribution) => contribution.date?.slice(0, 7) === month)
    .reduce((goalSum, contribution) => goalSum + contribution.amount, 0), 0);
}

function changeMarkup(current, previous, metric = "positive") {
  const change = getPercentChange(current, previous);
  if (change === null) return `<span class="summary-change is-neutral">• New this month</span>`;
  const favorable = metric === "expense" ? change <= 0 : change >= 0;
  const className = change === 0 ? "is-neutral" : favorable ? "" : "is-down";
  const arrow = change > 0 ? "↑" : change < 0 ? "↓" : "→";
  return `<span class="summary-change ${className}">${arrow} ${Math.abs(change).toFixed(0)}% <span class="summary-foot">vs last month</span></span>`;
}

function renderDashboard() {
  const now = new Date();
  const month = getMonthKey(now);
  const previousMonth = monthKeyOffset(now, -1);
  const currentStats = monthlyTotals(month);
  const previousStats = monthlyTotals(previousMonth);
  const visibleTransactions = selectedPeriodTransactions(byId("dashboard-period").value);
  const visibleStats = getTotals(visibleTransactions);
  const saved = state.goals.reduce((sum, goal) => sum + goal.currentAmount, 0);
  const previousSaved = Math.max(0, saved - monthlySavingsContributions(month));
  byId("dashboard-month-label").textContent = now.toLocaleDateString("en", { month: "long", year: "numeric" });
  byId("kpi-balance").textContent = formatKES(visibleStats.income - visibleStats.expenses);
  byId("kpi-income").textContent = formatKES(visibleStats.income);
  byId("kpi-expenses").textContent = formatKES(visibleStats.expenses);
  byId("kpi-savings").textContent = formatKES(saved);
  byId("kpi-balance-change").innerHTML = changeMarkup(currentStats.income - currentStats.expenses, previousStats.income - previousStats.expenses);
  byId("kpi-income-change").innerHTML = changeMarkup(currentStats.income, previousStats.income);
  byId("kpi-expenses-change").innerHTML = changeMarkup(currentStats.expenses, previousStats.expenses, "expense");
  byId("kpi-savings-change").innerHTML = changeMarkup(saved, previousSaved);
  const recentMonths = sixMonthSeries(-5, 6);
  renderCashflowChart("cashflow-chart", recentMonths);
  renderSpendingTrendChart("spending-trend-chart", recentMonths);
  renderCategoryChart(visibleTransactions);
  renderBudgetOverview();
  renderGoalsPreview();
  renderRecentTransactions();
  renderInsightPreview();
}

function sixMonthSeries(offset = -5, count = 6) {
  const now = new Date();
  return Array.from({ length: count }, (_value, index) => {
    const key = monthKeyOffset(now, offset + index);
    const label = new Date(`${key}-01T00:00:00`).toLocaleDateString("en", { month: "short" });
    const totals = monthlyTotals(key);
    return { key, label, ...totals };
  });
}

function drawChart(id, config) {
  if (!byId(id)) return;
  if (activeCharts[id]) activeCharts[id].destroy();
  activeCharts[id] = new Chart(byId(id), config);
}

function commonAxisOptions() {
  return {
    responsive: true,
    maintainAspectRatio: false,
    interaction: { intersect: false, mode: "index" },
    plugins: {
      legend: { display: true, position: "top", align: "end", labels: { boxWidth: 7, boxHeight: 7, usePointStyle: true, pointStyle: "circle", padding: 14, font: { size: 9 } } },
      tooltip: { backgroundColor: "#142238", padding: 9, titleFont: { size: 10 }, bodyFont: { size: 9 }, displayColors: true },
    },
    scales: {
      x: { grid: { display: false }, border: { display: false }, ticks: { font: { size: 8 }, maxRotation: 0 } },
      y: { beginAtZero: true, border: { display: false }, grid: { color: "#edf1f5" }, ticks: { font: { size: 8 }, callback: (value) => `${Math.round(Number(value) / 1000)}k` } },
    },
  };
}

function renderCashflowChart(canvasId, series) {
  drawChart(canvasId, {
    type: "line",
    data: {
      labels: series.map((item) => item.label),
      datasets: [
        { label: "Income", data: series.map((item) => item.income), borderColor: "#17a66b", backgroundColor: "#17a66b18", pointBackgroundColor: "#17a66b", pointRadius: 2.5, pointHoverRadius: 4, borderWidth: 2, tension: .35, fill: true },
        { label: "Expenses", data: series.map((item) => item.expenses), borderColor: "#4776d0", backgroundColor: "#4776d008", pointBackgroundColor: "#4776d0", pointRadius: 2.5, pointHoverRadius: 4, borderWidth: 2, tension: .35, fill: false },
      ],
    },
    options: { ...commonAxisOptions(), scales: { ...commonAxisOptions().scales, y: { ...commonAxisOptions().scales.y, suggestedMax: 80000 } } },
  });
}

function renderSpendingTrendChart(canvasId, series) {
  drawChart(canvasId, {
    type: "bar",
    data: {
      labels: series.map((item) => item.label),
      datasets: [{ label: "Expenses", data: series.map((item) => item.expenses), backgroundColor: "#e95d6a", hoverBackgroundColor: "#d94d5b", borderRadius: 4, maxBarThickness: 26 }],
    },
    options: {
      ...commonAxisOptions(),
      plugins: { ...commonAxisOptions().plugins, legend: { display: false } },
      scales: { ...commonAxisOptions().scales, y: { ...commonAxisOptions().scales.y, suggestedMax: 40000 } },
    },
  });
}

function renderCategoryChart(transactions) {
  const categories = Object.entries(expensesByCategory(transactions)).sort((a, b) => b[1] - a[1]);
  const legend = byId("category-legend");
  if (!categories.length) {
    legend.innerHTML = '<div class="empty-message">Add expenses to see your category breakdown.</div>';
    drawChart("category-chart", { type: "doughnut", data: { labels: ["No expenses"], datasets: [{ data: [1], backgroundColor: ["#e8edf2"], borderWidth: 0 }] }, options: { responsive: true, maintainAspectRatio: false, cutout: "70%", plugins: { legend: { display: false }, tooltip: { enabled: false } } } });
    return;
  }
  const colors = categories.map((_item, index) => CATEGORY_COLORS[index % CATEGORY_COLORS.length]);
  const total = categories.reduce((sum, [, amount]) => sum + amount, 0);
  drawChart("category-chart", {
    type: "doughnut",
    data: { labels: categories.map(([category]) => category), datasets: [{ data: categories.map(([, amount]) => amount), backgroundColor: colors, borderColor: "#fff", borderWidth: 3, hoverOffset: 5 }] },
    options: { responsive: true, maintainAspectRatio: false, cutout: "68%", plugins: { legend: { display: false }, tooltip: { backgroundColor: "#142238", padding: 9, callbacks: { label: (context) => ` ${context.label}: ${formatKES(context.parsed)} (${Math.round((context.parsed / total) * 100)}%)` } } } },
  });
  legend.innerHTML = categories.slice(0, 6).map(([category, amount], index) => `
    <div class="legend-item"><span class="legend-dot" style="background:${colors[index]}"></span><span class="legend-label">${escapeHTML(category)}</span><span class="legend-value">${Math.round((amount / total) * 100)}%</span></div>`).join("");
}

function budgetDetails(budget) {
  const spent = expensesByCategory(transactionsForMonth(budget.month))[budget.category] || 0;
  return { spent, progress: getBudgetProgress(spent, budget.amountAllocated) };
}

function renderBudgetOverview() {
  const month = getMonthKey(new Date());
  const budgets = budgetsForMonth(month);
  const planned = budgets.reduce((sum, budget) => sum + budget.amountAllocated, 0);
  const spent = monthlyExpenses(month);
  const progress = getBudgetProgress(spent, planned);
  byId("budget-month-caption").textContent = new Date().toLocaleDateString("en", { month: "long", year: "numeric" });
  byId("monthly-budget-total").textContent = formatKES(planned);
  byId("monthly-budget-spent").textContent = formatKES(spent);
  byId("monthly-budget-remaining").textContent = formatKES(Math.max(planned - spent, 0));
  const progressBar = byId("overall-budget-progress");
  progressBar.classList.toggle("is-near", progress.status === "near");
  progressBar.classList.toggle("is-over", progress.status === "over");
  progressBar.setAttribute("aria-valuenow", String(Math.round(progress.percent)));
  progressBar.querySelector("span").style.width = `${progress.width}%`;
  const warning = byId("budget-warning");
  warning.hidden = progress.status === "on-track" || planned === 0;
  if (!warning.hidden) byId("budget-warning-text").textContent = progress.status === "over"
    ? `You’re ${formatKES(spent - planned)} over your monthly budget.`
    : `You’ve used ${Math.round(progress.percent)}% of your budget. Keep an eye on spending.`;
  byId("budget-preview").innerHTML = budgets.length
    ? budgets.slice().sort((a, b) => b.amountAllocated - a.amountAllocated).slice(0, 4).map((budget) => {
      const { spent: categorySpent, progress: categoryProgress } = budgetDetails(budget);
      const status = categoryProgress.status === "over"
        ? `<span class="over">Over by ${formatKES(categorySpent - budget.amountAllocated)}</span>`
        : categoryProgress.status === "near"
          ? `<span class="warning">${formatKES(categoryProgress.remaining)} left</span>`
          : `<span>${formatKES(categoryProgress.remaining)} left</span>`;
      return `<div class="budget-row"><div class="budget-row-top"><span class="budget-row-name">${escapeHTML(budget.category)}</span><span class="budget-row-value"><strong>${formatKES(categorySpent)}</strong> / ${formatKES(budget.amountAllocated)}</span></div><div class="budget-progress ${categoryProgress.status === "near" ? "is-near" : categoryProgress.status === "over" ? "is-over" : ""}"><span style="width:${categoryProgress.width}%"></span></div><div class="budget-status"><span>${Math.round(categoryProgress.percent)}% used</span>${status}</div></div>`;
    }).join("")
    : '<div class="empty-message">Set a monthly budget to keep your spending on track.</div>';
}

function renderGoalRows(goals, compact = false) {
  if (!goals.length) return '<div class="empty-message">Add a savings goal to start tracking your progress.</div>';
  return goals.map((goal) => {
    const percent = goal.targetAmount ? (goal.currentAmount / goal.targetAmount) * 100 : 0;
    const width = Math.min(percent, 100);
    const targetDate = goal.targetDate
      ? new Date(`${goal.targetDate}T00:00:00`).toLocaleDateString("en", { month: "short", year: "numeric" })
      : "No target date";
    return compact
      ? `<div class="goal-row"><div class="goal-row-top"><div><div class="goal-row-name">${escapeHTML(goal.name)}</div><div class="goal-row-target">${escapeHTML(targetDate)} target</div></div><span class="goal-row-amount">${formatKES(goal.currentAmount)} / ${formatKES(goal.targetAmount)}</span></div><div class="budget-progress"><span style="width:${width}%"></span></div><div class="goal-row-foot"><span>${Math.round(percent)}% complete</span><strong>${width >= 100 ? "Goal reached!" : `${formatKES(Math.max(goal.targetAmount - goal.currentAmount, 0))} to go`}</strong></div></div>`
      : `<article class="goal-card"><div class="goal-card-header"><div><h2>${escapeHTML(goal.name)}</h2><p>Target date · ${escapeHTML(targetDate)}</p></div><div class="goal-card-actions"><button class="table-action" type="button" data-edit-goal="${escapeHTML(goal.id)}" aria-label="Edit ${escapeHTML(goal.name)}">✎</button><button class="table-action delete" type="button" data-delete-goal="${escapeHTML(goal.id)}" aria-label="Delete ${escapeHTML(goal.name)}">×</button></div></div><div class="goal-amounts"><strong>${formatKES(goal.currentAmount)}</strong><span>of ${formatKES(goal.targetAmount)}</span></div><div class="budget-progress"><span style="width:${width}%"></span></div><div class="goal-card-footer"><span>${Math.round(percent)}% complete</span><strong>${width >= 100 ? "Goal reached!" : `${formatKES(Math.max(goal.targetAmount - goal.currentAmount, 0))} to go`}</strong></div></article>`;
  }).join("");
}

function renderGoalsPreview() {
  byId("goals-preview").innerHTML = renderGoalRows(state.goals.slice(0, 2), true);
}

function renderGoals() {
  const totalSaved = state.goals.reduce((sum, goal) => sum + goal.currentAmount, 0);
  byId("goals-total-saved").textContent = formatKES(totalSaved);
  byId("goals-count").textContent = String(state.goals.length);
  byId("goals-management").innerHTML = renderGoalRows(state.goals);
}

function transactionDate(date) {
  const parsed = new Date(`${date}T00:00:00`);
  return Number.isNaN(parsed.getTime()) ? "—" : parsed.toLocaleDateString("en-KE", { day: "numeric", month: "short", year: "numeric" });
}

function transactionRow(transaction) {
  const isIncome = transaction.type === "income";
  const icon = CATEGORY_ICONS[transaction.category] || "·";
  const name = transaction.note || transaction.category;
  return `<tr>
    <td><span class="transaction-name"><span class="transaction-icon ${isIncome ? "income" : ""}">${icon}</span>${escapeHTML(name)}</span></td>
    <td>${escapeHTML(transaction.category)}</td>
    <td>${transactionDate(transaction.date)}</td>
    <td><span class="type-pill ${isIncome ? "income" : "expense"}">${isIncome ? "↓" : "↑"} ${isIncome ? "Income" : "Expense"}</span></td>
    <td class="transaction-amount ${isIncome ? "income" : "expense"}">${isIncome ? "+" : "−"}${formatKES(transaction.amount)}</td>
    <td><span class="status-pill">● Completed</span></td>
    <td><span class="table-actions"><button class="table-action" type="button" data-edit-transaction="${escapeHTML(transaction.id)}" aria-label="Edit ${escapeHTML(name)}">✎</button><button class="table-action delete" type="button" data-delete-transaction="${escapeHTML(transaction.id)}" aria-label="Delete ${escapeHTML(name)}">×</button></span></td>
  </tr>`;
}

function showEmptyTable(tbody, message = "No transactions found.") {
  tbody.innerHTML = `<tr><td class="empty-table" colspan="7">${escapeHTML(message)}</td></tr>`;
}

function filteredTransactions(type = "all") {
  const query = `${byId("global-search").value} ${byId("transaction-search").value}`.trim().toLowerCase();
  const category = byId("transaction-category-filter").value || "all";
  const month = byId("transaction-month-filter").value || "all";
  return state.transactions
    .filter((transaction) => type === "all" || transaction.type === type)
    .filter((transaction) => category === "all" || transaction.category === category)
    .filter((transaction) => month === "all" || transaction.date.slice(0, 7) === month)
    .filter((transaction) => !query || `${transaction.note} ${transaction.category} ${transaction.method}`.toLowerCase().includes(query))
    .sort((a, b) => b.date.localeCompare(a.date) || b.id.localeCompare(a.id));
}

function renderRecentTransactions() {
  const recent = filteredTransactions().slice(0, 5);
  if (!recent.length) {
    showEmptyTable(byId("recent-transactions-body"), "No recent transactions. Add one to get started.");
    return;
  }
  byId("recent-transactions-body").innerHTML = recent.map(transactionRow).join("");
}

function populateTransactionFilters() {
  const categorySelect = byId("transaction-category-filter");
  const selectedCategory = categorySelect.value || "all";
  categorySelect.innerHTML = `<option value="all">All categories</option>${[...new Set(state.transactions.map((transaction) => transaction.category))].sort().map((category) => `<option value="${escapeHTML(category)}">${escapeHTML(category)}</option>`).join("")}`;
  categorySelect.value = [...categorySelect.options].some((option) => option.value === selectedCategory) ? selectedCategory : "all";
  const monthSelect = byId("transaction-month-filter");
  const selectedMonth = monthSelect.value || "all";
  const months = [...new Set(state.transactions.map((transaction) => transaction.date.slice(0, 7)))].sort().reverse();
  monthSelect.innerHTML = `<option value="all">All months</option>${months.map((month) => `<option value="${month}">${new Date(`${month}-01T00:00:00`).toLocaleDateString("en", { month: "long", year: "numeric" })}</option>`).join("")}`;
  monthSelect.value = months.includes(selectedMonth) || selectedMonth === "all" ? selectedMonth : "all";
}

function renderTransactionView() {
  populateTransactionFilters();
  const all = filteredTransactions();
  const recent = filteredTransactions().slice(0, 5);
  if (recent.length) byId("recent-transactions-body").innerHTML = recent.map(transactionRow).join("");
  else showEmptyTable(byId("recent-transactions-body"), "No recent transactions. Add one to get started.");
  if (all.length) byId("transactions-body").innerHTML = all.map(transactionRow).join("");
  else showEmptyTable(byId("transactions-body"), state.transactions.length ? "No transactions match these filters." : "No transactions yet. Add your first transaction.");
  const income = filteredTransactions("income");
  const expenses = filteredTransactions("expense");
  byId("income-view-summary").innerHTML = `<strong>${formatKES(getTotals(income).income)}</strong><span>across ${income.length} income ${income.length === 1 ? "entry" : "entries"}</span>`;
  byId("expenses-view-summary").innerHTML = `<strong>${formatKES(getTotals(expenses).expenses)}</strong><span>across ${expenses.length} expense ${expenses.length === 1 ? "entry" : "entries"}</span>`;
  byId("income-transactions-body").innerHTML = income.length ? income.map(transactionRow).join("") : '<tr><td colspan="7" class="empty-table">No income entries found.</td></tr>';
  byId("expense-transactions-body").innerHTML = expenses.length ? expenses.map(transactionRow).join("") : '<tr><td colspan="7" class="empty-table">No expense entries found.</td></tr>';
}

function renderBudgets() {
  const monthInput = byId("budget-month");
  const month = monthInput.value || getMonthKey(new Date());
  monthInput.value = month;
  const label = new Date(`${month}-01T00:00:00`).toLocaleDateString("en", { month: "long", year: "numeric" });
  byId("budget-month-title").textContent = `${label} budgets`;
  const budgets = budgetsForMonth(month).sort((a, b) => a.category.localeCompare(b.category));
  const total = budgets.reduce((sum, budget) => sum + budget.amountAllocated, 0);
  byId("budget-total").innerHTML = total ? `Total planned <strong>${formatKES(total)}</strong>` : "";
  byId("budget-management").innerHTML = budgets.length
    ? budgets.map((budget) => {
      const { spent, progress } = budgetDetails(budget);
      const css = progress.status === "over" ? "is-over" : progress.status === "near" ? "is-near" : "";
      const status = progress.status === "over" ? `Over by ${formatKES(spent - budget.amountAllocated)}` : `${formatKES(progress.remaining)} left`;
      return `<div class="budget-manage-row"><div class="budget-category"><span class="budget-category-icon">${CATEGORY_ICONS[budget.category] || "·"}</span><strong>${escapeHTML(budget.category)}</strong></div><div class="budget-manage-amount"><strong>${formatKES(spent)}</strong> / ${formatKES(budget.amountAllocated)}<span>${Math.round(progress.percent)}% used · ${status}</span></div><div class="budget-manage-progress"><div class="budget-progress ${css}" role="progressbar" aria-label="${escapeHTML(budget.category)} budget progress" aria-valuenow="${Math.round(progress.percent)}" aria-valuemin="0" aria-valuemax="100"><span style="width:${progress.width}%"></span></div><small>${escapeHTML(status)}</small></div><button class="budget-edit-button" type="button" data-edit-budget="${escapeHTML(budget.category)}">Edit</button></div>`;
    }).join("") + '<div class="budget-add-row"><button class="text-button" data-open-budget type="button">＋ Add another category budget</button></div>'
    : `<div class="empty-message">No budgets for ${escapeHTML(label)} yet. Set a category budget to begin tracking.</div><button class="button button-primary" data-open-budget type="button">Create your first budget</button>`;
}

function renderInsights() {
  const month = getMonthKey(new Date());
  const transactions = transactionsForMonth(month);
  const expenseGroups = Object.entries(expensesByCategory(transactions)).sort((a, b) => b[1] - a[1]);
  const budgetTotals = budgetsForMonth(month).map((budget) => ({ budget, ...budgetDetails(budget) }));
  const near = budgetTotals.find(({ progress }) => progress.status === "near" || progress.status === "over");
  const totals = getTotals(transactions);
  const previous = monthlyTotals(monthKeyOffset(new Date(), -1));
  const insights = [];
  if (near) {
    const isOver = near.progress.status === "over";
    insights.push({ icon: "⚠", title: isOver ? `${near.budget.category} is over budget` : `${near.budget.category} is getting close`, text: isOver ? `You’re ${formatKES(near.spent - near.budget.amountAllocated)} above your ${formatKES(near.budget.amountAllocated)} limit.` : `${Math.round(near.progress.percent)}% of this category budget is used, with ${formatKES(near.progress.remaining)} left.` });
  }
  if (expenseGroups.length) {
    const [category, amount] = expenseGroups[0];
    insights.push({ icon: "◉", title: `${category} is your top expense`, text: `You’ve spent ${formatKES(amount)} on ${category} this month. Keep tracking to see how this changes over time.` });
  }
  const incomeChange = getPercentChange(totals.income, previous.income);
  insights.push(incomeChange !== null && incomeChange < 0
    ? { icon: "↙", title: "Income is lower than last month", text: `This month’s recorded income is ${Math.abs(incomeChange).toFixed(0)}% below last month. Consider planning for a flexible month.` }
    : { icon: "✳", title: "Keep your momentum", text: "Logging both cash and mobile money makes these insights more useful. Your entries stay private to your account." });
  if (!expenseGroups.length && !budgetTotals.length) insights.push({ icon: "◎", title: "Start with one small step", text: "Add a transaction or set a category budget to get personalized guidance." });
  byId("insights-list").innerHTML = insights.map((insight) => `<article class="insight-tile"><span class="insight-tile-icon">${insight.icon}</span><h2>${escapeHTML(insight.title)}</h2><p>${escapeHTML(insight.text)}</p></article>`).join("");
}

function renderInsightPreview() {
  const month = getMonthKey(new Date());
  const near = budgetsForMonth(month).map((budget) => ({ budget, ...budgetDetails(budget) }))
    .find(({ progress }) => progress.status === "near" || progress.status === "over");
  const categories = Object.entries(expensesByCategory(transactionsForMonth(month))).sort((a, b) => b[1] - a[1]);
  const title = near ? `${near.budget.category} budget alert` : "A little insight";
  const message = near
    ? near.progress.status === "over"
      ? `You’re ${formatKES(near.spent - near.budget.amountAllocated)} over this category’s limit.`
      : `${Math.round(near.progress.percent)}% of ${near.budget.category} budget used; ${formatKES(near.progress.remaining)} left.`
    : categories.length
      ? `${categories[0][0]} is your top category at ${formatKES(categories[0][1])} this month.`
      : "Add a few transactions to start seeing helpful spending patterns.";
  byId("insight-card").innerHTML = `<div class="insight-card-header"><span class="insight-spark">✳</span>${escapeHTML(title)}</div><p>${escapeHTML(message)}</p>`;
}

function renderReports() {
  const period = byId("report-period").value;
  const now = new Date();
  let series;
  if (period === "all") {
    const months = [...new Set(state.transactions.map((transaction) => transaction.date.slice(0, 7)))].sort();
    series = months.map((key) => ({ key, ...monthlyTotals(key) }));
  } else if (period === "year") {
    series = Array.from({ length: now.getMonth() + 1 }, (_value, index) => {
      const key = `${now.getFullYear()}-${String(index + 1).padStart(2, "0")}`;
      return { key, ...monthlyTotals(key) };
    });
  } else {
    series = sixMonthSeries(-5, 6);
  }
  const firstMonth = series[0]?.key;
  const transactions = state.transactions.filter((transaction) =>
    period === "all" || transaction.date.slice(0, 7) >= firstMonth);
  const totals = getTotals(transactions);
  byId("report-income").textContent = formatKES(totals.income);
  byId("report-expenses").textContent = formatKES(totals.expenses);
  byId("report-net").textContent = formatKES(totals.income - totals.expenses);
  byId("report-count").textContent = String(transactions.length);
  renderCashflowChart("report-cashflow-chart", series);
  renderSpendingTrendChart("report-spending-chart", series);
  byId("report-period").dataset.lastUpdated = String(series.length);
}

function renderAccount() {
  updateProfile(currentUser);
}

function renderAll() {
  if (byId("app-shell").hidden) return;
  renderDashboard();
  renderTransactionView();
  renderBudgets();
  renderGoals();
  renderInsights();
  renderNotifications();
  renderAccount();
  if (currentView === "reports") renderReports();
}

function showView(view) {
  if (!VIEW_TITLES[view]) return;
  currentView = view;
  document.querySelectorAll(".view").forEach((section) => {
    const active = section.id === `${view}-view`;
    section.hidden = !active;
    section.classList.toggle("is-visible", active);
  });
  document.querySelectorAll("[data-view]").forEach((button) => {
    const active = button.dataset.view === view;
    button.classList.toggle("is-active", active);
    if (active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  });
  document.querySelectorAll(".view h1").forEach((heading) => {
    if (heading.id === "page-title") heading.textContent = VIEW_TITLES[view] || "Welcome back!";
  });
  if (view === "reports") renderReports();
  if (view === "transactions" || view === "income" || view === "expenses") renderTransactionView();
  if (view === "budgets") renderBudgets();
  if (view === "goals") renderGoals();
  if (view === "insights") renderInsights();
  byId("sidebar").classList.remove("is-open");
  byId("sidebar-backdrop").hidden = true;
  byId("mobile-menu-button").setAttribute("aria-expanded", "false");
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function setTransactionType(type) {
  byId("transaction-type").value = type;
  document.querySelectorAll("[data-transaction-type]").forEach((button) => {
    button.classList.toggle("is-selected", button.dataset.transactionType === type);
  });
  const categories = type === "income" ? INCOME_CATEGORIES : EXPENSE_CATEGORIES;
  byId("transaction-category").innerHTML = categories.map((category) => `<option value="${escapeHTML(category)}">${escapeHTML(category)}</option>`).join("");
}

function openTransaction(transaction = null, defaultType = "expense") {
  byId("transaction-form").reset();
  transactionDateEdited = Boolean(transaction);
  byId("transaction-id").value = transaction?.id || "";
  byId("transaction-date").value = transaction?.date || toDateInputValue(new Date());
  byId("transaction-amount").value = transaction?.amount ?? "";
  byId("transaction-method").value = PAYMENT_METHODS.includes(transaction?.method) ? transaction.method : "Cash";
  byId("transaction-note").value = transaction?.note || "";
  const type = transaction?.type || defaultType;
  setTransactionType(type);
  if (transaction) byId("transaction-category").value = transaction.category;
  byId("transaction-dialog-title").textContent = transaction ? "Edit Transaction" : `Add ${type === "income" ? "Income" : "Expense"}`;
  byId("save-transaction").textContent = transaction ? "Save Changes" : "Save Transaction";
  byId("transaction-dialog").showModal();
  byId("transaction-amount").focus();
}

async function handleTransactionSubmit(event) {
  event.preventDefault();
  if (!event.currentTarget.reportValidity()) return;
  const amount = Number(byId("transaction-amount").value);
  const date = byId("transaction-date").value;
  if (!Number.isFinite(amount) || amount <= 0 || !date) {
    showToast("Enter a valid amount and date.", true);
    return;
  }
  const id = byId("transaction-id").value;
  const transaction = {
    id: id || crypto.randomUUID(),
    type: byId("transaction-type").value,
    date,
    amount,
    category: byId("transaction-category").value,
    method: byId("transaction-method").value,
    note: byId("transaction-note").value.trim(),
    status: "Completed",
  };
  const transactions = id
    ? state.transactions.map((item) => item.id === id ? transaction : item)
    : [transaction, ...state.transactions];
  if (!await persistFinanceData({ ...state, transactions })) return;
  byId("transaction-dialog").close();
  showToast(id ? "Transaction updated." : "Transaction saved.");
}

function openBudget(category = "") {
  const month = byId("budget-month").value || getMonthKey(new Date());
  const existing = budgetsForMonth(month).find((budget) => budget.category === category);
  byId("budget-edit-month").value = month;
  byId("budget-category").innerHTML = EXPENSE_CATEGORIES
    .filter((option) => !budgetsForMonth(month).some((budget) => budget.category === option && option !== category))
    .map((option) => `<option value="${escapeHTML(option)}">${escapeHTML(option)}</option>`).join("");
  if (category) byId("budget-category").value = category;
  byId("budget-amount").value = existing?.amountAllocated ?? "";
  byId("budget-dialog-title").textContent = existing ? "Edit Monthly Budget" : "Create Budget";
  byId("budget-dialog").showModal();
  byId("budget-amount").focus();
}

async function handleBudgetSubmit(event) {
  event.preventDefault();
  if (!event.currentTarget.reportValidity()) return;
  const category = byId("budget-category").value;
  const month = byId("budget-edit-month").value;
  const amountAllocated = Number(byId("budget-amount").value);
  if (!Number.isFinite(amountAllocated) || amountAllocated <= 0) {
    showToast("Enter a budget amount greater than zero.", true);
    return;
  }
  const budgets = state.budgets.filter((budget) => !(budget.category === category && budget.month === month));
  budgets.push({ category, month, amountAllocated });
  if (!await persistFinanceData({ ...state, budgets })) return;
  byId("budget-dialog").close();
  showToast(`${category} budget saved.`);
}

function openGoal(goal = null) {
  byId("goal-form").reset();
  byId("goal-id").value = goal?.id || "";
  byId("goal-name").value = goal?.name || "";
  byId("goal-target").value = goal?.targetAmount ?? "";
  byId("goal-current").value = goal?.currentAmount ?? 0;
  byId("goal-date").value = goal?.targetDate || "";
  byId("goal-dialog-title").textContent = goal ? "Update Savings Goal" : "New Savings Goal";
  byId("goal-dialog").showModal();
}

async function handleGoalSubmit(event) {
  event.preventDefault();
  if (!event.currentTarget.reportValidity()) return;
  const id = byId("goal-id").value;
  const previous = state.goals.find((goal) => goal.id === id);
  const currentAmount = Number(byId("goal-current").value || 0);
  const targetAmount = Number(byId("goal-target").value);
  if (!Number.isFinite(currentAmount) || currentAmount < 0 || !Number.isFinite(targetAmount) || targetAmount <= 0) {
    showToast("Enter a valid target and savings amount.", true);
    return;
  }
  const difference = currentAmount - (previous?.currentAmount || 0);
  const contributions = [...(previous?.contributions || [])];
  if (difference) contributions.push({ amount: difference, date: toDateInputValue(new Date()) });
  const goal = {
    id: id || crypto.randomUUID(),
    name: byId("goal-name").value.trim(),
    targetAmount,
    currentAmount,
    targetDate: byId("goal-date").value,
    contributions,
  };
  const goals = id ? state.goals.map((item) => item.id === id ? goal : item) : [...state.goals, goal];
  if (!await persistFinanceData({ ...state, goals })) return;
  byId("goal-dialog").close();
  showToast(id ? "Savings goal updated." : "Savings goal created.");
}

async function deleteTransaction(id) {
  const transaction = state.transactions.find((item) => item.id === id);
  if (!transaction || !window.confirm(`Delete this transaction? This cannot be undone.`)) return;
  if (!await persistFinanceData({ ...state, transactions: state.transactions.filter((item) => item.id !== id) })) return;
  showToast("Transaction deleted.");
}

async function deleteGoal(id) {
  const goal = state.goals.find((item) => item.id === id);
  if (!goal || !window.confirm(`Delete the “${goal.name}” savings goal?`)) return;
  if (!await persistFinanceData({ ...state, goals: state.goals.filter((item) => item.id !== id) })) return;
  showToast("Savings goal deleted.");
}

function openAuthScreenForDemo() {
  if (hasSupabaseConfig) showLogin();
  else showToast("Secure sign-in is enabled after adding your Supabase project settings.", true);
}

async function logout() {
  if (!currentUser || !supabase) {
    openAuthScreenForDemo();
    return;
  }
  const { error } = await supabase.auth.signOut();
  if (error) showToast(`Could not sign out: ${error.message}`, true);
}

function renderNotifications() {
  const month = getMonthKey(new Date());
  const warnings = budgetsForMonth(month).map((budget) => ({ budget, ...budgetDetails(budget) }))
    .filter(({ progress }) => progress.status === "near" || progress.status === "over");
  const count = byId("notification-count");
  count.hidden = warnings.length === 0;
  count.textContent = String(warnings.length);
  byId("notification-panel").innerHTML = `<h3>Notifications</h3>${warnings.length
    ? warnings.map(({ budget, progress, spent }) => `<div class="notification-item"><strong>${escapeHTML(budget.category)}</strong> is ${progress.status === "over" ? `over budget by ${formatKES(spent - budget.amountAllocated)}` : `at ${Math.round(progress.percent)}% of budget`}</div>`).join("")
    : '<div class="notification-item">You’re all caught up. Budget alerts will show here.</div>'}`;
}

function exportData() {
  try {
    const blob = new Blob([JSON.stringify({ ...state, exportedAt: new Date().toISOString() }, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `spendwise-backup-${getMonthKey(new Date())}.json`;
    link.click();
    URL.revokeObjectURL(url);
    showToast("Your data backup has been downloaded.");
  } catch (error) {
    showToast(`Could not create the backup: ${error.message}`, true);
  }
}

async function clearData() {
  if (!window.confirm("Clear all your transactions, budgets, and savings goals? Export a backup first if you need one. This cannot be undone.")) return;
  const empty = emptyData();
  if (currentUser && supabase) {
    const { error } = await supabase.from("user_finance_data").delete().eq("user_id", currentUser.id);
    if (error) {
      showToast(`Could not clear cloud data: ${error.message}`, true);
      return;
    }
  }
  try {
    localStorage.removeItem(cacheKey());
    state = empty;
    renderAll();
    showToast("Your SpendWise data has been cleared.");
  } catch (error) {
    showStorageWarning(`Your local data could not be cleared: ${error.message}`);
  }
}

async function handleAuthSubmit(event) {
  event.preventDefault();
  if (!event.currentTarget.reportValidity()) return;
  const email = byId("auth-email").value.trim();
  const password = byId("auth-password").value;
  const button = byId("auth-submit");
  button.disabled = true;
  button.textContent = authMode === "signup" ? "Creating account…" : "Signing in…";
  byId("auth-error").hidden = true;
  byId("auth-success").hidden = true;
  try {
    if (authMode === "signup") {
      const { data, error } = await supabase.auth.signUp({ email, password });
      if (error) throw error;
      if (!data.session) displayAuthSuccess("Account created. Check your email to confirm your address, then sign in.");
    } else {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
  } catch (error) {
    displayAuthError(error.message);
  } finally {
    button.disabled = false;
    button.textContent = authMode === "signup" ? "Create account" : "Sign in securely";
  }
}

function attachEvents() {
  document.querySelectorAll("[data-view]").forEach((button) => button.addEventListener("click", () => showView(button.dataset.view)));
  document.querySelectorAll("[data-go-view]").forEach((button) => button.addEventListener("click", () => showView(button.dataset.goView)));
  document.querySelectorAll("[data-open-transaction]").forEach((button) => button.addEventListener("click", () => openTransaction(null, button.dataset.defaultType || "expense")));
  document.querySelectorAll("[data-open-budget]").forEach((button) => button.addEventListener("click", () => openBudget()));
  document.querySelectorAll("[data-open-goal]").forEach((button) => button.addEventListener("click", () => openGoal()));
  document.querySelectorAll("[data-close-dialog]").forEach((button) => button.addEventListener("click", () => button.closest("dialog").close()));
  document.querySelectorAll("[data-transaction-type]").forEach((button) => button.addEventListener("click", () => setTransactionType(button.dataset.transactionType)));
  document.querySelector("#transaction-form").addEventListener("submit", (event) => { void handleTransactionSubmit(event); });
  document.querySelector("#budget-form").addEventListener("submit", (event) => { void handleBudgetSubmit(event); });
  document.querySelector("#goal-form").addEventListener("submit", (event) => { void handleGoalSubmit(event); });
  byId("transaction-date").addEventListener("change", () => { transactionDateEdited = true; });
  byId("dashboard-period").addEventListener("change", renderDashboard);
  byId("report-period").addEventListener("change", renderReports);
  byId("budget-month").addEventListener("change", () => { budgetMonthEdited = true; renderBudgets(); });
  byId("transaction-category-filter").addEventListener("change", renderTransactionView);
  byId("transaction-month-filter").addEventListener("change", renderTransactionView);
  byId("transaction-search").addEventListener("input", renderTransactionView);
  byId("global-search").addEventListener("input", () => {
    renderTransactionView();
    if (currentView === "dashboard") renderRecentTransactions();
  });
  byId("notification-button").addEventListener("click", () => {
    const panel = byId("notification-panel");
    panel.hidden = !panel.hidden;
    byId("notification-button").setAttribute("aria-expanded", String(!panel.hidden));
  });
  byId("top-profile-button").addEventListener("click", () => showView("settings"));
  byId("mobile-menu-button").addEventListener("click", () => {
    const open = byId("sidebar").classList.toggle("is-open");
    byId("sidebar-backdrop").hidden = !open;
    byId("mobile-menu-button").setAttribute("aria-expanded", String(open));
  });
  byId("sidebar-backdrop").addEventListener("click", () => {
    byId("sidebar").classList.remove("is-open");
    byId("sidebar-backdrop").hidden = true;
    byId("mobile-menu-button").setAttribute("aria-expanded", "false");
  });
  byId("logout-button").addEventListener("click", () => { void logout(); });
  byId("settings-logout").addEventListener("click", () => { void logout(); });
  byId("export-data").addEventListener("click", exportData);
  byId("clear-data").addEventListener("click", () => { void clearData(); });
  byId("auth-form").addEventListener("submit", (event) => { void handleAuthSubmit(event); });
  byId("auth-switch").addEventListener("click", () => setAuthMode(authMode === "signin" ? "signup" : "signin"));
  document.body.addEventListener("click", (event) => {
    const editTransaction = event.target.closest("[data-edit-transaction]");
    const deleteTransactionButton = event.target.closest("[data-delete-transaction]");
    const editBudget = event.target.closest("[data-edit-budget]");
    const editGoal = event.target.closest("[data-edit-goal]");
    const deleteGoalButton = event.target.closest("[data-delete-goal]");
    if (editTransaction) openTransaction(state.transactions.find((item) => item.id === editTransaction.dataset.editTransaction));
    if (deleteTransactionButton) void deleteTransaction(deleteTransactionButton.dataset.deleteTransaction);
    if (editBudget) openBudget(editBudget.dataset.editBudget);
    if (editGoal) openGoal(state.goals.find((item) => item.id === editGoal.dataset.editGoal));
    if (deleteGoalButton) void deleteGoal(deleteGoalButton.dataset.deleteGoal);
  });
  document.querySelectorAll("dialog").forEach((dialog) => {
    dialog.addEventListener("click", (event) => { if (event.target === dialog) dialog.close(); });
  });
  window.addEventListener("focus", refreshCurrentDate);
  document.addEventListener("visibilitychange", () => { if (!document.hidden) refreshCurrentDate(); });
  window.addEventListener("online", () => {
    if (currentUser) void persistToRemote(state, new Date().toISOString(), currentUser.id);
  });
}

async function initialize() {
  attachEvents();
  const now = new Date();
  lastKnownDate = toDateInputValue(now);
  byId("today-label").textContent = dateLabel(now);
  byId("budget-month").value = getMonthKey(now);
  scheduleDateRefresh();
  if (!hasSupabaseConfig) {
    state = loadDemoWorkspace();
    showApp();
    setConnectionBanner(hasPartialSupabaseConfig
      ? "Supabase is only partly configured. Add both the project URL and publishable anon key, then restart the app to enable secure sign-in."
      : "Demo mode — configure a Supabase project URL and publishable anon key to enable secure sign-in and cloud sync.");
    setSyncStatus("Demo data · stored on this device");
    renderAll();
    return;
  }
  await initializeAuth();
}

initialize().catch((error) => {
  byId("auth-loading").hidden = true;
  showStorageWarning(`SpendWise could not start: ${error.message}`);
});
