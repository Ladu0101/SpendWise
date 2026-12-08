export const EXPENSE_CATEGORIES = ["Food", "Transport", "Bills", "Education", "Health", "Airtime & Data", "Shopping", "Entertainment", "Other"];
export const INCOME_CATEGORIES = ["Salary", "Freelance", "Business", "Gifts", "Other"];
export const PAYMENT_METHODS = ["Cash", "M-PESA", "MTN MoMo", "Bank", "Other"];
export const LOCAL_STORAGE_KEY = "spendwise:demo:v2";

export function formatKES(amount) {
  return `KES ${new Intl.NumberFormat("en-KE", { maximumFractionDigits: 2 }).format(Number(amount) || 0)}`;
}

export function getTotals(transactions) {
  return transactions.reduce((totals, transaction) => {
    if (transaction.type === "income") totals.income += transaction.amount;
    if (transaction.type === "expense") totals.expenses += transaction.amount;
    return totals;
  }, { income: 0, expenses: 0 });
}

export function getBudgetProgress(spent, allocated) {
  const percent = allocated > 0 ? (Math.max(0, spent) / allocated) * 100 : 0;
  return {
    percent,
    width: Math.min(percent, 100),
    remaining: Math.max(allocated - spent, 0),
    status: percent >= 100 ? "over" : percent >= 80 ? "near" : "on-track",
  };
}

export function getPercentChange(current, previous) {
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

export function getMonthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export function monthKeyOffset(date, offset) {
  const target = new Date(date.getFullYear(), date.getMonth() + offset, 1);
  return getMonthKey(target);
}

export function toDateInputValue(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function normalizeFinanceData(data) {
  return {
    transactions: Array.isArray(data?.transactions) ? data.transactions.filter((item) =>
      typeof item?.id === "string" &&
      ["income", "expense"].includes(item.type) &&
      typeof item.date === "string" &&
      Number.isFinite(item.amount) && item.amount > 0 &&
      typeof item.category === "string") : [],
    budgets: Array.isArray(data?.budgets) ? data.budgets.filter((item) =>
      typeof item?.category === "string" &&
      typeof item.month === "string" &&
      Number.isFinite(item.amountAllocated) && item.amountAllocated > 0) : [],
    goals: Array.isArray(data?.goals) ? data.goals.filter((item) =>
      typeof item?.id === "string" && typeof item.name === "string" &&
      Number.isFinite(item.targetAmount) && item.targetAmount > 0 &&
      Number.isFinite(item.currentAmount) && item.currentAmount >= 0).map((goal) => ({
        ...goal,
        contributions: Array.isArray(goal.contributions) ? goal.contributions.filter((item) =>
          Number.isFinite(item?.amount) && typeof item.date === "string") : [],
      })) : [],
    settings: { currency: "KES", language: "en" },
  };
}

export function createDemoData(today = new Date()) {
  const thisMonth = getMonthKey(today);
  const day = (value) => `${thisMonth}-${String(Math.min(value, today.getDate())).padStart(2, "0")}`;
  const createId = (prefix) => `${prefix}-${Math.random().toString(36).slice(2, 10)}`;
  const transactions = [
    { type: "income", date: day(2), amount: 60000, category: "Salary", method: "M-PESA", note: "Monthly salary" },
    { type: "income", date: day(5), amount: 15000, category: "Freelance", method: "Bank", note: "Design project" },
    { type: "expense", date: day(2), amount: 8500, category: "Food", method: "M-PESA", note: "City Market groceries" },
    { type: "expense", date: day(3), amount: 3500, category: "Transport", method: "M-PESA", note: "Fuel and matatu fares" },
    { type: "expense", date: day(4), amount: 12000, category: "Bills", method: "Bank", note: "Monthly rent" },
    { type: "expense", date: day(5), amount: 1250, category: "Bills", method: "M-PESA", note: "KPLC token and water" },
    { type: "expense", date: day(6), amount: 1000, category: "Entertainment", method: "Cash", note: "Coffee with friends" },
  ].map((transaction) => ({ ...transaction, id: createId("demo"), status: "Completed" }));

  const monthlyIncome = [64000, 67500, 69000, 72000, 69444, 75000];
  const monthlyExpenses = [21800, 24400, 23800, 25800, 25000, 26250];
  for (let offset = -5; offset < 0; offset += 1) {
    const month = monthKeyOffset(today, offset);
    const dateFor = (value) => `${month}-${String(value).padStart(2, "0")}`;
    transactions.push(
      { id: createId("demo"), type: "income", date: dateFor(2), amount: monthlyIncome[offset + 5], category: "Salary", method: "M-PESA", note: "Monthly salary", status: "Completed" },
      { id: createId("demo"), type: "expense", date: dateFor(8), amount: monthlyExpenses[offset + 5] * 0.62, category: "Bills", method: "Bank", note: "Rent and utilities", status: "Completed" },
      { id: createId("demo"), type: "expense", date: dateFor(14), amount: monthlyExpenses[offset + 5] * 0.23, category: "Food", method: "M-PESA", note: "Groceries", status: "Completed" },
      { id: createId("demo"), type: "expense", date: dateFor(21), amount: monthlyExpenses[offset + 5] * 0.15, category: "Transport", method: "Cash", note: "Travel", status: "Completed" },
    );
  }

  return {
    transactions,
    budgets: [
      { category: "Food", month: thisMonth, amountAllocated: 12000 },
      { category: "Transport", month: thisMonth, amountAllocated: 8000 },
      { category: "Bills", month: thisMonth, amountAllocated: 15000 },
      { category: "Shopping", month: thisMonth, amountAllocated: 5000 },
    ],
    goals: [
      {
        id: createId("goal"),
        name: "New House",
        targetAmount: 100000,
        currentAmount: 22500,
        targetDate: `${monthKeyOffset(today, 12)}-01`,
        contributions: [
          { amount: 19565, date: `${monthKeyOffset(today, -1)}-21` },
          { amount: 2935, date: day(6) },
        ],
      },
    ],
    settings: { currency: "KES", language: "en" },
  };
}
