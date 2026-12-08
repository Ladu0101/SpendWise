import test from "node:test";
import assert from "node:assert/strict";
import {
  createDemoData,
  getBudgetProgress,
  getMonthKey,
  getPercentChange,
  getTotals,
  normalizeFinanceData,
  toDateInputValue,
} from "../src/finance.mjs";

test("totals separate income and expenses without changing the source", () => {
  const transactions = [
    { type: "income", amount: 500 },
    { type: "expense", amount: 120 },
    { type: "expense", amount: 30 },
  ];

  assert.deepEqual(getTotals(transactions), { income: 500, expenses: 150 });
  assert.equal(transactions.length, 3);
});

test("budget progress caps the bar and identifies approaching or exceeded limits", () => {
  assert.deepEqual(getBudgetProgress(125, 100), {
    percent: 125,
    width: 100,
    remaining: 0,
    status: "over",
  });
  assert.equal(getBudgetProgress(80, 100).status, "near");
  assert.equal(getBudgetProgress(79, 100).status, "on-track");
});

test("percentage changes handle new and unchanged values", () => {
  assert.equal(getPercentChange(50, 0), null);
  assert.equal(getPercentChange(0, 0), 0);
  assert.equal(getPercentChange(75, 50), 50);
  assert.equal(getPercentChange(25, 50), -50);
});

test("demo transaction dates use the current month and never exceed today's date", () => {
  const today = new Date(2026, 11, 7, 12);
  const demo = createDemoData(today);
  const currentMonthTransactions = demo.transactions.filter((item) => item.date.startsWith("2026-12-"));

  assert.equal(getMonthKey(today), "2026-12");
  assert.ok(currentMonthTransactions.length > 0);
  assert.ok(currentMonthTransactions.every((item) => Number(item.date.slice(-2)) <= 7));
  assert.equal(demo.goals[0].contributions.reduce((sum, item) => sum + item.amount, 0), demo.goals[0].currentAmount);
});

test("date input values follow local calendar dates", () => {
  assert.equal(toDateInputValue(new Date(2026, 11, 7, 23, 59)), "2026-12-07");
});

test("normalization drops malformed entries but preserves valid goal history", () => {
  const validTransaction = { id: "tx-1", type: "expense", date: "2026-12-07", amount: 25, category: "Food" };
  const goal = {
    id: "goal-1",
    name: "Emergency fund",
    targetAmount: 1000,
    currentAmount: 125,
    contributions: [
      { amount: 125, date: "2026-12-07" },
      { amount: "invalid", date: "2026-12-08" },
    ],
  };
  const normalized = normalizeFinanceData({
    transactions: [validTransaction, { ...validTransaction, amount: -1 }],
    goals: [goal],
  });

  assert.deepEqual(normalized.transactions, [validTransaction]);
  assert.deepEqual(normalized.goals, [{
    ...goal,
    contributions: [{ amount: 125, date: "2026-12-07" }],
  }]);
  assert.deepEqual(normalized.settings, { currency: "KES", language: "en" });
});
