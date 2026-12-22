import { useState, useEffect, useRef, Component } from "react";
import { initializeApp } from "firebase/app";
import {
  getFirestore, collection, doc, getDocs, setDoc,
  deleteDoc, onSnapshot, serverTimestamp, query, orderBy,
} from "firebase/firestore";
import {
  getAuth, GoogleAuthProvider, signInWithPopup,
  signOut, onAuthStateChanged,
} from "firebase/auth";

// ─── FIREBASE ─────────────────────────────────────────────────────────────────
const firebaseConfig = {
  apiKey: "AIzaSyANOmHgoqJkqau6QUTIh-cvsjGknryuxfU",
  authDomain: "spendstracker-5e107.firebaseapp.com",
  projectId: "spendstracker-5e107",
  storageBucket: "spendstracker-5e107.firebasestorage.app",
  messagingSenderId: "448975275599",
  appId: "1:448975275599:web:21d647734fcae497768c3a",
};
const firebaseApp = initializeApp(firebaseConfig);
const db = getFirestore(firebaseApp);
const auth = getAuth(firebaseApp);
const googleProvider = new GoogleAuthProvider();

const userCol = (uid, col) => collection(db, "users", uid, col);
const userDoc = (uid, col, id) => doc(db, "users", uid, col, id);

const isValidDocId = (id) => typeof id === "string" && id.trim().length > 0;

async function syncUserCollection(uid, colName, prevItems, nextItems) {
  if (!uid || !Array.isArray(nextItems)) return;
  const prevMap = new Map();
  for (const item of Array.isArray(prevItems) ? prevItems : []) {
    if (item && isValidDocId(item.id)) prevMap.set(item.id, item);
  }
  const nextMap = new Map();
  for (const item of nextItems) {
    if (!item || !isValidDocId(item.id)) {
      console.warn(`Skipping ${colName} item with invalid id:`, item);
      continue;
    }
    nextMap.set(item.id, item);
  }

  const ops = [];
  for (const [id, item] of nextMap.entries()) {
    const prevItem = prevMap.get(id);
    if (!prevItem || JSON.stringify(prevItem) !== JSON.stringify(item)) {
      ops.push(setDoc(userDoc(uid, colName, id), item));
    }
  }
  for (const id of prevMap.keys()) {
    if (!nextMap.has(id)) {
      ops.push(deleteDoc(userDoc(uid, colName, id)));
    }
  }
  if (ops.length === 0) return;

  try {
    await Promise.all(ops);
  } catch (e) {
    console.error(`Failed to update ${colName}:`, e);
  }
}

const signInWithGoogle = () => signInWithPopup(auth, googleProvider);
const signOutUser = () => signOut(auth);

const DEFAULT_CATEGORIES = [
  { id: "c1", name: "Food", color: "#F59E0B", icon: "utensils", budget: 8000 },
  { id: "c2", name: "Travel", color: "#5B8DEF", icon: "car", budget: 5000 },
  { id: "c3", name: "Shopping", color: "#C99A6B", icon: "bag", budget: 6000 },
  { id: "c4", name: "Bills", color: "#E06C58", icon: "zap", budget: 4000 },
  { id: "c5", name: "Health", color: "#6BA37C", icon: "heart", budget: 3000 },
  { id: "c6", name: "Entertainment", color: "#D97757", icon: "film", budget: 2000 },
  { id: "c7", name: "Groceries", color: "#4F9D96", icon: "cart", budget: 5000 },
];

async function seedDefaultData(uid) {
  const snap = await getDocs(userCol(uid, "categories"));
  if (snap.empty) {
    for (const cat of DEFAULT_CATEGORIES) {
      await setDoc(userDoc(uid, "categories", cat.id), cat);
    }
  }
}

// ─── DESIGN TOKENS ────────────────────────────────────────────────────────────
const T = {
  bg: "#101418",
  card: "#192027",
  cardElevated: "#242D36",
  border: "rgba(212, 226, 238, 0.10)",
  borderStrong: "rgba(212, 226, 238, 0.22)",
  accent: "#EAC478",
  accentSoft: "rgba(234, 196, 120, 0.12)",
  text: "#F5F7FA",
  textSecondary: "#B7C2CD",
  textMuted: "#91A1AF",
  success: "#57D6A0",
  successSoft: "rgba(87, 214, 160, 0.12)",
  warning: "#F6AD6A",
  warningSoft: "rgba(246, 173, 106, 0.13)",
  danger: "#FF838B",
  dangerSoft: "rgba(255, 131, 139, 0.12)",
  white: "#FFFFFF",
};

// ─── HELPERS ──────────────────────────────────────────────────────────────────
const fmt = (n) => "₹" + Number(n).toLocaleString("en-IN");
const fmtK = (n) => n >= 1000 ? "₹" + (n / 1000).toFixed(1) + "k" : "₹" + n;
const getMonthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
const getMonthLabel = (mk) => { const [y, m] = mk.split("-"); return new Date(+y, +m - 1, 1).toLocaleString("en-IN", { month: "short", year: "numeric" }); };
const getDaysInMonth = (mk) => { const [y, m] = mk.split("-"); return new Date(+y, +m, 0).getDate(); };
const isWeekend = (date) => { const d = new Date(date); return d.getDay() === 0 || d.getDay() === 6; };
const parseLocalDate = (dateStr) => {
  if (typeof dateStr === "string" && /^\d{4}-\d{2}-\d{2}$/.test(dateStr)) {
    return new Date(dateStr + "T00:00:00");
  }
  return new Date(dateStr);
};

// Returns the effective current month for display purposes.
// If today is past the EARLIEST billing date across all cards,
// some cards have already rolled into next month's cycle.
// We always include next month in the scroller if any card has rolled over.
function getLast6Months(cards) {
  const today = new Date();
  const safeCards = Array.isArray(cards) ? cards : [];
  const earliestBillingDate = safeCards.length > 0
    ? safeCards.reduce((min, c) => Math.min(min, c.billingDate || 31), 31)
    : 31;
  const hasRolledOver = today.getDate() > earliestBillingDate;
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(); d.setDate(1); d.setMonth(today.getMonth() - i);
    months.push(getMonthKey(d));
  }
  if (hasRolledOver) {
    const next = new Date(); next.setDate(1); next.setMonth(today.getMonth() + 1);
    months.push(getMonthKey(next));
  }
  return months;
}

function getEffectiveCurrentMonth(cards) {
  const today = new Date();
  const safeCards = Array.isArray(cards) ? cards : [];
  const earliestBillingDate = safeCards.length > 0
    ? safeCards.reduce((min, c) => Math.min(min, c.billingDate || 31), 31)
    : 31;
  if (today.getDate() > earliestBillingDate) {
    const next = new Date(); next.setDate(1); next.setMonth(today.getMonth() + 1);
    return getMonthKey(next);
  }
  return getMonthKey(today);
}

function getLastWorkingDay(year, month) {
  let day = new Date(year, month + 1, 0);
  while (isWeekend(day)) day.setDate(day.getDate() - 1);
  return day.getDate();
}

function getSalaryPeriod(monthKey) {
  const [y, m] = monthKey.split("-").map(Number);
  const prevLastWD = getLastWorkingDay(y, m - 2);
  const start = new Date(y, m - 2, prevLastWD, 0, 0, 0, 0);
  const nextSalaryDay = getLastWorkingDay(y, m - 1);
  const end = new Date(y, m - 1, nextSalaryDay - 1, 23, 59, 59, 999);
  return { start, end };
}

// Resolve which "cycle month" a transaction belongs to.
// Card transactions use THEIR OWN card's billing date — e.g. a June 23 SBI
// spend (SBI bills 22nd) falls after this month's billing day, so it rolls
// into July's cycle. Salary transactions always use plain calendar month.
function getTxnCycleMonth(t, cards) {
  if (!t || !t.date) return getMonthKey(new Date());
  if (t.source !== "card") return t.date.slice(0, 7);
  const safeCards = Array.isArray(cards) ? cards : [];
  const card = safeCards.find((c) => c.id === t.cardId);
  if (!card) return t.date.slice(0, 7);
  const d = parseLocalDate(t.date);
  let cycleDate = new Date(d.getFullYear(), d.getMonth(), 1);
  if (d.getDate() > card.billingDate) {
    cycleDate.setMonth(cycleDate.getMonth() + 1);
  }
  return getMonthKey(cycleDate);
}

function expandSplitTransactions(txns) {
  return (Array.isArray(txns) ? txns : []).flatMap((t) => {
    const amount = Number(t.amount);
    const myShare = Number(t.myShare);
    if (t.source === "card" && myShare > 0 && myShare < amount) {
      if (t.myShareCategoryId && t.myShareCategoryId !== t.categoryId) {
        return [
          { ...t, id: `${t.id}__myshare`, originalTxn: t, amount: myShare, categoryId: t.myShareCategoryId, splitRole: "myShare" },
          { ...t, id: `${t.id}__remainder`, originalTxn: t, amount: amount - myShare, categoryId: t.categoryId, splitRole: "remainder" },
        ];
      }
      return [
        { ...t, id: `${t.id}__myshare`, originalTxn: t, amount: myShare, splitRole: "myShareOnly" },
      ];
    }
    return [t];
  });
}

function getSplitBadgeText(t, categories) {
  const amount = Number(t.amount);
  const myShare = Number(t.myShare);
  if (t.source !== "card" || !(myShare > 0 && myShare < amount)) return null;
  const mainCatName = categories.find((c) => c.id === t.categoryId)?.name || "Other";
  if (t.myShareCategoryId && t.myShareCategoryId !== t.categoryId) {
    const myShareCatName = categories.find((c) => c.id === t.myShareCategoryId)?.name || "Other";
    return `Split: ${fmt(myShare)} ${myShareCatName} · ${fmt(amount - myShare)} ${mainCatName}`;
  }
  return `Split: ${fmt(myShare)} ${mainCatName} · ${fmt(amount - myShare)} excluded`;
}

function getSplitRowTag(t) {
  if (!t.splitRole || !t.originalTxn) return null;
  const full = fmt(t.originalTxn.amount);
  return t.splitRole === "remainder" ? `Remainder of ${full}` : `My share of ${full}`;
}


// ─── EMI HELPERS ───────────────────────────────────────────────────────────────
// Calculates a reducing-balance EMI. GST is applied at 18% on the interest
// component for each installment. EMI records are virtual transactions: they
// are shown in card bills/categories but are not written to transactions.
function calculateEmiSchedule(emi) {
  const principal = Number(emi.principal) || 0;
  const annualRate = Number(emi.annualRate) || 0;
  const tenure = Math.max(0, parseInt(emi.tenure, 10) || 0);
  if (principal <= 0 || tenure <= 0) return [];

  const monthlyRate = annualRate / 100 / 12;
  const baseEmi = monthlyRate === 0
    ? principal / tenure
    : principal * monthlyRate * Math.pow(1 + monthlyRate, tenure) / (Math.pow(1 + monthlyRate, tenure) - 1);

  const start = parseLocalDate(emi.startDate);
  if (Number.isNaN(start.getTime())) return [];

  let balance = principal;
  const schedule = [];
  for (let i = 1; i <= tenure; i++) {
    const interest = monthlyRate === 0 ? 0 : balance * monthlyRate;
    const principalPart = i === tenure ? balance : Math.min(balance, Math.max(0, baseEmi - interest));
    const basePayment = principalPart + interest;
    const gst = interest * 0.18;
    const total = basePayment + gst;

    const date = new Date(start.getFullYear(), start.getMonth() + i - 1, start.getDate());
    const dateStr = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

    schedule.push({
      installment: i,
      date: dateStr,
      openingBalance: balance,
      principal: principalPart,
      interest,
      gst,
      basePayment,
      amount: total,
      closingBalance: Math.max(0, balance - principalPart),
    });

    balance = Math.max(0, balance - principalPart);
  }
  return schedule;
}

function getEmiTransactions(emis, monthKey) {
  const now = new Date();
  const today = getMonthKey(now) + "-" + String(now.getDate()).padStart(2, "0");
  const result = [];
  (Array.isArray(emis) ? emis : []).forEach((emi) => {
    const schedule = calculateEmiSchedule(emi);
    schedule.forEach((row) => {
      // Scheduled dates are local YYYY-MM-DD. Only due instalments count as spending.
      if (row.date > today) return;
      if (monthKey && row.date.slice(0, 7) !== monthKey) return;
      result.push({
        id: `emi_${emi.id}_${row.installment}`,
        amount: Math.round(row.amount),
        date: row.date,
        categoryId: emi.categoryId,
        cardId: emi.cardId,
        note: `${emi.name} EMI ${row.installment}/${emi.tenure}`,
        source: "card",
        isEmi: true,
        emiId: emi.id,
        emiInstallment: row.installment,
        emiInterest: row.interest,
        emiGst: row.gst,
      });
    });
  });
  return result;
}

// ─── GLOBAL CSS ───────────────────────────────────────────────────────────────
const sumAmounts = rows => rows.reduce((sum, row) => sum + Number(row.amount), 0);
const shortDate = date => date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "2-digit" });

function searchTransactions(rows, filters) {
  const { query, from, to, account, kind, cats, sort } = filters;
  const text = query.trim().toLowerCase();
  const amount = text.replace(/[₹,\s]/g, "");
  return rows.filter(t => {
    const shared = t.source === "card" && t.myShare > 0 && Number(t.myShare) < Number(t.amount);
    if (from && t.date < from || to && t.date > to) return false;
    if (account && account !== (t.source === "card" ? t.cardId : "salary")) return false;
    if (kind === "emi" && !t.isEmi || kind === "shared" && !shared || kind === "regular" && (shared || t.isEmi)) return false;
    if (cats.length && !cats.includes(t.categoryId) && !(shared && cats.includes(t.myShareCategoryId))) return false;
    return !text || [t.note, t.merchant, t.description].some(v => String(v || "").toLowerCase().includes(text))
      || (amount && Number(amount) === Number(t.amount));
  }).sort((a,b) => {
    if (sort === "high") return b.amount - a.amount;
    if (sort === "low") return a.amount - b.amount;
    return (sort === "old" ? 1 : -1) * String(b.date).localeCompare(String(a.date));
  });
}

const emptyFilters = { query: "", from: "", to: "", account: "", kind: "", cats: [], sort: "new" };

function TransactionSearch({ rows, categories, cards, onOpen, onClose }) {
  const [filters, setFilters] = useState(emptyFilters);
  const [limit, setLimit] = useState(50);
  const change = patch => { setFilters(prev => ({ ...prev, ...patch })); setLimit(50); };
  const bind = key => ({ value: filters[key], onChange: e => change({ [key]: e.target.value }) });
  const matches = searchTransactions(rows, filters);
  const invalid = filters.from && filters.to && filters.from > filters.to;
  const catName = id => categories.find(c => c.id === id)?.name || "Uncategorised";
  return <div className="app-content finder">
    <div className="ins-row"><h1 className="page-title">Transactions</h1><button onClick={onClose}>Done</button></div>
    <input autoFocus type="search" aria-label="Search transactions" placeholder="Merchant, note or amount" {...bind("query")} />
    <Card className="ins-panel">
      <div className="ins-grid">
        <label>From<input type="date" {...bind("from")} /></label>
        <label>Through<input type="date" {...bind("to")} /></label>
        <label>Account<select {...bind("account")}><option value="">All accounts</option><option value="salary">Salary</option>
          {cards.map(c => <option key={c.id} value={c.id}>{c.name} {c.last4}</option>)}</select></label>
        <label>Type<select {...bind("kind")}><option value="">All types</option><option value="regular">Regular</option><option value="shared">Shared</option><option value="emi">EMI</option></select></label>
      </div>
      <details><summary>Categories · {filters.cats.length || "All"}</summary>
        <div className="ins-chips">{categories.map(c => {
          const active = filters.cats.includes(c.id);
          return <button key={c.id} aria-pressed={active} onClick={() => change({ cats: active ? filters.cats.filter(id => id !== c.id) : [...filters.cats,c.id] })}>{c.name}</button>;
        })}</div>
      </details>
      <div className="ins-row"><select aria-label="Sort transactions" {...bind("sort")}>
        <option value="new">Newest first</option><option value="old">Oldest first</option><option value="high">Highest amount</option><option value="low">Lowest amount</option>
      </select><button onClick={() => change(emptyFilters)}>Reset</button></div>
    </Card>
    {invalid ? <p role="alert">Choose an end date on or after the start date.</p> :
      <><div className="ins-row" aria-live="polite"><span>{matches.length} results · full amounts</span><b>{fmt(sumAmounts(matches))}</b></div>
      {!matches.length && <p>No matching transactions. Try clearing a filter.</p>}
      {matches.slice(0,limit).map(t => {
        const account = t.source === "card" ? cards.find(c => c.id === t.cardId)?.name || "Card" : "Salary";
        const shared = t.myShare > 0 && Number(t.myShare) < Number(t.amount);
        return <button key={t.id} className="ins-row ins-result" onClick={() => onOpen(t)}>
          <span>{t.note || t.merchant || catName(t.categoryId)}
            <small>{shortDate(parseLocalDate(t.date))} · {account} · {catName(t.categoryId)}
              {shared && t.myShareCategoryId && t.myShareCategoryId !== t.categoryId && " / " + catName(t.myShareCategoryId)}</small></span>
          <b>{fmt(t.amount)}{shared && <small>My share {fmt(t.myShare)}</small>}</b>
        </button>;
      })}
      {limit < matches.length && <button onClick={() => setLimit(limit + 50)}>Show more</button>}</>}
  </div>;
}

function comparePeriods(month, getRows, today = new Date()) {
  const [year, m] = month.split("-").map(Number);
  const trend = Array.from({ length: 6 }, (_, i) => {
    const key = getMonthKey(new Date(year, m - 6 + i, 1));
    const { start, end } = getSalaryPeriod(key);
    const rows = getRows(key).filter(t => parseLocalDate(t.date) <= today);
    return { key, start, end, rows, total: sumAmounts(rows) };
  });
  const [previous, current] = trend.slice(-2);
  if (today < current.start) return null;
  if (today < current.end && today.toDateString() !== current.end.toDateString()) {
    const dayNumber = d => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000;
    const days = Math.min(dayNumber(today) - dayNumber(current.start), dayNumber(previous.end) - dayNumber(previous.start));
    for (const period of [current, previous]) {
      const cutoff = new Date(period.start);
      cutoff.setDate(cutoff.getDate() + days);
      period.end = cutoff;
      period.rows = period.rows.filter(t => parseLocalDate(t.date) <= cutoff);
    }
  }
  return { current, previous, trend };
}

function SpendingComparison({ month, getRows, categories }) {
  const data = comparePeriods(month, getRows);
  if (!data) return null;
  const { current, previous, trend } = data;
  const now = sumAmounts(current.rows), before = sumAmounts(previous.rows);
  const peak = Math.max(1, ...trend.map(p => p.total));
  const breakdown = [...new Set([...current.rows,...previous.rows].map(t => t.categoryId))].map(id => ({
    id, name: categories.find(c => c.id === id)?.name || "Uncategorised",
    value: sumAmounts(current.rows.filter(t => t.categoryId === id)),
    prior: sumAmounts(previous.rows.filter(t => t.categoryId === id))
  })).sort((a,b) => b.value - a.value);
  const delta = (n, p) => <b style={{color:n > p ? T.danger : n < p ? T.success : T.textSecondary}}>
    {n > p ? "↑ " : n < p ? "↓ " : ""}{fmt(Math.abs(n-p))}{p > 0 && n !== p ? " (" + (100*Math.abs(n-p)/p).toFixed(1) + "%)" : ""}
  </b>;
  return <Card className="ins-panel ins-compare">
    <details key={month}><summary>Monthly comparison <span>{delta(now,before)}</span></summary>
      {[current,previous].map(p => <div className="ins-row" key={p.key}><span>{shortDate(p.start)} – {shortDate(p.end)}</span><b>{fmt(sumAmounts(p.rows))}</b></div>)}
      <small>Salary periods · matched days while in progress</small>
      <h3>Six-month trend</h3>
      <div className="ins-trend">{trend.map(p => <div key={p.key} title={fmt(p.total)}>
        <small>{fmtK(p.total)}</small><i style={{ height: 2 + 58*p.total/peak, background: p === current ? T.accent : "#737987" }} />
        {getMonthLabel(p.key).split(" ")[0]}</div>)}</div>
      <small>Full periods · latest spending through today</small>
      {breakdown[0]?.value > 0 && <h3>Top category · {breakdown[0].name}</h3>}
      <div className="ins-table"><span>Category</span><span>Prior</span><span>Selected</span><span>Change</span></div>
      {breakdown.map(c => <div className="ins-table" key={c.id}><span>{c.name}</span><span>{fmt(c.prior)}</span><span>{fmt(c.value)}</span>{delta(c.value,c.prior)}</div>)}
    </details>
  </Card>;
}

function emiOverview(emis, today = new Date()) {
  const plans = emis.map(emi => {
    const schedule = calculateEmiSchedule(emi);
    const remaining = schedule.filter(r => parseLocalDate(r.date) > today);
    return { emi, schedule, remaining, principal: remaining[0]?.openingBalance || 0 };
  });
  const future = plans.flatMap(p => p.remaining).sort((a,b) => a.date.localeCompare(b.date));
  return {
    plans, active: plans.filter(p => p.remaining.length).length,
    principal: plans.reduce((s,p) => s+p.principal,0),
    interest: future.reduce((s,r) => s+r.interest,0),
    next: future[0], commitment: sumAmounts(plans.map(p => p.remaining[0]).filter(Boolean))
  };
}

function EmiSummary({ summary, cards }) {
  const { plans, principal, active, interest, next, commitment } = summary;
  const money = n => fmt(Math.round(n));
  return <Card className="ins-panel">
    <div className="ins-row"><strong>Outstanding principal</strong><b style={{color:T.accent,fontSize:19}}>{money(principal)}</b></div>
    <div className="ins-grid">
      <span><small>Monthly commitment</small>{money(commitment)}</span>
      <span><small>Remaining interest</small>{money(interest)}</span>
      <span><small>Active plans</small>{active} of {plans.length}</span>
      <span><small>Next EMI</small>{next ? shortDate(parseLocalDate(next.date)) : "None"}</span>
    </div>
    <small>Estimated from schedules. Monthly commitment adds the next instalment of each active plan, including GST.</small>
    {active > 0 && <details><summary>Principal by card</summary>
      {[...new Set(plans.filter(p => p.remaining.length).map(p => p.emi.cardId))].map(id =>
        <div className="ins-row" key={id}><span>{cards.find(c => c.id === id)?.name || "Card"}</span>
          <b>{money(plans.filter(p => p.emi.cardId === id).reduce((s,p) => s+p.principal,0))}</b></div>)}
    </details>}
  </Card>;
}

const globalCSS = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');
  :root { color-scheme: dark; }
  .ins-panel, .finder { font-size:13px; font-variant-numeric:tabular-nums; }
  .ins-panel { padding:16px; margin-bottom:14px; }
  .ins-compare { grid-column:1/-1; }
  .ins-row { display:flex; align-items:center; justify-content:space-between; gap:10px; }
  .ins-panel .ins-row + .ins-row, .ins-panel summary + .ins-row { margin-top:12px; }
  .ins-panel small,.finder small { display:block; font-size:11px; line-height:1.5; color:#a1a1aa; margin-top:5px; font-weight:400; }
  .ins-panel summary { cursor:pointer; font-weight:600; line-height:22px; }
  .ins-panel summary span { float:right; font-size:12px; }
  .ins-panel h3 { font-size:13px; margin:18px 0 10px; }
  .ins-panel details:not(:first-child),.finder details { margin:14px 0 0; border-top:1px solid #ffffff15; padding-top:12px; }
  .ins-grid { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px; margin:10px 0; font-size:15px; font-weight:600; }
  .ins-grid label { font-size:12px; color:#ccc; }
  .ins-table { display:grid; grid-template-columns:1.2fr .85fr .85fr 1.1fr; gap:5px; text-align:right; border-top:1px solid #ffffff15; padding:9px 0; font-size:12px; overflow-wrap:anywhere; }
  .ins-table span:first-child { text-align:left; }
  .ins-trend { display:grid; grid-template-columns:repeat(6,minmax(0,1fr)); align-items:end; text-align:center; font-size:11px; }
  .ins-trend i { display:block; width:50%; max-width:40px; margin:6px auto; border-radius:4px; }
  .ins-trend small { font-size:10px; overflow-wrap:anywhere; }
  .finder { max-width:800px; margin:auto; }
  .finder input,.finder select { padding:10px 8px; margin-top:5px; width:100%; min-height:42px; border-radius:10px; background:#242429; border:1px solid #ffffff19; color:white; font-size:14px; }
  .finder > input { margin:16px 0; font-size:16px; }
  .finder button,.ins-open { background:#f59e0b16; color:#f59e0b; border:1px solid #f59e0b40; border-radius:10px; padding:9px 12px; cursor:pointer; font-weight:600; }
  .ins-open { display:inline-flex; align-items:center; gap:6px; }
  .finder .ins-row select { width:auto; }
  .finder details { margin-bottom:10px; }
  .ins-chips { display:flex; gap:6px; flex-wrap:wrap; margin-top:8px; }
  .finder button[aria-pressed=false] { background:#222228; color:#ccc; border-color:transparent; }
  .finder .ins-result { width:100%; border:none; background:none; border-bottom:1px solid #ffffff16; text-align:left; padding:15px 0; color:white; overflow-wrap:anywhere; }
  .ins-result b { flex-shrink:0; text-align:right; }
  .finder > p,.finder > .ins-row { margin-bottom:12px; }
  .finder .ins-result:hover { background:#ffffff08; }
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
  html, body, #root { height: 100%; background: ${T.bg}; color: ${T.text}; font-family: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; overflow-x: hidden; }
  body { overflow: hidden; }
  input, textarea, select, button { font-family: inherit; min-width: 0; }
  button { transition: background-color .18s ease, border-color .18s ease, filter .18s ease, transform .18s ease; }
  button:disabled { opacity: .65; }
  button:focus-visible, select:focus-visible, input:focus-visible, textarea:focus-visible, [tabindex]:focus-visible { outline: 2px solid ${T.accent} !important; outline-offset: 2px; }
  input:focus, textarea:focus, select:focus { border-color: ${T.accent} !important; }
  input::placeholder, textarea::placeholder { color: ${T.textMuted}; opacity: .85; }
  @media (hover: hover) { button:not(:disabled):hover { filter: brightness(1.13); } }
  .tabular { font-variant-numeric: tabular-nums; }
  .card-border { border: 1px solid ${T.border}; box-shadow: 0 3px 10px rgba(0,0,0,.08); min-width: 0; }
  .app-shell { height: 100dvh; width: 100%; display: flex; flex-direction: column; background: ${T.bg}; margin: 0 auto; min-width: 0; overflow: hidden; }
  .mobile-topbar { display: flex; align-items: center; justify-content: space-between; flex-shrink: 0; padding: calc(10px + env(safe-area-inset-top, 0px)) 20px 10px; background: ${T.bg}; border-bottom: 1px solid ${T.border}; }
  .brand { display: flex; align-items: center; gap: 10px; font-weight: 750; font-size: 15px; letter-spacing: -.45px; color: ${T.text}; white-space: nowrap; }
  .brand-mark { display: inline-flex; width: 33px; height: 33px; border-radius: 10px; align-items: center; justify-content: center; background: ${T.accent}; color: ${T.bg}; flex-shrink: 0; box-shadow: 0 2px 10px rgba(234,196,120,.12); }
  .mobile-inbox { display: inline-flex; align-items: center; gap: 7px; min-height: 36px; background: ${T.accentSoft}; border: 1px solid ${T.border}; border-radius: 11px; padding: 6px 10px; color: ${T.accent}; font-weight: 650; font-size: 12px; cursor: pointer; }
  .app-main { flex: 1; min-height: 0; min-width: 0; overflow: hidden; position: relative; }
  .app-content { height: 100%; overflow-y: auto; overscroll-behavior-y: contain; padding: 22px 18px 30px; scrollbar-width: thin; scrollbar-color: ${T.cardElevated} transparent; }
  .page-title { font-size: 28px !important; line-height: 1.15; letter-spacing: -1px !important; font-weight: 750 !important; }
  .period-control { display: flex; gap: 4px; overflow-x: auto; background: ${T.card}; border: 1px solid ${T.border}; border-radius: 13px; padding: 4px; scrollbar-width: none; }
  .period-control button { font-size: 12px !important; min-height: 40px !important; border-radius: 9px !important; flex: 1 0 auto !important; }
  .period-control button[aria-pressed="true"] { box-shadow: 0 2px 8px rgba(0,0,0,.18); }
  .page-head { min-width: 0; }
  .section-title { font-size: 16px !important; font-weight: 700 !important; text-transform: none !important; letter-spacing: -.2px !important; color: ${T.text} !important; }
  .home-summary { display: grid; grid-template-columns: minmax(0,1.12fr) minmax(0,1fr); gap: 12px; margin-bottom: 16px; }
  .metric-card { min-height: 142px; padding: 17px 14px; }
  .metric-hero { background: radial-gradient(ellipse at 100% 0%, rgba(234,196,120,.19), transparent 67%), linear-gradient(135deg, #293139, #1B252B 68%) !important; border-color: rgba(234,196,120,.25) !important; }
  .metric-head { display: flex; flex-wrap: wrap; justify-content: space-between; align-items: center; gap: 6px; color: ${T.textSecondary}; font-size: 12px; font-weight: 600; margin-bottom: 12px; }
  .metric-icon { display: inline-flex; width: 28px; height: 28px; border-radius: 9px; align-items: center; justify-content: center; background: ${T.accentSoft}; color: ${T.accent}; }
  .metric-value { font-size: clamp(20px, 5.2vw, 33px); font-weight: 750; letter-spacing: -.8px; line-height: 1.1; overflow-wrap: anywhere; }
  .metric-sub { font-size: 11px; color: ${T.textMuted}; margin-top: 8px; line-height: 1.45; }
  .metric-budget .metric-value { margin-bottom: 9px; }
  .activity-card, .category-chart { min-width: 0; }
  .chart-heading { font-size: 16px; font-weight: 700; letter-spacing: -.25px; }
  .daily-chart { --chart-max: 112px; }
  .daily-chart-plot { height: calc(var(--chart-max) + 24px); position: relative; }
  .chart-legend { display: flex; flex-direction: column; gap: 9px; flex: 1; min-width: 0; overflow-y: auto; max-height: 190px; scrollbar-width: thin; }
  .donut-layout { display: flex; align-items: center; gap: 18px; width: 100%; min-width: 0; }
  .donut-ring { flex-shrink: 0; position: relative; }
  .scroll-x { overflow-x: auto; overflow-y: hidden; display: flex; scroll-snap-type: x mandatory; -webkit-overflow-scrolling: touch; scrollbar-width: none; }
  .scroll-x::-webkit-scrollbar, .period-control::-webkit-scrollbar { display: none; }
  .snap-start { scroll-snap-align: start; flex-shrink: 0; }
  .util-grid { display: grid; grid-template-columns: minmax(0,1fr); gap: 12px; }
  .util-card { margin-bottom: 0 !important; align-self: start; }
  .card-heading-icon { width: 40px; height: 40px; border-radius: 12px; background: ${T.cardElevated}; border: 1px solid ${T.border}; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  .card-title-row { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .payment-line { display: flex; align-items: center; gap: 6px; color: ${T.success}; font-size: 11px; line-height: 1.4; margin-top: 12px; }
  .card-money { font-size: 24px; font-weight: 750; letter-spacing: -.65px; line-height: 1.16; overflow-wrap: anywhere; }
  .card-action { min-height: 36px; display: inline-flex; align-items: center; gap: 5px; background: ${T.accentSoft}; border: 1px solid ${T.borderStrong}; color: ${T.accent}; border-radius: 10px; padding: 7px 12px; font-size: 12px; font-weight: 650; cursor: pointer; flex-shrink: 0; }
  .app-nav { display: flex; align-items: center; justify-content: space-around; gap: 2px; flex-shrink: 0; padding: 6px 8px max(8px, env(safe-area-inset-bottom, 8px)); background: ${T.card}; border-top: 1px solid ${T.border}; z-index: 50; min-height: 66px; }
  .nav-link { border: none; background: transparent; display: flex; flex: 1; flex-direction: column; align-items: center; justify-content: center; gap: 4px; position: relative; min-height: 50px; color: ${T.textSecondary}; cursor: pointer; border-radius: 11px; }
  .nav-link[aria-current="page"] { color: ${T.accent}; background: ${T.accentSoft}; }
  .nav-label { font-size: 11px; font-weight: 550; }
  .nav-link[aria-current="page"] .nav-label { font-weight: 700; }
  .nav-count { position: absolute; top: 2px; left: calc(50% + 8px); background: ${T.accent}; color: ${T.bg}; font-size: 10px; line-height: 16px; border-radius: 99px; padding: 0 5px; font-weight: 750; }
  .add-nav { order: 2; display: flex; align-items: center; justify-content: center; flex: .9; }
  .add-nav button { width: 48px; height: 48px; display: inline-flex; align-items: center; justify-content: center; gap: 9px; border-radius: 16px; border: none; background: ${T.accent}; color: ${T.bg}; font-weight: 750; cursor: pointer; box-shadow: 0 4px 14px rgba(234,196,120,.14); }
  .nav-link[data-page="home"] { order: 0; } .nav-link[data-page="salary"] { order: 1; } .nav-link[data-page="cards"] { order: 3; } .nav-link[data-page="setup"] { order: 4; }
  .desktop-only { display: none; }
  .review-section:empty { display: none; }
  .util-summary { cursor: pointer; }
  .slide-up { animation: slideUp .28s cubic-bezier(.32,.72,0,1); box-shadow: 0 -15px 80px rgba(0,0,0,.3); }
  .sheet-overlay { backdrop-filter: blur(4px); }
  @keyframes slideUp { from { transform: translateY(100%); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
  @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
  .fade-in { animation: fadeIn .2s ease; }
  @keyframes undoProgress { from { width: 100%; } to { width: 0%; } }
  .auth-screen { background: radial-gradient(ellipse at 50% 15%, rgba(234,196,120,.11), transparent 52%), ${T.bg} !important; max-width: none !important; }
  .auth-screen h1 { letter-spacing: -.9px; }
  .auth-screen button { width: min(100%, 340px); justify-content: center; min-height: 52px; }
  .salary-summary-card { background: linear-gradient(155deg,#222E36,${T.card} 55%) !important; }
  @media (min-width: 650px) and (max-width: 899px) {
    .app-content { padding: 26px 30px 36px; }
    .util-grid { grid-template-columns: repeat(2,minmax(0,1fr)); }
    .util-card[data-expanded="true"] { grid-column: 1/-1; }
  }
  @media (min-width: 900px) {
    .app-shell { flex-direction: row; }
    .mobile-topbar { display: none; }
    .desktop-only { display: flex; }
    .app-nav { order: -1; width: 226px; padding: 30px 16px 22px; flex-direction: column; align-items: stretch; justify-content: flex-start; gap: 7px; border: none; border-right: 1px solid ${T.border}; background: #151B21; }
    .app-nav .brand { padding: 0 11px 26px; font-size: 15px; }
    .app-nav .brand-mark { width: 36px; height: 36px; }
    .nav-link { order: 0 !important; flex: 0 0 auto; flex-direction: row; padding: 0 13px; gap: 12px; justify-content: flex-start; min-height: 46px; text-align: left; }
    .nav-link[aria-current="page"] { border: 1px solid rgba(234,196,120,.16); }
    .nav-label { font-size: 13px; }
    .nav-count { position: static; margin-left: auto; }
    .add-nav { order: 5; flex: 0 0 auto; margin-top: 20px; }
    .add-nav button { width: 100%; height: 46px; border-radius: 11px; font-size: 13px; }
    .nav-profile { order: 6; margin-top: auto; min-width: 0; align-items: center; gap: 10px; border-top: 1px solid ${T.border}; padding: 17px 5px 0; }
    .profile-avatar { width: 34px; height: 34px; display: flex; flex-shrink: 0; align-items: center; justify-content: center; border-radius: 50%; background: ${T.accentSoft}; font-size: 14px; font-weight: 700; color: ${T.accent}; }
    .app-content { padding: 32px clamp(24px, 3vw, 46px) 40px; max-width: 1450px; margin: 0 auto; }
    .page-title { font-size: 32px !important; }
    .home-page, .salary-page, .cards-page, .settings-page { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 20px; align-content: start; align-items: start; }
    .home-page { grid-template-columns: minmax(0,1.12fr) minmax(0,.88fr); }
    .home-page > *, .salary-page > *, .cards-page > *, .settings-page > * { min-width: 0; margin-bottom: 0 !important; }
    .page-head, .home-summary, .cards-month, .util-section, .emi-section, .review-section { grid-column: 1/-1; }
    .metric-card { min-height: 166px; padding: 22px 24px; }
    .home-summary { gap: 20px; margin: 0; grid-template-columns: minmax(0,1.12fr) minmax(0,.88fr); }
    .metric-value { font-size: 34px; }
    .metric-sub { font-size: 12px; }
    .metric-head { font-size: 13px; margin-bottom: 16px; }
    .activity-card, .category-chart { align-self: stretch; }
    .daily-chart { --chart-max: 144px; }
    .util-grid { grid-template-columns: repeat(2,minmax(0,1fr)); gap: 16px; }
    .util-card[data-expanded="true"] { grid-column: 1/-1; }
    .sheet-overlay { align-items: center !important; justify-content: center !important; padding: 20px; }
    .slide-up { max-width: 530px !important; border-radius: 20px !important; border-bottom: 1px solid ${T.border} !important; padding: 24px !important; animation: fadeIn .18s ease; max-height: calc(100dvh - 48px) !important; }
    .sheet-handle { display: none; }
    .salary-page > .salary-month { grid-column: auto; }
    .salary-page > .salary-categories { grid-column: 1/-1; }
    .salary-page > .salary-donut { align-self: start; }
    .salary-calendar { max-width: 410px; margin: 0 auto; }
  }
  @media (min-width: 1450px) { .app-nav { width: 250px; } .util-grid { grid-template-columns: repeat(3,minmax(0,1fr)); } }
  @media (max-width: 360px) { .app-content { padding-inline: 12px; } .home-summary { gap: 8px; } .metric-card { padding: 13px 11px; } .metric-value { font-size: 20px; } .donut-layout { gap: 10px; flex-direction: column; align-items: stretch; } .donut-ring { align-self: center; } }
  @media (prefers-reduced-motion: reduce) { *, *::before, *::after { animation-duration: .01ms !important; transition-duration: .01ms !important; scroll-behavior: auto !important; } }
`;

// ─── CRISP SVG ICONS (1.75px stroke) ───────────────────────────────────────────
const ICON_PATHS = {
  home: (
    <>
      <path d="M3 10.5L12 3l9 7.5" />
      <path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5" />
    </>
  ),
  wallet: (
    <>
      <path d="M19 7V5a2 2 0 0 0-2-2H5a2 2 0 0 0 0 4h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5" />
      <path d="M17 14h.01" />
    </>
  ),
  creditCard: (
    <>
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <line x1="2" y1="10" x2="22" y2="10" />
    </>
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.604.852.997 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
    </>
  ),
  plus: (
    <>
      <line x1="12" y1="5" x2="12" y2="19" />
      <line x1="5" y1="12" x2="19" y2="12" />
    </>
  ),
  check: <polyline points="20 6 9 17 4 12" />,
  x: (
    <>
      <line x1="18" y1="6" x2="6" y2="18" />
      <line x1="6" y1="6" x2="18" y2="18" />
    </>
  ),
  chevronLeft: <polyline points="15 18 9 12 15 6" />,
  chevronRight: <polyline points="9 18 15 12 9 6" />,
  pencil: (
    <>
      <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />
    </>
  ),
  trash: (
    <>
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
    </>
  ),
  inbox: (
    <>
      <polyline points="22 12 16 12 14 15 10 15 8 12 2 12" />
      <path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z" />
    </>
  ),
  alert: (
    <>
      <path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </>
  ),
  palette: (
    <>
      <circle cx="13.5" cy="6.5" r=".5" fill="currentColor" />
      <circle cx="17.5" cy="10.5" r=".5" fill="currentColor" />
      <circle cx="8.5" cy="7.5" r=".5" fill="currentColor" />
      <circle cx="6.5" cy="12.5" r=".5" fill="currentColor" />
      <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
    </>
  ),
  utensils: (
    <>
      <path d="M3 2v7c0 1.1.9 2 2 2h4a2 2 0 0 0 2-2V2" />
      <path d="M7 2v20" />
      <path d="M21 15V2v0a5 5 0 0 0-5 5v6c0 1.1.9 2 2 2h3Zm0 0v7" />
    </>
  ),
  car: (
    <>
      <path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2" />
      <circle cx="7" cy="17" r="2" />
      <path d="M9 17h6" />
      <circle cx="17" cy="17" r="2" />
    </>
  ),
  bag: (
    <>
      <path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" />
      <line x1="3" y1="6" x2="21" y2="6" />
      <path d="M16 10a4 4 0 0 1-8 0" />
    </>
  ),
  zap: <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />,
  heart: <path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z" />,
  film: (
    <>
      <rect x="2" y="2" width="20" height="20" rx="2.18" />
      <line x1="7" y1="2" x2="7" y2="22" />
      <line x1="17" y1="2" x2="17" y2="22" />
      <line x1="2" y1="12" x2="22" y2="12" />
    </>
  ),
  cart: (
    <>
      <circle cx="8" cy="21" r="1" />
      <circle cx="19" cy="21" r="1" />
      <path d="M2.05 2.05h2l2.66 12.42a2 2 0 0 0 2 1.58h9.78a2 2 0 0 0 1.95-1.57l1.65-7.43H5.12" />
    </>
  ),
  tag: (
    <>
      <path d="M12 2H2v10l9.29 9.29c.94.94 2.48.94 3.42 0l6.58-6.58c.94-.94.94-2.48 0-3.42L12 2Z" />
      <path d="M7 7h.01" />
    </>
  ),
  rupee: (
    <>
      <path d="M6 3h12" />
      <path d="M6 8h12" />
      <path d="m6 13 8.5 8" />
      <path d="M6 13h3" />
      <path d="M9 13c6.667 0 6.667-10 0-10" />
    </>
  ),
};

const LEGACY_EMOJI_ICON_MAP = {
  "🍜": "utensils", "🍔": "utensils", "🍕": "utensils", "☕": "utensils",
  "🚗": "car", "🚕": "car", "✈️": "car", "🚆": "car",
  "🛍️": "bag", "🛍": "bag", "👕": "bag",
  "⚡": "zap", "💡": "zap", "🔌": "zap",
  "💊": "heart", "🩺": "heart", "🏥": "heart",
  "🎬": "film", "🎮": "film", "🎵": "film",
  "🛒": "cart", "🥦": "cart",
  "🏷️": "tag", "🏷": "tag",
  "💸": "rupee", "💰": "wallet", "💳": "creditCard",
};

function Icon({ name, size = 18, color = "currentColor", strokeWidth = 1.75, style }) {
  const path = ICON_PATHS[name] || ICON_PATHS.tag;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      style={{ flexShrink: 0, display: "block", ...style }}
    >
      {path}
    </svg>
  );
}

function CategoryIcon({ icon, size = 16, color = "currentColor" }) {
  if (!icon) return <Icon name="tag" size={size} color={color} />;
  if (ICON_PATHS[icon]) return <Icon name={icon} size={size} color={color} />;
  const mapped = LEGACY_EMOJI_ICON_MAP[icon];
  if (mapped) return <Icon name={mapped} size={size} color={color} />;
  return <Icon name="tag" size={size} color={color} />;
}

// ─── SHARED COMPONENTS ────────────────────────────────────────────────────────
function Card({ children, style, onClick, className = "", expanded }) {
  return (
    <div onClick={onClick} className={"card-border " + className} data-expanded={expanded === undefined ? undefined : String(expanded)}
      style={{ background: T.card, borderRadius: 17, border: "1px solid " + T.border, overflow: "hidden", cursor: onClick ? "pointer" : "default", ...style }}>
      {children}
    </div>
  );
}

// Chart colors come from Setup. Unknown/deleted categories use a neutral color.
const getChartColor = (color) => typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color) ? color : T.textMuted;

function getCategorySpendSegments(transactions, categories) {
  const totals = new Map();
  const known = new Map(categories.map((cat) => [cat.id, cat]));
  for (const txn of transactions) {
    const amount = Number(txn.amount);
    if (!Number.isFinite(amount)) continue;
    const key = known.has(txn.categoryId) ? txn.categoryId : null;
    totals.set(key, (totals.get(key) || 0) + amount);
  }
  const segments = categories.map((cat) => ({
    id: cat.id, name: cat.name, color: getChartColor(cat.color), value: totals.get(cat.id) || 0,
  }));
  if (totals.has(null)) segments.push({ id: null, name: "Other", color: T.textMuted, value: totals.get(null) });
  // Progress/chart totals retain their existing net values; only positive contributions
  // can occupy a colored segment.
  return segments.filter((segment) => segment.value > 0);
}

function ProgressBar({ value, max, color, segments = [], height = 6 }) {
  const pct = max > 0 ? Math.max(0, Math.min((value / max) * 100, 100)) : 0;
  const totalSegments = segments.reduce((sum, segment) => sum + segment.value, 0);
  return (
    <div role="progressbar" aria-label="Amount used" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}
      aria-valuetext={max > 0 ? `${fmt(value)} of ${fmt(max)}` : "No limit set"}
      style={{ background: "rgba(183, 194, 205, 0.12)", borderRadius: 999, height, overflow: "hidden" }}>
      <div style={{ width: pct + "%", height: "100%", display: "flex", background: totalSegments > 0 ? "transparent" : getChartColor(color), borderRadius: 999, overflow: "hidden", transition: "width 0.5s ease" }}>
        {totalSegments > 0 && segments.map((segment) => (
          <div key={segment.id ?? "other"} title={`${segment.name}: ${fmt(segment.value)}`}
            style={{ width: (segment.value / totalSegments * 100) + "%", height: "100%", flexShrink: 0, background: segment.color }} />
        ))}
      </div>
    </div>
  );
}

// ─── COLOR PICKER ─────────────────────────────────────────────────────────────
// Harmonized Warm Carbon & Amber Gold palette plus native RGB/hex picker.
const COLOR_GRID = [
  // Amber / gold / sand
  "#F59E0B", "#D97706", "#EAB308", "#C99A6B", "#B8864B",
  // Terracotta / coral / rust
  "#FB923C", "#EA580C", "#E06C58", "#D97757", "#EF4444",
  // Sage / olive / forest
  "#22C55E", "#6BA37C", "#4D8B6F", "#84A97C", "#65A30D",
  // Slate-teal / steel blue
  "#4F9D96", "#2E8B8B", "#5B8DEF", "#4A78C2", "#6488B4",
  // Warm stone / charcoal neutrals
  "#A1A1AA", "#78716C", "#71717A", "#57534E", "#52525B",
];

function ColorPicker({ value, onChange, swatchSize = 28 }) {
  const [showCustom, setShowCustom] = useState(false);
  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {COLOR_GRID.map((c) => (
          <div key={c} onClick={() => onChange(c)}
            style={{
              width: swatchSize, height: swatchSize, borderRadius: 6, background: c, cursor: "pointer",
              border: value === c ? "2px solid " + T.text : "2px solid transparent",
              flexShrink: 0,
            }} />
        ))}
        {/* Custom color trigger — opens native browser color picker */}
        <div onClick={() => setShowCustom((s) => !s)}
          style={{
            width: swatchSize, height: swatchSize, borderRadius: 6, cursor: "pointer", flexShrink: 0,
            background: T.cardElevated,
            border: "1px solid " + (showCustom ? T.accent : T.borderStrong),
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
          <Icon name="palette" size={Math.max(12, Math.round(swatchSize * 0.52))} color={showCustom ? T.accent : T.textSecondary} />
        </div>
      </div>
      {showCustom && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
          <input
            type="color"
            value={value || "#F59E0B"}
            onChange={(e) => onChange(e.target.value)}
            style={{ width: 40, height: 34, borderRadius: 6, border: "1px solid " + T.border, background: "none", cursor: "pointer", padding: 0 }}
          />
          <input
            type="text"
            value={value || ""}
            onChange={(e) => { const v = e.target.value; if (/^#[0-9A-Fa-f]{0,6}$/.test(v)) onChange(v); }}
            placeholder="#F59E0B"
            className="tabular"
            style={{ flex: 1, minWidth: 0, background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "8px 10px", color: T.text, fontSize: 13, outline: "none", fontFamily: "monospace" }}
          />
        </div>
      )}
    </div>
  );
}

function MonthScroller({ months, renderMonth, currentMonth, onMonthChange }) {
  const scrollRef = useRef(null);
  const lastScrolledMonth = useRef(null);
  const getWidth = () => scrollRef.current ? scrollRef.current.offsetWidth : window.innerWidth - 32;

  useEffect(() => {
    if (!scrollRef.current) return;
    if (lastScrolledMonth.current === currentMonth) {
      lastScrolledMonth.current = null;
      return;
    }
    const idx = months.indexOf(currentMonth);
    const w = getWidth();
    scrollRef.current.scrollLeft = (idx === -1 ? 0 : idx) * w;
  }, [currentMonth]);

  const handleScroll = () => {
    if (scrollRef.current) {
      const w = getWidth();
      const idx = Math.round(scrollRef.current.scrollLeft / w);
      if (months[idx] && months[idx] !== currentMonth) {
        lastScrolledMonth.current = months[idx];
        onMonthChange && onMonthChange(months[idx]);
      }
    }
  };

  return (
    <div ref={scrollRef} className="scroll-x" onScroll={handleScroll} style={{ gap: 0, paddingBottom: 4 }}>
      {months.map((m) => (
        <div key={m} className="snap-start" style={{ width: "100%", minWidth: "100%", flexShrink: 0 }}>{renderMonth(m)}</div>
      ))}
    </div>
  );
}

function DonutChart({ data, total, size = 116, label }) {
  const r = (size - 20) / 2, cx = size / 2, cy = size / 2, circumference = 2 * Math.PI * r;
  let offset = 0;
  const segments = data.map((d) => {
    const pct = total > 0 ? d.value / total : 0;
    const seg = { ...d, pct, offset, dash: pct * circumference };
    offset += pct * circumference;
    return seg;
  });
  return (
    <div className="donut-layout">
      <div className="donut-ring" style={{ width: size, height: size }}>
        <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
          <circle cx={cx} cy={cy} r={r} fill="none" stroke={T.cardElevated} strokeWidth={12} />
          {segments.map((s, i) => (
            <circle key={i} cx={cx} cy={cy} r={r} fill="none" stroke={s.color} strokeWidth={12}
              strokeDasharray={s.dash + " " + (circumference - s.dash)}
              strokeDashoffset={-s.offset} strokeLinecap="round" />
          ))}
        </svg>
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
          <div className="tabular" style={{ fontSize: 15, fontWeight: 750, color: T.text }}>{fmtK(total)}</div>
          <div style={{ fontSize: 9, color: T.textSecondary, textTransform: "uppercase", letterSpacing: "0.05em", marginTop: 1 }}>{label || "total"}</div>
        </div>
      </div>
      <div className="chart-legend">
        {segments.map((s, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 7, minWidth: 0 }}>
            <div style={{ width: 7, height: 7, borderRadius: 999, background: s.color, flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0, fontSize: 12, color: T.textSecondary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.name}</div>
            <div style={{ flexShrink: 0, display: "flex", alignItems: "baseline", gap: 6 }}>
              <span className="tabular" style={{ fontSize: 11, color: T.textSecondary, minWidth: 28, textAlign: "right" }}>{Math.round(s.pct * 100)}%</span>
              <span className="tabular" style={{ fontSize: 12, fontWeight: 600, color: T.text, minWidth: 44, textAlign: "right" }}>{fmtK(s.value)}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DailyBarChart({ transactions, categories, monthKey, onDayTap }) {
  const [hoveredDate, setHoveredDate] = useState(null);
  const { start, end } = getSalaryPeriod(monthKey);
  const today = new Date();
  const todayStr = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
  const safeTxns = transactions.filter((t) => typeof t.date === "string" && typeof t.amount === "number");
  const dailyData = [];
  let cursor = new Date(start);
  while (cursor <= end) {
    const day = cursor.getDate();
    const dateStr = cursor.getFullYear() + "-" + String(cursor.getMonth() + 1).padStart(2, "0") + "-" + String(day).padStart(2, "0");
    const dayTxns = safeTxns.filter((t) => t.date === dateStr);
    const total = dayTxns.reduce((s, t) => s + t.amount, 0);
    dailyData.push({ day, dateStr, total, segments: getCategorySpendSegments(dayTxns, categories), isToday: dateStr === todayStr });
    cursor.setDate(cursor.getDate() + 1);
  }
  const maxVal = Math.max(...dailyData.map((d) => d.total), 1);
  const shownCategories = new Map();
  dailyData.forEach((d) => {
    if (d.total > 0) d.segments.forEach((segment) => shownCategories.set(segment.id, segment));
  });
  const legend = [...shownCategories.values()];
  const hoveredItem = hoveredDate ? dailyData.find((d) => d.dateStr === hoveredDate) : null;
  return (
    <div className="daily-chart">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, minHeight: 18 }}>
        <div className="tabular" style={{ fontSize: 10, color: T.textMuted }}>Peak: {fmtK(maxVal)}</div>
        {hoveredItem && hoveredItem.total > 0 && (
          <div className="tabular" style={{ fontSize: 11, fontWeight: 600, color: T.accent, background: T.accentSoft, padding: "2px 8px", borderRadius: 999 }}>
            {parseLocalDate(hoveredItem.dateStr).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · {fmt(hoveredItem.total)}
          </div>
        )}
      </div>
      <div className="daily-chart-plot">
        {/* Subtle horizontal baseline and mid-gridlines */}
        <div style={{ position: "absolute", left: 0, right: 0, top: 0, borderTop: "1px dashed rgba(255, 255, 255, 0.06)", pointerEvents: "none" }} />
        <div style={{ position: "absolute", left: 0, right: 0, top: "calc(var(--chart-max) / 2)", borderTop: "1px dashed rgba(255, 255, 255, 0.06)", pointerEvents: "none" }} />
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 18, borderBottom: "1px solid " + T.border, pointerEvents: "none" }} />
        <div style={{ position: "relative", display: "flex", alignItems: "flex-end", gap: 2, height: "100%", padding: "0 2px" }}>
          {dailyData.map((d) => {
            const h = Math.max((d.total / maxVal) * 84, d.total > 0 ? 6 : 2);
            const showLabel = d.day === 1 || d.day % 5 === 0 || d.isToday;
            const isActive = d.isToday || hoveredDate === d.dateStr;
            const segmentTotal = d.segments.reduce((sum, segment) => sum + segment.value, 0);
            const hasSegments = d.total > 0 && segmentTotal > 0;
            return (
              <div key={d.dateStr}
                onMouseEnter={() => d.total > 0 && setHoveredDate(d.dateStr)}
                onMouseLeave={() => setHoveredDate(null)}
                onClick={() => d.total > 0 && onDayTap && onDayTap(d.dateStr)}
                style={{ display: "flex", flexDirection: "column", alignItems: "center", flex: 1, gap: 4, cursor: d.total > 0 ? "pointer" : "default" }}>
                <div title={d.total > 0 ? `${fmt(d.total)} · ${d.segments.map((segment) => `${segment.name}: ${fmt(segment.value)}`).join(" · ")}` : undefined}
                  style={{ width: "100%", height: `calc(${h / 84} * var(--chart-max))`, background: hasSegments ? "transparent" : T.cardElevated, display: "flex", flexDirection: "column-reverse", borderRadius: "4px 4px 1px 1px", overflow: "hidden", transition: "height 0.25s ease, filter 0.15s ease", filter: isActive && d.total > 0 ? "brightness(1.15)" : "none", minHeight: 2 }}>
                  {hasSegments && d.segments.map((segment) => (
                    <div key={segment.id ?? "other"} style={{ width: "100%", height: (segment.value / segmentTotal * 100) + "%", flexShrink: 0, background: segment.color }} />
                  ))}
                </div>
                <div className="tabular" style={{ fontSize: 9, lineHeight: "14px", color: isActive ? T.accent : T.textMuted, fontWeight: isActive ? 700 : 400, visibility: showLabel ? "visible" : "hidden" }}>{d.day}</div>
              </div>
            );
          })}
        </div>
      </div>
      {legend.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", columnGap: 12, rowGap: 6, paddingTop: 10 }}>
          {legend.map((segment) => (
            <div key={segment.id ?? "other"} style={{ display: "flex", alignItems: "center", gap: 5, fontSize: 10, color: T.textSecondary }}>
              <span aria-hidden="true" style={{ width: 7, height: 7, background: segment.color, borderRadius: 2, flexShrink: 0 }} />
              {segment.name}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ─── ADD TRANSACTION SHEET ────────────────────────────────────────────────────
function AddTransactionSheet({ onClose, categories, cards, onSave, editTxn, defaultCardId }) {
  const today = new Date().toISOString().split("T")[0];
  const [amount, setAmount] = useState(editTxn?.amount?.toString() || "");
  const [date, setDate] = useState(editTxn?.date || today);
  const [categoryId, setCategoryId] = useState(editTxn?.categoryId || "");
  const [cardId, setCardId] = useState(editTxn?.cardId || defaultCardId || "salary");
  const [note, setNote] = useState(editTxn?.note || "");
  const [myShare, setMyShare] = useState(editTxn?.myShare?.toString() || "");
  const [myShareCategoryId, setMyShareCategoryId] = useState(editTxn?.myShareCategoryId || "");
  const sources = [{ id: "salary", name: "Salary", color: T.success, icon: "wallet", sub: "Bank" }, ...cards.map((c) => ({ ...c, icon: "creditCard", sub: "Bills " + c.billingDate + "th" }))];
  const isCard = cardId !== "salary";
  const parsedAmount = parseFloat(amount);
  const parsedMyShare = parseFloat(myShare);
  const isMyShareExceeding = isCard && amount !== "" && Number.isFinite(parsedAmount) && Number.isFinite(parsedMyShare) && parsedMyShare > parsedAmount;
  const isSplitActive = isCard && Number.isFinite(parsedAmount) && parsedAmount > 0 && Number.isFinite(parsedMyShare) && parsedMyShare > 0 && parsedMyShare < parsedAmount;
  const canSave = Boolean(amount && categoryId && !isMyShareExceeding);
  const handleSave = () => {
    if (!canSave) return;
    const txn = { id: editTxn?.id || "t" + Date.now(), amount: parsedAmount, date, categoryId, cardId, note, source: cardId === "salary" ? "salary" : "card", createdAt: editTxn?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() };
    if (editTxn?.merchant) txn.merchant = editTxn.merchant;
    if (isCard && Number.isFinite(parsedMyShare) && parsedMyShare > 0 && parsedMyShare <= parsedAmount) {
      txn.myShare = parsedMyShare;
      txn.myShareCategoryId = parsedMyShare < parsedAmount ? (myShareCategoryId || null) : null;
    } else {
      txn.myShare = null;
      txn.myShareCategoryId = null;
    }
    onSave(txn);
    onClose();
  };
  return (
    <div className="sheet-overlay" style={{ position: "fixed", inset: 0, zIndex: 100, display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0, 0, 0, 0.65)" }} className="fade-in" />
      <div className="slide-up" role="dialog" aria-modal="true" style={{ position: "relative", width: "100%", maxWidth: 540, background: T.card, borderRadius: "20px 20px 0 0", padding: "12px 20px calc(28px + env(safe-area-inset-bottom, 0px))", border: "1px solid " + T.border, borderBottom: "none", maxHeight: "90dvh", overflowY: "auto" }}>
        <div className="sheet-handle" style={{ width: 36, height: 4, borderRadius: 999, background: T.borderStrong, margin: "0 auto 14px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 20 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700, letterSpacing: "-0.3px" }}>{editTxn ? "Edit Transaction" : "Add Transaction"}</h2>
          <button onClick={onClose} aria-label="Close" style={{ background: T.cardElevated, border: "1px solid " + T.border, color: T.textSecondary, borderRadius: 999, width: 36, height: 36, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Icon name="x" size={16} />
          </button>
        </div>
        {/* Amount */}
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.05em", color: T.textMuted, marginBottom: 8 }}>AMOUNT</div>
          <div style={{ display: "flex", alignItems: "center", background: T.cardElevated, borderRadius: 10, padding: "12px 16px", border: "1px solid " + T.border }}>
            <span style={{ color: T.textMuted, marginRight: 8, fontSize: 20 }}>₹</span>
            <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0" type="number"
              className="tabular"
              style={{ background: "none", border: "none", outline: "none", color: T.text, fontSize: 28, fontWeight: 700, flex: 1, width: "100%" }} />
          </div>
        </div>
        {/* Date */}
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.05em", color: T.textMuted, marginBottom: 8 }}>DATE</div>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
            className="tabular"
            style={{ width: "100%", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "12px 16px", color: T.text, fontSize: 14, outline: "none", colorScheme: "dark" }} />
        </div>
        {/* Paid Via */}
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.05em", color: T.textMuted, marginBottom: 8 }}>PAID VIA</div>
          <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 4 }}>
            {sources.map((s) => {
              const active = cardId === s.id;
              return (
                <button key={s.id} onClick={() => setCardId(s.id)}
                  style={{ flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 4, padding: "10px 14px", borderRadius: 10, border: "1px solid " + (active ? T.accent : T.border), background: active ? T.accentSoft : T.cardElevated, color: active ? T.accent : T.textSecondary, cursor: "pointer", minWidth: 80 }}>
                  <Icon name={s.icon} size={18} color={active ? T.accent : T.textSecondary} />
                  <span style={{ fontSize: 11, fontWeight: 600, whiteSpace: "nowrap" }}>{s.name.length > 10 ? s.name.slice(0, 10) + "…" : s.name}</span>
                  <span className="tabular" style={{ fontSize: 9, color: active ? T.accent : T.textMuted, opacity: 0.9 }}>{s.sub}</span>
                </button>
              );
            })}
          </div>
        </div>
        {/* Category */}
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.05em", color: T.textMuted, marginBottom: 8 }}>{isSplitActive && myShareCategoryId && myShareCategoryId !== categoryId ? "REMAINDER CATEGORY" : "CATEGORY"}</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {categories
              .filter((c) => cardId === "salary" ? true : !c.salaryOnly)
              .map((c) => {
                const active = categoryId === c.id;
                return (
                  <button key={c.id} onClick={() => setCategoryId(c.id)}
                    style={{ display: "flex", alignItems: "center", gap: 6, minHeight: 38, padding: "8px 13px", borderRadius: 10, border: "1px solid " + (active ? T.accent : T.border), background: active ? T.accentSoft : T.cardElevated, color: active ? T.accent : T.textSecondary, cursor: "pointer", fontSize: 13, fontWeight: active ? 600 : 500 }}>
                    <CategoryIcon icon={c.icon} size={14} color={active ? T.accent : T.textSecondary} /> {c.name}
                  </button>
                );
              })}
          </div>
        </div>
        {/* Note */}
        <div style={{ marginBottom: 18 }}>
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.05em", color: T.textMuted, marginBottom: 8 }}>NOTE (optional)</div>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Merchant or description"
            style={{ width: "100%", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "12px 16px", color: T.text, fontSize: 14, outline: "none" }} />
        </div>
        {/* My Share — only for card transactions */}
        {isCard && (
          <div style={{ marginBottom: 22 }}>
            <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.05em", color: T.textMuted, marginBottom: 4 }}>MY SHARE (optional)</div>
            <div style={{ fontSize: 11, color: T.textMuted, marginBottom: 8 }}>Paid full bill but only owe a portion? Enter your share here.</div>
            <div style={{ display: "flex", alignItems: "center", background: T.cardElevated, borderRadius: 10, padding: "12px 16px", border: "1px solid " + (isMyShareExceeding ? T.danger : myShare ? T.accent : T.border) }}>
              <span style={{ color: T.textMuted, marginRight: 8, fontSize: 20 }}>₹</span>
              <input value={myShare} onChange={(e) => setMyShare(e.target.value.replace(/[^0-9.]/g, ""))} placeholder={"Full: " + (amount || "0")} type="number"
                className="tabular"
                style={{ background: "none", border: "none", outline: "none", color: T.text, fontSize: 20, fontWeight: 600, flex: 1, width: "100%" }} />
              {myShare && parsedMyShare > 0 && parsedAmount > 0 && !isMyShareExceeding && (
                <span className="tabular" style={{ fontSize: 11, color: T.accent, fontWeight: 600, flexShrink: 0 }}>
                  {Math.round((parsedMyShare / parsedAmount) * 100)}% of bill
                </span>
              )}
            </div>
            {isMyShareExceeding && (
              <div className="tabular" style={{ fontSize: 11, color: T.danger, marginTop: 6 }}>
                My share cannot exceed total amount ({fmt(parsedAmount)}).
              </div>
            )}
            {isSplitActive && (
              <div style={{ marginTop: 14 }}>
                <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.05em", color: T.textMuted, marginBottom: 8 }}>MY SHARE CATEGORY (optional)</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                  {categories
                    .filter((c) => !c.salaryOnly)
                    .map((c) => {
                      const active = myShareCategoryId === c.id;
                      return (
                        <button key={c.id} onClick={() => setMyShareCategoryId(active ? "" : c.id)}
                          style={{ display: "flex", alignItems: "center", gap: 6, minHeight: 38, padding: "8px 13px", borderRadius: 10, border: "1px solid " + (active ? T.accent : T.border), background: active ? T.accentSoft : T.cardElevated, color: active ? T.accent : T.textSecondary, cursor: "pointer", fontSize: 13, fontWeight: active ? 600 : 500 }}>
                          <CategoryIcon icon={c.icon} size={14} color={active ? T.accent : T.textSecondary} /> {c.name}
                        </button>
                      );
                    })}
                </div>
                {(() => {
                  const mainCatName = categories.find((c) => c.id === categoryId)?.name || "Main category";
                  const myShareCatName = myShareCategoryId && myShareCategoryId !== categoryId
                    ? categories.find((c) => c.id === myShareCategoryId)?.name
                    : null;
                  const remainder = parsedAmount - parsedMyShare;
                  return (
                    <div className="tabular" style={{ fontSize: 11, color: T.accent, marginTop: 10, background: T.accentSoft, border: "1px solid " + T.accent + "33", padding: "8px 12px", borderRadius: 10 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontWeight: 650 }}><span>Your share · {myShareCatName || mainCatName}</span><span>{fmt(parsedMyShare)}</span></div>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, marginTop: 7, color: T.textSecondary }}><span>{myShareCatName ? "Remainder · " + mainCatName : "Remainder · excluded from budgets"}</span><span>{fmt(remainder)}</span></div>
                      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, borderTop: "1px solid " + T.border, paddingTop: 8, marginTop: 8, color: T.text, fontWeight: 700 }}><span>Full card charge</span><span>{fmt(parsedAmount)}</span></div>
                    </div>
                  );
                })()}
              </div>
            )}
          </div>
        )}
        <button onClick={handleSave} disabled={!canSave}
          style={{ width: "100%", padding: "15px", borderRadius: 10, border: "none", background: canSave ? T.accent : T.cardElevated, color: canSave ? T.bg : T.textMuted, fontSize: 15, fontWeight: 700, cursor: canSave ? "pointer" : "not-allowed" }}>
          {editTxn ? "Save Changes" : "Save Transaction"}
        </button>
        {editTxn && (
          <button onClick={() => { onSave(editTxn, true); onClose(); }}
            style={{ width: "100%", marginTop: 10, padding: "13px", borderRadius: 10, border: "1px solid " + T.danger + "33", background: T.dangerSoft, color: T.danger, fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
            Delete Transaction
          </button>
        )}
      </div>
    </div>
  );
}

// ─── HOME PAGE ────────────────────────────────────────────────────────────────
function HomePage({ transactions, categories, salary, cards, emis = [], onEditTxn, onEditEmi }) {
  const months = getLast6Months(cards);
  const currentMonth = getEffectiveCurrentMonth(cards);
  const calendarMonth = getMonthKey(new Date());
  const [selectedMonth, setSelectedMonth] = useState(calendarMonth);
  const [selectedDay, setSelectedDay] = useState(null);
  const [expandedHomeCat, setExpandedHomeCat] = useState(null);
  const [searching, setSearching] = useState(false);

  // Card categories (exclude salary-only)
  const cardCategories = categories.filter((c) => !c.salaryOnly);
  const cardCategoryIds = new Set(cardCategories.map((c) => c.id));
  const salaryOnlyIds = new Set(categories.filter((c) => c.salaryOnly).map((c) => c.id));

  const emiTxns = getEmiTransactions(emis);
  const expandedTxns = [...expandSplitTransactions(transactions), ...emiTxns];

  const handleRowClick = (t) => {
    if (t.isEmi) {
      const parentEmi = emis.find((e) => e.id === t.emiId);
      if (parentEmi && onEditEmi) onEditEmi(parentEmi);
      return;
    }
    onEditTxn(t.originalTxn || t);
  };

  // All transactions EXCEPT those in salary-only categories, within the salary period
  const getMonthTxns = (mk) => {
    const { start, end } = getSalaryPeriod(mk);
    return expandedTxns.filter((t) => {
      if (typeof t.date !== "string" || salaryOnlyIds.has(t.categoryId)) return false;
      const d = parseLocalDate(t.date);
      return d >= start && d <= end;
    });
  };

  const currentTxns = getMonthTxns(selectedMonth);
  const totalSpent = currentTxns.reduce((s, t) => s + t.amount, 0);

  // Build the mixed-mode transaction set once per render for CATEGORY BUDGETS:
  // salary/non-card txns → calendar month; card/EMI txns → own billing cycle
  const mixedCycleTxns = expandedTxns.filter((t) =>
    !salaryOnlyIds.has(t.categoryId) && getTxnCycleMonth(t, cards) === selectedMonth
  );

  // Budget only from categories with a real positive numeric budget (aligned with CATEGORY BUDGETS)
  const totalBudget = cardCategories.reduce((s, c) => s + (Number(c.budget) > 0 ? Number(c.budget) : 0), 0);
  const budgetedCatIds = new Set(cardCategories.filter((c) => Number(c.budget) > 0).map((c) => c.id));
  const budgetedTxns = mixedCycleTxns.filter((t) => budgetedCatIds.has(t.categoryId));
  const budgetedSpent = budgetedTxns.reduce((s, t) => s + t.amount, 0);
  const budgetedSegments = getCategorySpendSegments(budgetedTxns, cardCategories.filter((cat) => budgetedCatIds.has(cat.id)));
  const budgetBurn = totalBudget > 0 ? Math.round((budgetedSpent / totalBudget) * 100) : 0;

  // Donut — all spend categories except salary-only
  const getDonutData = (mk) => categories
    .filter((c) => !c.salaryOnly)
    .map((c) => ({ name: c.name, color: getChartColor(c.color), value: getMonthTxns(mk).filter((t) => t.categoryId === c.id).reduce((s, t) => s + t.amount, 0) }))
    .filter((d) => d.value > 0);

  // Day tap handler
  const handleDayTap = (dateStr) => {
    const dayTxns = expandedTxns.filter((t) => t.date === dateStr && !salaryOnlyIds.has(t.categoryId));
    if (dayTxns.length > 0) setSelectedDay({ date: dateStr, txns: dayTxns });
  };

  const { start: periodStart, end: periodEnd } = getSalaryPeriod(selectedMonth);
  const periodRangeLabel = `${periodStart.getDate()} ${periodStart.toLocaleString("en-IN", { month: "short" })} – ${periodEnd.getDate()} ${periodEnd.toLocaleString("en-IN", { month: "short" })}`;

  return (
    searching ? <TransactionSearch rows={[...transactions, ...emiTxns]} categories={categories} cards={cards}
      onOpen={handleRowClick} onClose={() => setSearching(false)} /> :
    <div className="app-content home-page">
      {/* Header & Period Selector */}
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <h1 className="page-title">Overview</h1>
          <button className="ins-open" onClick={() => setSearching(true)}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/></svg>
            Search
          </button>
          <div className="tabular" style={{ fontSize: 12, color: T.textSecondary, fontWeight: 500 }}>{getMonthLabel(selectedMonth)} · {periodRangeLabel}</div>
        </div>
        <div className="period-control">
          {months.map((m) => {
            const active = selectedMonth === m;
            return (
              <button key={m} aria-pressed={active} onClick={() => setSelectedMonth(m)}
                className="tabular"
                style={{ flex: 1, minWidth: 44, minHeight: 36, padding: "8px 8px", borderRadius: 8, border: "none", background: active ? T.accent : "transparent", color: active ? T.bg : T.textSecondary, fontSize: 11, cursor: "pointer", fontWeight: active ? 700 : 500, whiteSpace: "nowrap" }}>
                {getMonthLabel(m).split(" ")[0]}
              </button>
            );
          })}
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="home-summary">
        <Card className="metric-card metric-hero">
          <div className="metric-head"><span>Total spends</span><span className="metric-icon"><Icon name="rupee" size={15} /></span></div>
          <div className="tabular metric-value">{fmt(totalSpent)}</div>
          <div className="metric-sub">Salary period · {periodRangeLabel}</div>
        </Card>
        <Card className="metric-card metric-budget">
          <div className="metric-head"><span>Budget used</span><span className="metric-icon"><Icon name="wallet" size={15} /></span></div>
          <div className="tabular metric-value" style={{ color: budgetBurn >= 100 ? T.danger : budgetBurn >= 75 ? T.warning : T.text }}>
            {totalBudget > 0 ? budgetBurn + "%" : "—"}
          </div>
          <ProgressBar value={budgetedSpent} max={totalBudget} segments={budgetedSegments} height={7} />
          <div className="metric-sub tabular">{totalBudget > 0 ? fmt(budgetedSpent) + " of " + fmt(totalBudget) : "No category budgets set"}</div>
        </Card>
      </div>

      <SpendingComparison month={selectedMonth} getRows={getMonthTxns} categories={categories} />
      {/* Bar Chart */}
      <Card className="activity-card" style={{ marginBottom: 12, padding: "18px 17px 15px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <div>
            <div className="chart-heading">Daily spending</div>
            <div style={{ fontSize: 11, color: T.textMuted, marginTop: 2 }}>Select a day to see transactions</div>
          </div>
          <div className="tabular" style={{ fontSize: 18, fontWeight: 800, color: T.accent }}>{fmt(totalSpent)}</div>
        </div>
        {currentTxns.length === 0
          ? <div style={{ textAlign: "center", color: T.textMuted, padding: 32, fontSize: 13 }}>No spends in {getMonthLabel(selectedMonth)}</div>
          : <DailyBarChart transactions={currentTxns} categories={categories} monthKey={selectedMonth} onDayTap={handleDayTap} />
        }
      </Card>

      {/* Donut */}
      <Card className="category-chart" style={{ padding: 18, marginBottom: 16 }}>
        <div className="chart-heading" style={{ marginBottom: 18 }}>Spending by category</div>
        {(() => {
          const data = getDonutData(selectedMonth);
          const total = data.reduce((s, d) => s + d.value, 0);
          return data.length > 0
            ? <DonutChart data={data} total={total} label="spent" />
            : <div style={{ textAlign: "center", color: T.textMuted, padding: 24, fontSize: 13 }}>No spends in {getMonthLabel(selectedMonth)}</div>;
        })()}
      </Card>

      {/* Category Budgets — salary spend uses calendar month, card spend uses
          each card's own billing cycle; combined into one total per category */}
      <div style={{ marginBottom: 16 }}>
        <div className="section-title" style={{ fontSize: 11, fontWeight: 600, color: T.textMuted, marginBottom: 10, letterSpacing: "0.05em", textTransform: "uppercase" }}>Category budgets</div>
        {(() => {
          const categoriesWithSpend = cardCategories.filter((cat) => mixedCycleTxns.some((t) => t.categoryId === cat.id));

          if (categoriesWithSpend.length === 0) {
            return <div style={{ color: T.textMuted, fontSize: 13, padding: "8px 0" }}>No spends recorded this period.</div>;
          }

          return (
            <Card>
              {categoriesWithSpend.map((cat, idx) => {
                const catTxns = mixedCycleTxns.filter((t) => t.categoryId === cat.id);
                const spent = catTxns.reduce((s, t) => s + t.amount, 0);
                const isExpanded = expandedHomeCat === cat.id;
                const isLast = idx === categoriesWithSpend.length - 1;
                return (
                  <div key={cat.id} style={{ borderBottom: isLast ? "none" : "1px solid rgba(255, 255, 255, 0.06)" }}>
                    <div onClick={() => setExpandedHomeCat(isExpanded ? null : cat.id)} style={{ padding: "13px 16px", cursor: "pointer" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: cat.budget > 0 ? 9 : 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <div style={{ width: 32, height: 32, borderRadius: 10, background: T.cardElevated, border: "1px solid " + T.border, display: "flex", alignItems: "center", justifyContent: "center" }}>
                            <CategoryIcon icon={cat.icon} size={15} color={cat.color} />
                          </div>
                          <div style={{ fontSize: 14, fontWeight: 600 }}>{cat.name}</div>
                        </div>
                        <div className="tabular" style={{ fontSize: 13, fontWeight: 600, color: cat.budget > 0 && spent >= cat.budget ? T.danger : cat.budget > 0 && spent >= 0.75 * cat.budget ? T.warning : T.textSecondary }}>
                          {cat.budget > 0 ? `${fmt(spent)} / ${fmt(cat.budget)}` : fmt(spent)}
                        </div>
                      </div>
                      {cat.budget > 0 && <ProgressBar value={spent} max={cat.budget} color={cat.color} height={6} />}
                    </div>
                    {isExpanded && (
                      <div style={{ borderTop: "1px solid rgba(255, 255, 255, 0.06)", background: "rgba(255, 255, 255, 0.02)", padding: "4px 16px 8px" }}>
                        {catTxns.length === 0 ? <div style={{ fontSize: 12, color: T.textMuted, padding: "8px 0" }}>No transactions this period</div>
                          : catTxns.sort((a, b) => parseLocalDate(b.date) - parseLocalDate(a.date)).map((t, tIdx, arr) => {
                              const splitTag = getSplitRowTag(t);
                              return (
                                <div key={t.id} onClick={() => handleRowClick(t)}
                                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 0", borderBottom: tIdx === arr.length - 1 ? "none" : "1px solid rgba(255, 255, 255, 0.06)", cursor: "pointer", gap: 10 }}>
                                  <div style={{ minWidth: 0 }}>
                                    <div style={{ fontSize: 13, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.note || cat.name}</div>
                                    <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
                                      <span className="tabular" style={{ fontSize: 11, color: T.textMuted }}>{t.date}</span>
                                      <span style={{ fontSize: 10, fontWeight: 600, color: t.isEmi ? T.accent : T.textSecondary, background: t.isEmi ? T.accentSoft : T.cardElevated, border: "1px solid " + T.border, padding: "1px 7px", borderRadius: 999 }}>
                                        {t.isEmi ? "EMI" : t.source === "salary" ? "Salary" : "Card"}
                                      </span>
                                      {splitTag && (
                                        <span className="tabular" style={{ fontSize: 10, color: T.accent, background: T.accentSoft, padding: "1px 7px", borderRadius: 999 }}>
                                          {splitTag}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                  <div className="tabular" style={{ fontSize: 14, fontWeight: 600, color: T.text, flexShrink: 0 }}>-{fmt(t.amount)}</div>
                                </div>
                              );
                            })}
                      </div>
                    )}
                  </div>
                );
              })}
            </Card>
          );
        })()}
      </div>

      {/* Recent Transactions */}
      <Card className="recent-list" style={{ padding: 0 }}>
        <div className="section-title" style={{ padding: "18px 17px 12px" }}>Recent transactions</div>
        {(() => {
          const recentTxns = [...transactions, ...emiTxns]
            .filter((t) => !salaryOnlyIds.has(t.categoryId))
            .sort((a, b) => parseLocalDate(b.date) - parseLocalDate(a.date))
            .slice(0, 10);
          return recentTxns.length === 0
            ? <div style={{ color: T.textMuted, fontSize: 13, textAlign: "center", padding: "12px 16px 20px" }}>No transactions yet</div>
            : recentTxns.map((t, idx, arr) => {
                const cat = categories.find((c) => c.id === t.categoryId);
                const splitBadge = getSplitBadgeText(t, categories);
                return (
                  <div key={t.id} onClick={() => handleRowClick(t)}
                    style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", borderBottom: idx === arr.length - 1 ? "none" : "1px solid rgba(255, 255, 255, 0.06)", cursor: "pointer" }}>
                    <div style={{ width: 36, height: 36, borderRadius: 10, background: T.cardElevated, border: "1px solid " + T.border, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <CategoryIcon icon={cat?.icon} size={16} color={cat?.color || T.textSecondary} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.note || cat?.name}</div>
                      <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6, marginTop: 3 }}>
                        <span className="tabular" style={{ fontSize: 11, color: T.textSecondary }}>{t.date}</span>
                        {t.isEmi && (
                          <span style={{ fontSize: 10, fontWeight: 600, color: T.accent, background: T.accentSoft, padding: "1px 7px", borderRadius: 999 }}>EMI</span>
                        )}
                        {cat?.name && <span style={{ fontSize: 11, color: T.textSecondary }}>{cat.name}</span>}
                        {splitBadge && (
                          <span className="tabular" style={{ fontSize: 10, color: T.accent, background: T.accentSoft, padding: "1px 7px", borderRadius: 999 }}>
                            {splitBadge}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="tabular" style={{ fontSize: 14, fontWeight: 700, color: T.text, flexShrink: 0 }}>-{fmt(t.amount)}</div>
                  </div>
                );
              });
        })()}
      </Card>

      {/* Day tap popup */}
      {selectedDay && (
        <div className="sheet-overlay" style={{ position: "fixed", inset: 0, zIndex: 100, display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center" }}>
          <div onClick={() => setSelectedDay(null)} style={{ position: "absolute", inset: 0, background: "rgba(0, 0, 0, 0.65)" }} />
          <div className="slide-up" role="dialog" aria-modal="true" style={{ position: "relative", width: "100%", maxWidth: 540, background: T.card, borderRadius: "20px 20px 0 0", padding: "12px 20px calc(32px + env(safe-area-inset-bottom, 0px))", maxHeight: "65dvh", overflowY: "auto", border: "1px solid " + T.border, borderBottom: "none" }}>
            <div className="sheet-handle" style={{ width: 36, height: 4, borderRadius: 999, background: T.borderStrong, margin: "0 auto 14px" }} />
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 14 }}>
              <div className="tabular" style={{ fontSize: 16, fontWeight: 700 }}>
                {parseLocalDate(selectedDay.date).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
              </div>
              <div className="tabular" style={{ fontSize: 15, fontWeight: 700, color: T.accent, flexShrink: 0 }}>
                {fmt(selectedDay.txns.reduce((s, t) => s + t.amount, 0))}
              </div>
            </div>
            {selectedDay.txns.map((t, idx, arr) => {
              const cat = categories.find((c) => c.id === t.categoryId);
              const splitTag = getSplitRowTag(t);
              return (
                <div key={t.id} onClick={() => { setSelectedDay(null); handleRowClick(t); }}
                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "11px 0", borderBottom: idx === arr.length - 1 ? "none" : "1px solid rgba(255, 255, 255, 0.06)", cursor: "pointer", gap: 10 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 10, background: T.cardElevated, border: "1px solid " + T.border, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <CategoryIcon icon={cat?.icon} size={16} color={cat?.color || T.textSecondary} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.note || cat?.name}</div>
                      <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6, marginTop: 3 }}>
                        {t.isEmi && <span style={{ fontSize: 10, fontWeight: 600, color: T.accent, background: T.accentSoft, padding: "1px 7px", borderRadius: 999 }}>EMI</span>}
                        {cat?.name && <span style={{ fontSize: 11, color: T.textSecondary }}>{cat.name}</span>}
                        {splitTag && <span className="tabular" style={{ fontSize: 10, color: T.accent, background: T.accentSoft, padding: "1px 7px", borderRadius: 999 }}>{splitTag}</span>}
                      </div>
                    </div>
                  </div>
                  <div className="tabular" style={{ fontSize: 15, fontWeight: 700, color: T.text, flexShrink: 0 }}>-{fmt(t.amount)}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── REVIEW QUEUE ────────────────────────────────────────────────────────────
function ReviewQueue({ staging, categories, cards, onConfirm, onDiscard }) {
  const [discarding, setDiscarding] = useState({}); // { [id]: { merchant, amount } }
  const timersRef = useRef({});

  const handleDiscard = (item) => {
    // Each item gets its own independent timer
    setDiscarding((prev) => ({ ...prev, [item.id]: { merchant: item.merchant, amount: item.amount } }));
    timersRef.current[item.id] = setTimeout(() => {
      onDiscard(item.id);
      setDiscarding((prev) => { const next = { ...prev }; delete next[item.id]; return next; });
      delete timersRef.current[item.id];
    }, 5000);
  };

  const handleUndo = (id) => {
    clearTimeout(timersRef.current[id]);
    delete timersRef.current[id];
    setDiscarding((prev) => { const next = { ...prev }; delete next[id]; return next; });
  };

  useEffect(() => {
    return () => { Object.values(timersRef.current).forEach(clearTimeout); };
  }, []);

  const discardingIds = Object.keys(discarding);
  const visibleStaging = staging.filter((s) => !discarding[s.id]);
  if (visibleStaging.length === 0 && discardingIds.length === 0) return null;

  return (
    <div style={{ marginBottom: 20 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <Icon name="inbox" size={14} color={T.warning} />
          <span style={{ fontSize: 11, fontWeight: 600, color: T.warning, letterSpacing: "0.05em", textTransform: "uppercase" }}>INBOX</span>
          <span className="tabular" style={{ fontSize: 11, fontWeight: 600, color: T.warning, background: T.warningSoft, padding: "2px 8px", borderRadius: 999 }}>
            {visibleStaging.length} pending
          </span>
        </div>
      </div>

      {/* One undo bar per discarded item */}
      {discardingIds.map((id) => (
        <div key={id} className="fade-in" style={{ marginBottom: 10, background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 14, padding: "12px 14px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, color: T.textSecondary }}>
              Discarded <span style={{ color: T.text, fontWeight: 600 }}>{discarding[id].merchant}</span>
              <span className="tabular" style={{ color: T.text }}> · {fmt(discarding[id].amount)}</span>
            </div>
            <div style={{ marginTop: 6, height: 3, background: T.border, borderRadius: 999, overflow: "hidden" }}>
              <div style={{ height: "100%", background: T.accent, borderRadius: 999, animation: "undoProgress 5s linear forwards" }} />
            </div>
          </div>
          <button onClick={() => handleUndo(id)}
            style={{ background: T.accentSoft, border: "1px solid " + T.accent + "44", color: T.accent, borderRadius: 10, minHeight: 36, padding: "8px 14px", cursor: "pointer", fontSize: 13, fontWeight: 700, marginLeft: 12, flexShrink: 0 }}>
            Undo
          </button>
        </div>
      ))}

      {visibleStaging.map((item) => (
        <ReviewQueueItem
          key={item.id}
          item={item}
          categories={categories}
          cards={cards}
          onConfirm={onConfirm}
          onDiscard={() => handleDiscard(item)}
        />
      ))}
    </div>
  );
}

// ─── SINGLE REVIEW QUEUE ITEM — each field manages its own independent state ──
function ReviewQueueItem({ item, categories, cards, onConfirm, onDiscard }) {
  const suggestedCat = categories.find((c) => c.name === item.suggestedCategory);

  // Independent state per field — editing one never touches the others
  const [merchant, setMerchant] = useState(item.merchant);
  const [editingMerchant, setEditingMerchant] = useState(false);

  const [categoryId, setCategoryId] = useState(suggestedCat?.id || "");
  const [editingCategory, setEditingCategory] = useState(!suggestedCat);

  const [note, setNote] = useState(item.note || "");

  // Card matching — exact digits first, then bank-name fallback
  let autoMatchedCard = null;
  let matchedByBank = false;
  if (item.type === "card") {
    autoMatchedCard = cards.find((c) => item.cardLast4 && c.last4 === item.cardLast4) || null;
    if (!autoMatchedCard && item.bankHint) {
      const bankMatches = cards.filter((c) => c.name.toLowerCase().includes(item.bankHint));
      if (bankMatches.length === 1) { autoMatchedCard = bankMatches[0]; matchedByBank = true; }
    }
  }
  const [cardId, setCardId] = useState(autoMatchedCard?.id || "");
  const [editingCard, setEditingCard] = useState(!autoMatchedCard || matchedByBank);

  const selectedCard = cards.find((c) => c.id === cardId) || null;
  const canConfirm = !!categoryId;

  return (
    <Card style={{ marginBottom: 10 }}>
      <div style={{ padding: 14 }}>
        {/* Header — merchant + amount */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
          <div style={{ flex: 1, marginRight: 10 }}>
            {editingMerchant ? (
              <input
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
                onBlur={() => setEditingMerchant(false)}
                autoFocus
                placeholder="Merchant name"
                style={{ width: "100%", background: T.cardElevated, border: "1px solid " + T.borderStrong, borderRadius: 10, padding: "6px 10px", color: T.text, fontSize: 14, fontWeight: 700, outline: "none" }}
              />
            ) : (
              <div style={{ fontSize: 15, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                {merchant === "Unknown" || !merchant ? (
                  <span style={{ color: T.warning, display: "inline-flex", alignItems: "center", gap: 5 }}>
                    <Icon name="alert" size={14} color={T.warning} /> Unknown
                  </span>
                ) : merchant}
                <button onClick={() => setEditingMerchant(true)} title="Edit merchant" aria-label="Edit merchant"
                  style={{ background: T.cardElevated, border: "1px solid " + T.border, color: T.textSecondary, cursor: "pointer", width: 32, height: 32, borderRadius: 8, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>
                  <Icon name="pencil" size={13} color={T.textSecondary} />
                </button>
              </div>
            )}
            <div className="tabular" style={{ fontSize: 11, color: T.textSecondary, marginTop: 4, display: "flex", alignItems: "center", gap: 5 }}>
              <span>{item.date} ·</span>
              <Icon name={item.type === "card" ? "creditCard" : "wallet"} size={12} color={T.textSecondary} />
              <span>
                {item.type === "card"
                  ? (selectedCard
                      ? selectedCard.name + (item.cardLast4 ? " ••" + item.cardLast4 : "")
                      : item.cardLast4
                        ? "Unmatched card ••" + item.cardLast4
                        : "Credit Card")
                  : "Bank Account"}
              </span>
            </div>
          </div>
          <div className="tabular" style={{ fontSize: 18, fontWeight: 800, color: T.danger, flexShrink: 0 }}>-{fmt(item.amount)}</div>
        </div>

        {!selectedCard && item.type === "card" && (
          <div style={{ fontSize: 11, color: T.warning, marginBottom: 10, padding: "7px 10px", background: T.warningSoft, border: "1px solid " + T.warning + "33", borderRadius: 10, display: "flex", alignItems: "center", gap: 6 }}>
            <Icon name="alert" size={13} color={T.warning} />
            <span className="tabular">
              {item.cardLast4
                ? "No card in Setup matches last 4 digits \"" + item.cardLast4 + "\""
                : "Card digits weren't in the email"} — pick the correct card below
            </span>
          </div>
        )}

        {/* Category — inline selector */}
        <div style={{ marginBottom: 10 }}>
          {!editingCategory ? (
            <button onClick={() => setEditingCategory(true)}
              style={{ width: "100%", minHeight: 40, display: "flex", alignItems: "center", justifyContent: "space-between", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "9px 12px", cursor: "pointer" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ fontSize: 11, color: T.textSecondary, fontWeight: 600 }}>CATEGORY</span>
                {categoryId ? (
                  (() => {
                    const c = categories.find((cc) => cc.id === categoryId);
                    return c ? (
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: T.text, fontSize: 13, fontWeight: 500 }}>
                        <CategoryIcon icon={c.icon} size={13} color={c.color || T.accent} /> {c.name}
                      </span>
                    ) : null;
                  })()
                ) : (
                  <span style={{ fontSize: 12, color: T.warning, display: "inline-flex", alignItems: "center", gap: 4 }}>
                    <Icon name="alert" size={12} color={T.warning} /> Pick category
                  </span>
                )}
              </div>
              <span style={{ color: T.accent, fontSize: 11, fontWeight: 600 }}>Change</span>
            </button>
          ) : (
            <div>
              <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.04em", color: T.textMuted, marginBottom: 8 }}>CATEGORY</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {categories
                  .filter((c) => item.type === "card" ? !c.salaryOnly : true)
                  .map((c) => {
                    const active = categoryId === c.id;
                    return (
                      <button key={c.id} onClick={() => { setCategoryId(c.id); setEditingCategory(false); }}
                        style={{ display: "flex", alignItems: "center", gap: 5, minHeight: 36, padding: "7px 11px", borderRadius: 10, border: "1px solid " + (active ? T.accent : T.border), background: active ? T.accentSoft : T.cardElevated, color: active ? T.accent : T.textSecondary, cursor: "pointer", fontSize: 12, fontWeight: active ? 600 : 500 }}>
                        <CategoryIcon icon={c.icon} size={13} color={active ? T.accent : T.textSecondary} /> {c.name}
                      </button>
                    );
                  })}
              </div>
            </div>
          )}
        </div>

        {/* Card / Payment Source — inline selector */}
        {item.type === "card" && cards.length > 0 && (
          <div style={{ marginBottom: 10 }}>
            {(selectedCard && !editingCard) ? (
              <button onClick={() => setEditingCard(true)}
                className="tabular"
                style={{ width: "100%", minHeight: 40, display: "flex", alignItems: "center", justifyContent: "space-between", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "9px 12px", cursor: "pointer" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                  <span style={{ fontSize: 11, color: T.textSecondary, fontWeight: 600 }}>CARD</span>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, color: T.text, fontSize: 13, fontWeight: 500 }}>
                    <Icon name="creditCard" size={13} color={selectedCard.color || T.accent} /> {selectedCard.name} ••{selectedCard.last4}
                  </span>
                </div>
                <span style={{ color: T.accent, fontSize: 11, fontWeight: 600 }}>Change</span>
              </button>
            ) : (
              <div>
                <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.04em", color: T.textMuted, marginBottom: 8 }}>CARD</div>
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {cards.map((c) => {
                    const active = cardId === c.id;
                    return (
                      <button key={c.id} onClick={() => { setCardId(c.id); setEditingCard(false); }}
                        className="tabular"
                        style={{ display: "flex", alignItems: "center", gap: 5, minHeight: 36, padding: "7px 11px", borderRadius: 10, border: "1px solid " + (active ? T.accent : T.border), background: active ? T.accentSoft : T.cardElevated, color: active ? T.accent : T.textSecondary, cursor: "pointer", fontSize: 12, fontWeight: active ? 600 : 500 }}>
                        <Icon name="creditCard" size={12} color={active ? T.accent : T.textSecondary} /> {c.name} ••{c.last4}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Note — fully independent */}
        <div style={{ marginBottom: 12 }}>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add a note (optional)..."
            style={{ width: "100%", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "10px 12px", color: T.text, fontSize: 13, outline: "none" }}
          />
        </div>

        {item.rawNote && (
          <div style={{ fontSize: 11, color: T.textSecondary, marginBottom: 12, padding: "8px 10px", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, wordBreak: "break-word", lineHeight: 1.45 }}>
            <span style={{ color: T.accent, fontWeight: 600 }}>Email excerpt:</span> {item.rawNote}
          </div>
        )}

        {/* Actions */}
        <div style={{ display: "flex", gap: 8 }}>
          <button
            onClick={() => {
              if (!canConfirm) { setEditingCategory(true); return; }
              onConfirm({ ...item, categoryId, overrideCardId: cardId || null, merchant, note });
            }}
            disabled={!canConfirm}
            style={{ flex: 1, minHeight: 42, display: "flex", alignItems: "center", justifyContent: "center", gap: 6, background: canConfirm ? T.accent : T.cardElevated, border: canConfirm ? "none" : "1px solid " + T.border, color: canConfirm ? T.bg : T.textMuted, borderRadius: 10, padding: "11px 14px", cursor: canConfirm ? "pointer" : "not-allowed", fontSize: 13, fontWeight: 700 }}>
            <Icon name="check" size={14} color={canConfirm ? T.bg : T.textMuted} /> Confirm
          </button>
          <button onClick={onDiscard}
            style={{ minHeight: 42, display: "flex", alignItems: "center", justifyContent: "center", gap: 5, background: T.cardElevated, border: "1px solid " + T.border, color: T.textSecondary, borderRadius: 10, padding: "11px 14px", cursor: "pointer", fontSize: 13, fontWeight: 500 }}>
            <Icon name="x" size={14} color={T.textSecondary} /> Discard
          </button>
        </div>
      </div>
    </Card>
  );
}


function SalaryPage({ transactions, categories, salary, setSalary, staging = [], cards = [], onConfirmStaging, onDiscardStaging, onEditTxn }) {
  const months = getLast6Months(cards);
  const currentMonth = getEffectiveCurrentMonth(cards);
  const calendarMonth = getMonthKey(new Date());
  const [selectedDate, setSelectedDate] = useState(null);
  const [editingMonth, setEditingMonth] = useState(null);
  const [salaryInput, setSalaryInput] = useState("");
  const [expandedSalaryCat, setExpandedSalaryCat] = useState(null);
  const [selectedSalaryMonth, setSelectedSalaryMonth] = useState(calendarMonth);

  const getMonthTxns = (mk) => {
    const { start, end } = getSalaryPeriod(mk);
    return transactions.filter((t) => { const d = parseLocalDate(t.date); return t.source === "salary" && d >= start && d <= end; });
  };

  const getDonutData = (mk) => {
    const txns = getMonthTxns(mk);
    const spent = txns.reduce((s, t) => s + t.amount, 0);
    const sal = salary[mk] || 0;
    const savings = Math.max(0, sal - spent);
    const catData = categories.map((c) => ({ name: c.name, color: getChartColor(c.color), value: txns.filter((t) => t.categoryId === c.id).reduce((s, t) => s + t.amount, 0) })).filter((d) => d.value > 0);
    if (savings > 0) catData.push({ name: "Savings", color: T.success, value: savings });
    return catData;
  };

  const renderCalendar = (mk) => {
    const { start, end } = getSalaryPeriod(mk);
    const days = [];
    let d = new Date(start);
    while (d <= end) { days.push(new Date(d)); d.setDate(d.getDate() + 1); }
    const firstDow = start.getDay();
    const txnsByDate = {};
    transactions.filter((t) => t.source === "salary").forEach((t) => { if (!txnsByDate[t.date]) txnsByDate[t.date] = []; txnsByDate[t.date].push(t); });
    const todayStr = new Date().toISOString().split("T")[0];
    return (
      <div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2, marginBottom: 8 }}>
          {["S","M","T","W","T","F","S"].map((d, i) => <div key={i} style={{ textAlign: "center", fontSize: 10, color: T.textMuted, padding: "4px 0" }}>{d}</div>)}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7, 1fr)", gap: 2 }}>
          {Array.from({ length: firstDow }).map((_, i) => <div key={"e" + i} />)}
          {days.map((day) => {
            const ds = day.getFullYear() + "-" + String(day.getMonth() + 1).padStart(2, "0") + "-" + String(day.getDate()).padStart(2, "0");
            const hasTxn = txnsByDate[ds]?.length > 0;
            const domCat = hasTxn ? Object.entries(txnsByDate[ds].reduce((acc, t) => { acc[t.categoryId] = (acc[t.categoryId] || 0) + t.amount; return acc; }, {})).sort((a, b) => b[1] - a[1])[0]?.[0] : null;
            const dotColor = categories.find((c) => c.id === domCat)?.color;
            const isToday = ds === todayStr;
            return (
              <div key={ds} onClick={() => hasTxn && setSelectedDate({ date: ds, txns: txnsByDate[ds] })}
                style={{ aspectRatio: "1/1", borderRadius: 10, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, background: isToday ? T.accentSoft : hasTxn ? dotColor + "15" : "transparent", border: "1px solid " + (isToday ? T.accent + "44" : "transparent"), cursor: hasTxn ? "pointer" : "default" }}>
                <div className="tabular" style={{ fontSize: 11, color: isToday ? T.accent : T.text, fontWeight: isToday ? 700 : 400 }}>{day.getDate()}</div>
                {hasTxn && <div style={{ width: 4, height: 4, borderRadius: 999, background: dotColor }} />}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const { start: salStart, end: salEnd } = getSalaryPeriod(selectedSalaryMonth);
  const salPeriodLabel = `${salStart.getDate()} ${salStart.toLocaleString("en-IN", { month: "short" })} – ${salEnd.getDate()} ${salEnd.toLocaleString("en-IN", { month: "short" })}`;

  return (
    <div className="app-content salary-page">
      {/* Header & Period Selector */}
      <div className="page-head" style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <div>
            <h1 className="page-title">Salary</h1>
            <div style={{ fontSize: 12, color: T.textSecondary, marginTop: 2 }}>Salary period tracking</div>
          </div>
          <div className="tabular" style={{ fontSize: 12, color: T.textSecondary, fontWeight: 500 }}>{getMonthLabel(selectedSalaryMonth)} · {salPeriodLabel}</div>
        </div>
        <div className="period-control">
          {months.map((m) => {
            const active = selectedSalaryMonth === m;
            return (
              <button key={m} aria-pressed={active} onClick={() => setSelectedSalaryMonth(m)}
                className="tabular"
                style={{ flex: 1, minWidth: 44, minHeight: 36, padding: "8px 8px", borderRadius: 8, border: "none", background: active ? T.accent : "transparent", color: active ? T.bg : T.textSecondary, fontSize: 11, cursor: "pointer", fontWeight: active ? 700 : 500, whiteSpace: "nowrap" }}>
                {getMonthLabel(m).split(" ")[0]}
              </button>
            );
          })}
        </div>
      </div>

      <div className="review-section">
      <ReviewQueue
        staging={staging}
        categories={categories}
        cards={cards}
        onConfirm={onConfirmStaging}
        onDiscard={onDiscardStaging}
      />
      </div>
      <div className="salary-month">
      <MonthScroller months={months} currentMonth={selectedSalaryMonth} onMonthChange={setSelectedSalaryMonth}
        renderMonth={(mk) => {
          const txns = getMonthTxns(mk);
          const spent = txns.reduce((s, t) => s + t.amount, 0);
          const sal = salary[mk] || 0;
          const { start, end } = getSalaryPeriod(mk);
          const periodLabel = start.getDate() + " " + start.toLocaleString("en-IN", { month: "short" }) + " – " + end.getDate() + " " + end.toLocaleString("en-IN", { month: "short" });
          return (
            <Card className="salary-summary-card" style={{ padding: 18, marginBottom: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
                <div><div className="tabular" style={{ fontSize: 14, fontWeight: 600 }}>{getMonthLabel(mk)}</div><div className="tabular" style={{ fontSize: 11, color: T.textMuted }}>{periodLabel}</div></div>
                {editingMonth === mk ? (
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input value={salaryInput} onChange={(e) => setSalaryInput(e.target.value)} placeholder="Enter salary" type="number"
                      className="tabular"
                      style={{ width: 120, background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "6px 10px", color: T.text, fontSize: 13, outline: "none" }} />
                    <button onClick={() => { setSalary((p) => ({ ...p, [mk]: parseFloat(salaryInput) || 0 })); setEditingMonth(null); }}
                      style={{ background: T.accent, border: "none", color: T.bg, borderRadius: 10, minHeight: 36, padding: "8px 14px", cursor: "pointer", fontSize: 13, fontWeight: 700 }}>Save</button>
                  </div>
                ) : (
                  <div style={{ textAlign: "right" }}>
                    <div className="tabular" style={{ fontSize: 18, fontWeight: 800, color: T.success }}>{fmt(sal)}</div>
                    <button onClick={() => { setEditingMonth(mk); setSalaryInput(sal.toString()); }}
                      style={{ background: "none", border: "none", color: T.accent, cursor: "pointer", fontSize: 12, fontWeight: 600, padding: "4px 2px" }}>Edit</button>
                  </div>
                )}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 16 }}>
                <div style={{ background: T.cardElevated, borderRadius: 10, padding: 12, border: "1px solid " + T.border }}>
                  <div className="tabular" style={{ fontSize: 16, fontWeight: 700, color: T.danger }}>{fmt(spent)}</div>
                  <div style={{ fontSize: 11, color: T.textSecondary, marginTop: 2 }}>Spent</div>
                </div>
                <div style={{ background: T.cardElevated, borderRadius: 10, padding: 12, border: "1px solid " + T.border }}>
                  <div className="tabular" style={{ fontSize: 16, fontWeight: 700, color: T.success }}>{fmt(Math.max(0, sal - spent))}</div>
                  <div style={{ fontSize: 11, color: T.textSecondary, marginTop: 2 }}>Remaining</div>
                </div>
              </div>
              {sal > 0 && <ProgressBar value={spent} max={sal} segments={getCategorySpendSegments(txns, categories)} />}
              <div className="salary-calendar" style={{ marginTop: 16 }}>{renderCalendar(mk)}</div>
            </Card>
          );
        }} />
      </div>
      <Card className="salary-donut" style={{ padding: 18, marginBottom: 16 }}>
        <div className="chart-heading" style={{ marginBottom: 18 }}>Salary breakdown</div>
        {(() => {
          const data = getDonutData(selectedSalaryMonth);
          const total = salary[selectedSalaryMonth] || 0;
          return data.length > 0
            ? <DonutChart data={data} total={total} label="salary" />
            : <div style={{ textAlign: "center", color: T.textMuted, padding: 24, fontSize: 13 }}>No salary spends logged yet</div>;
        })()}
      </Card>

      {/* Category-wise breakdown with expandable transactions */}
      <div className="salary-categories" style={{ marginBottom: 16 }}>
        <div className="section-title" style={{ fontSize: 11, fontWeight: 600, color: T.textMuted, marginBottom: 10, letterSpacing: "0.05em", textTransform: "uppercase" }}>Salary categories</div>
        {(() => {
          const salaryCatTxns = getMonthTxns(selectedSalaryMonth);
          const catsWithSalarySpend = categories.filter((c) => salaryCatTxns.some((t) => t.categoryId === c.id));
          if (catsWithSalarySpend.length === 0) {
            return <div style={{ color: T.textMuted, fontSize: 13, padding: "8px 0" }}>No salary spends recorded in {getMonthLabel(selectedSalaryMonth)}</div>;
          }
          return (
            <Card style={{ overflow: "hidden" }}>
              {catsWithSalarySpend.map((cat, idx) => {
                const catTxns = salaryCatTxns.filter((t) => t.categoryId === cat.id);
                const spent = catTxns.reduce((s, t) => s + t.amount, 0);
                const isExpanded = expandedSalaryCat === cat.id;
                return (
                  <div key={cat.id} style={{ borderTop: idx > 0 ? "1px solid rgba(255, 255, 255, 0.06)" : "none" }}>
                    <div onClick={() => setExpandedSalaryCat(isExpanded ? null : cat.id)} style={{ padding: "13px 16px", cursor: "pointer" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <div style={{ width: 32, height: 32, borderRadius: 10, background: T.cardElevated, border: "1px solid " + T.border, display: "flex", alignItems: "center", justifyContent: "center" }}>
                            <CategoryIcon icon={cat.icon} size={15} color={cat.color || T.accent} />
                          </div>
                          <div>
                            <div style={{ fontSize: 14, fontWeight: 500 }}>{cat.name}</div>
                            <div className="tabular" style={{ fontSize: 11, color: T.textMuted, marginTop: 1 }}>{catTxns.length} {catTxns.length === 1 ? "txn" : "txns"}</div>
                          </div>
                        </div>
                        <div className="tabular" style={{ fontSize: 14, fontWeight: 700, color: T.danger }}>{fmt(spent)}</div>
                      </div>
                    </div>
                    {isExpanded && (
                      <div style={{ borderTop: "1px solid rgba(255, 255, 255, 0.06)", padding: "8px 16px 12px", background: "rgba(255, 255, 255, 0.02)" }}>
                        {catTxns.sort((a, b) => parseLocalDate(b.date) - parseLocalDate(a.date)).map((t, tIdx) => (
                          <div key={t.id} onClick={() => onEditTxn(t)}
                            style={{ display: "flex", justifyContent: "space-between", padding: "9px 0", borderTop: tIdx > 0 ? "1px solid rgba(255, 255, 255, 0.06)" : "none", cursor: "pointer" }}>
                            <div>
                              <div style={{ fontSize: 13 }}>{t.note || cat.name}</div>
                              <div className="tabular" style={{ fontSize: 11, color: T.textMuted }}>{t.date} · tap to edit</div>
                            </div>
                            <div className="tabular" style={{ fontSize: 14, fontWeight: 600, color: T.danger }}>-{fmt(t.amount)}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })}
            </Card>
          );
        })()}
      </div>
      {selectedDate && (
        <div className="sheet-overlay" style={{ position: "fixed", inset: 0, zIndex: 100, display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center" }}>
          <div onClick={() => setSelectedDate(null)} style={{ position: "absolute", inset: 0, background: "rgba(0, 0, 0, 0.65)" }} />
          <div className="slide-up" role="dialog" aria-modal="true" style={{ position: "relative", width: "100%", maxWidth: 540, background: T.card, borderRadius: "20px 20px 0 0", padding: "12px 20px calc(32px + env(safe-area-inset-bottom, 0px))", maxHeight: "65dvh", overflowY: "auto", border: "1px solid " + T.border, borderBottom: "none" }}>
            <div className="sheet-handle" style={{ width: 36, height: 4, borderRadius: 999, background: T.borderStrong, margin: "0 auto 14px" }} />
            <div className="tabular" style={{ fontSize: 16, fontWeight: 700, marginBottom: 14 }}>{parseLocalDate(selectedDate.date).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</div>
            {selectedDate.txns.map((t, tIdx) => {
              const cat = categories.find((c) => c.id === t.categoryId);
              return (
                <div key={t.id} onClick={() => { setSelectedDate(null); onEditTxn(t); }}
                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, padding: "12px 0", borderTop: tIdx > 0 ? "1px solid rgba(255, 255, 255, 0.06)" : "none", cursor: "pointer" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 10, background: T.cardElevated, border: "1px solid " + T.border, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <CategoryIcon icon={cat?.icon} size={17} color={cat?.color || T.accent} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.note || cat?.name}</div>
                      <div style={{ fontSize: 11, color: T.textSecondary }}>{cat?.name} · tap to edit</div>
                    </div>
                  </div>
                  <div className="tabular" style={{ fontSize: 16, fontWeight: 700, color: T.danger, flexShrink: 0 }}>-{fmt(t.amount)}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function AddEmiSheet({ onClose, onSave, cards, categories, initialEmi = null }) {
  const [form, setForm] = useState(initialEmi ? { ...initialEmi } : { name: "", principal: "", annualRate: "", tenure: "", startDate: new Date().toISOString().slice(0, 10), cardId: cards[0]?.id || "", categoryId: "" });
  const [showPreview, setShowPreview] = useState(false);
  const schedule = calculateEmiSchedule(form);
  const baseEmi = schedule.length ? schedule[0].basePayment : 0;

  const save = () => {
    if (!form.name || !Number(form.principal) || !Number(form.tenure) || !form.startDate || !form.cardId || !form.categoryId) return;
    onSave({
      id: initialEmi?.id || "emi" + Date.now(),
      name: form.name.trim(),
      principal: Number(form.principal),
      annualRate: Number(form.annualRate) || 0,
      tenure: parseInt(form.tenure, 10),
      startDate: form.startDate,
      cardId: form.cardId,
      categoryId: form.categoryId,
      createdAt: new Date().toISOString(),
    });
  };

  return (
    <div className="sheet-overlay" style={{ position: "fixed", inset: 0, background: "rgba(0, 0, 0, 0.65)", zIndex: 100, display: "flex", alignItems: "flex-end", justifyContent: "center" }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="slide-up" role="dialog" aria-modal="true" style={{ width: "100%", maxWidth: 540, maxHeight: "92dvh", overflowY: "auto", background: T.card, borderRadius: "20px 20px 0 0", padding: "12px 20px calc(28px + env(safe-area-inset-bottom, 0px))", border: "1px solid " + T.border, borderBottom: "none" }}>
        <div className="sheet-handle" style={{ width: 36, height: 4, borderRadius: 999, background: T.borderStrong, margin: "0 auto 14px" }} />
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 18 }}>
          <div>
            <div style={{ fontSize: 18, fontWeight: 700, letterSpacing: "-0.3px" }}>{initialEmi ? "Edit EMI" : "Add EMI"}</div>
            <div style={{ fontSize: 12, color: T.textSecondary, marginTop: 2 }}>Appears in the selected card bill</div>
          </div>
          <button onClick={onClose} aria-label="Close" style={{ background: T.cardElevated, border: "1px solid " + T.border, color: T.textSecondary, borderRadius: 999, width: 36, height: 36, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Icon name="x" size={16} />
          </button>
        </div>
        {[
          ["EMI / Purchase name", "name", "text", "e.g. Personal Loan"],
          ["Principal amount", "principal", "number", "e.g. 100000"],
          ["Annual interest rate (%)", "annualRate", "number", "e.g. 12"],
          ["Tenure (months)", "tenure", "number", "e.g. 12"],
        ].map(([label, key, type, placeholder]) => (
          <div key={key} style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.04em", color: T.textMuted, textTransform: "uppercase", marginBottom: 6 }}>{label}</div>
            <input value={form[key]} onChange={(e) => setForm((p) => ({ ...p, [key]: e.target.value }))} type={type} placeholder={placeholder} min={0} step="any" className="tabular" style={{ width: "100%", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "11px 12px", color: T.text, fontSize: 14, outline: "none" }} />
          </div>
        ))}
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.04em", color: T.textMuted, textTransform: "uppercase", marginBottom: 6 }}>First EMI date</div>
          <input value={form.startDate} onChange={(e) => setForm((p) => ({ ...p, startDate: e.target.value }))} type="date" className="tabular" style={{ width: "100%", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "11px 12px", color: T.text, fontSize: 14, outline: "none", colorScheme: "dark" }} />
        </div>
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.04em", color: T.textMuted, textTransform: "uppercase", marginBottom: 6 }}>Card</div>
          <select value={form.cardId} onChange={(e) => setForm((p) => ({ ...p, cardId: e.target.value }))} style={{ width: "100%", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "11px 12px", color: T.text, fontSize: 14, outline: "none", colorScheme: "dark" }}>
            <option value="">Select card</option>{cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div style={{ marginBottom: 16 }}>
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.04em", color: T.textMuted, textTransform: "uppercase", marginBottom: 6 }}>Category</div>
          <select value={form.categoryId} onChange={(e) => setForm((p) => ({ ...p, categoryId: e.target.value }))} style={{ width: "100%", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "11px 12px", color: T.text, fontSize: 14, outline: "none", colorScheme: "dark" }}>
            <option value="">Select category</option>{categories.filter((c) => !c.salaryOnly).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        {schedule.length > 0 && (
          <div style={{ background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: 12, marginBottom: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}><span style={{ color: T.textSecondary, fontSize: 12 }}>Base EMI</span><b className="tabular">{fmt(Math.round(baseEmi))}</b></div>
            <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 6 }}><span style={{ color: T.textSecondary, fontSize: 12 }}>1st month interest + GST</span><span className="tabular">{fmt(Math.round(schedule[0].interest + schedule[0].gst))}</span></div>
            <div style={{ display: "flex", justifyContent: "space-between" }}><span style={{ color: T.textSecondary, fontSize: 12 }}>1st month card bill</span><b className="tabular" style={{ color: T.accent }}>{fmt(Math.round(schedule[0].amount))}</b></div>
            <button onClick={() => setShowPreview((v) => !v)} style={{ marginTop: 10, background: "none", border: "none", color: T.accent, padding: 0, cursor: "pointer", fontSize: 12, fontWeight: 600 }}>{showPreview ? "Hide schedule" : "Preview schedule"}</button>
            {showPreview && <div style={{ marginTop: 10, maxHeight: 180, overflowY: "auto" }}>{schedule.map((r) => <div key={r.installment} className="tabular" style={{ display: "flex", justifyContent: "space-between", padding: "5px 0", borderTop: "1px solid " + T.border, fontSize: 11 }}><span>{r.installment}. {r.date}</span><span>{fmt(Math.round(r.amount))} <span style={{ color: T.textMuted }}>(GST {fmt(Math.round(r.gst))})</span></span></div>)}</div>}
          </div>
        )}
        <button onClick={save} disabled={!form.name || !Number(form.principal) || !Number(form.tenure) || !form.startDate || !form.cardId || !form.categoryId} style={{ width: "100%", padding: 14, borderRadius: 10, border: "none", background: form.name && Number(form.principal) && Number(form.tenure) && form.startDate && form.cardId && form.categoryId ? T.accent : T.cardElevated, color: form.name && Number(form.principal) && Number(form.tenure) && form.startDate && form.cardId && form.categoryId ? T.bg : T.textMuted, fontSize: 15, fontWeight: 700, cursor: form.name && Number(form.principal) && Number(form.tenure) && form.startDate && form.cardId && form.categoryId ? "pointer" : "not-allowed" }}>{initialEmi ? "Save Changes" : "Add EMI"}</button>
      </div>
    </div>
  );
}

const CARD_BANK_ALIASES = {
  amex: ["amex", "american express"],
  "american express": ["amex", "american express"],
  hdfc: ["hdfc"],
  icici: ["icici"],
  sbi: ["sbi", "state bank"],
  axis: ["axis"],
  kotak: ["kotak"],
  idfc: ["idfc"],
  indusind: ["indusind"],
  rbl: ["rbl"],
  sc: ["sc", "standard chartered"],
  "standard chartered": ["sc", "standard chartered"],
  citi: ["citi", "citibank"],
  hsbc: ["hsbc"],
  yes: ["yes bank", "yes"],
  au: ["au bank", "au small finance", "au"],
};

const normalizeLast4 = (val) => String(val || "").replace(/\D/g, "").slice(-4);

function cardMatchesBank(card, rawBank) {
  const bank = String(rawBank || "").trim().toLowerCase();
  const cardName = String(card?.name || "").toLowerCase();
  if (!bank || !cardName) return false;
  const aliases = CARD_BANK_ALIASES[bank] || [bank];
  return aliases.some((alias) => cardName.includes(alias));
}

function doesPaymentMatchCard(payment, card, allCards) {
  if (!payment || !card) return false;
  const pLast4 = normalizeLast4(payment.cardLast4);
  const cLast4 = normalizeLast4(card.last4);
  if (pLast4) {
    return Boolean(cLast4 && pLast4 === cLast4);
  }
  if (!payment.bank) return false;
  const bankMatches = allCards.filter((c) => cardMatchesBank(c, payment.bank));
  return bankMatches.length === 1 && bankMatches[0].id === card.id;
}

// ─── CARDS PAGE ───────────────────────────────────────────────────────────────
function CardsPage({ transactions, categories, cards, payments, emis, onAddSpend, onEditTxn, onAddEmi, onEditEmi, onDeleteEmi }) {
  const [expandedCard, setExpandedCard] = useState(null);
  const [expandedCat, setExpandedCat] = useState(null);
  const [selectedCard, setSelectedCard] = useState("all");
  const months = getLast6Months(cards);
  const currentMonth = getEffectiveCurrentMonth(cards);
  const calendarMonth = getMonthKey(new Date());
  const [selectedCatMonth, setSelectedCatMonth] = useState(calendarMonth);
  const pillsScrollRef = useRef(null);
  useEffect(() => {
    if (!pillsScrollRef.current) return;
    const active = pillsScrollRef.current.querySelector("[data-active='true']");
    if (active) active.scrollIntoView({ behavior: "smooth", inline: "center", block: "nearest" });
  }, [selectedCatMonth]);

  const getBillingPeriod = (card, monthKey) => {
    const [y, m] = monthKey.split("-").map(Number);
    const billingDay = Number(card?.billingDate);
    if (Number.isFinite(billingDay) && billingDay > 0) {
      const start = new Date(y, m - 2, billingDay + 1, 0, 0, 0, 0);
      const end = new Date(y, m - 1, billingDay, 23, 59, 59, 999);
      return { start, end };
    }
    const start = new Date(y, m - 1, 1, 0, 0, 0, 0);
    const end = new Date(y, m, 0, 23, 59, 59, 999);
    return { start, end };
  };

  const summary = emiOverview(emis);
  const getCardTxns = (card, monthKey) => {
    const { start, end } = getBillingPeriod(card, monthKey);
    const actual = transactions.filter((t) => { const d = parseLocalDate(t.date); return t.cardId === card.id && d >= start && d <= end; });
    const emiTxns = getEmiTransactions(emis).filter((t) => { const d = parseLocalDate(t.date); return t.cardId === card.id && d >= start && d <= end; });
    return [...actual, ...emiTxns];
  };

  return (
    <div className="app-content cards-page">
      <div className="page-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 14 }}>
        <div style={{ minWidth: 0 }}>
          <h1 className="page-title">Cards</h1>
          <div style={{ fontSize: 12, color: T.textSecondary, marginTop: 2 }}>Utilization & billing cycles</div>
        </div>
        <button onClick={onAddEmi} style={{ display: "inline-flex", alignItems: "center", gap: 5, minHeight: 36, padding: "8px 13px", borderRadius: 10, border: "1px solid " + T.accent + "44", background: T.accentSoft, color: T.accent, fontSize: 12, fontWeight: 700, cursor: "pointer", flexShrink: 0 }}>
          <Icon name="plus" size={13} color={T.accent} /> Add EMI
        </button>
      </div>

      {/* Shared month selector — matches HomePage segmented #222228 control */}
      <div ref={pillsScrollRef} className="period-control cards-month" style={{ marginBottom: 18 }}>
        {months.map((m) => {
          const active = m === selectedCatMonth;
          return (
            <button key={m} data-active={active} aria-pressed={active} onClick={() => setSelectedCatMonth(m)}
              className="tabular"
              style={{ flex: "1 0 auto", minHeight: 36, padding: "8px 12px", borderRadius: 8, border: "none", background: active ? T.accent : "transparent", color: active ? T.bg : T.textSecondary, fontSize: 11, cursor: "pointer", fontWeight: active ? 700 : 500, whiteSpace: "nowrap" }}>
              {getMonthLabel(m)}
            </button>
          );
        })}
      </div>

      {emis.length > 0 && (
        <div className="emi-section" style={{ marginBottom: 20 }}>
          <EmiSummary summary={summary} cards={cards} />
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <div className="section-title">EMI plans</div>
            <div className="tabular" style={{ fontSize: 11, color: T.textMuted }}>{summary.active} active</div>
          </div>
          <Card>
            {summary.plans.map(({ emi, schedule, remaining, principal }, idx) => {
              const paid = schedule.length - remaining.length;
              const next = remaining[0];
              const card = cards.find((c) => c.id === emi.cardId);
              const cat = categories.find((c) => c.id === emi.categoryId);
              const isLast = idx === emis.length - 1;
              return (
                <div key={emi.id} style={{ padding: "13px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, borderBottom: isLast ? "none" : "1px solid rgba(255, 255, 255, 0.06)" }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{emi.name}</div>
                    <div style={{ margin: "7px 0" }}><ProgressBar value={paid} max={schedule.length || 1} color={T.accent} /></div>
                    <div style={{ fontSize: 11, color: T.textSecondary }}>{next
                      ? fmt(Math.round(principal)) + " principal · " + remaining.length + " left · Ends " + shortDate(parseLocalDate(schedule[schedule.length - 1].date))
                      : "Completed"}</div>
                    <div className="tabular" style={{ fontSize: 11, color: T.textMuted, marginTop: 3 }}>{card?.name || "Card"} · {cat?.name || "No category"} · {Math.min(paid, emi.tenure)}/{emi.tenure}</div>
                    {next && <div className="tabular" style={{ fontSize: 11, color: T.accent, marginTop: 3 }}>Next: {fmt(Math.round(next.amount))} · {next.date}</div>}
                  </div>
                  <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                    <button onClick={() => onEditEmi(emi)} aria-label="Edit EMI" style={{ width: 36, height: 36, display: "inline-flex", alignItems: "center", justifyContent: "center", background: T.cardElevated, border: "1px solid " + T.border, color: T.textSecondary, borderRadius: 10, cursor: "pointer" }}>
                      <Icon name="pencil" size={14} color={T.textSecondary} />
                    </button>
                    <button onClick={() => onDeleteEmi(emi)} aria-label="Delete EMI" style={{ width: 36, height: 36, display: "inline-flex", alignItems: "center", justifyContent: "center", background: T.dangerSoft, border: "1px solid " + T.danger + "33", color: T.danger, borderRadius: 10, cursor: "pointer" }}>
                      <Icon name="trash" size={14} color={T.danger} />
                    </button>
                  </div>
                </div>
              );
            })}
          </Card>
        </div>
      )}

      <div className="util-section" style={{ marginBottom: 24 }}>
        <div className="section-title" style={{ fontSize: 11, fontWeight: 600, color: T.textMuted, marginBottom: 12, letterSpacing: "0.05em", textTransform: "uppercase" }}>Card utilization</div>
        {cards.length === 0 && <div style={{ color: T.textMuted, fontSize: 13, padding: "12px 0" }}>No cards added yet. Go to Setup to add your cards.</div>}
        <div className="util-grid">
        {cards.map((card) => {
          const txns = getCardTxns(card, selectedCatMonth);
          const spent = txns.reduce((s, t) => s + t.amount, 0);
          const pct = card.limit > 0 ? Math.round((spent / card.limit) * 100) : 0;
          const isExpanded = expandedCard === card.id;

          // Billing window & card/month-specific payment match
          const { start: payStart, end: payEnd } = getBillingPeriod(card, selectedCatMonth);
          const cycleRange = `${payStart.getDate()} ${payStart.toLocaleString("en-IN", { month: "short" })} – ${payEnd.getDate()} ${payEnd.toLocaleString("en-IN", { month: "short" })}`;
          const cardPayments = (payments || []).filter((p) => {
            if (!doesPaymentMatchCard(p, card, cards) || !p.date) return false;
            const d = parseLocalDate(p.date);
            return !Number.isNaN(d.getTime()) && d >= payStart && d <= payEnd;
          });
          const latestPayment = cardPayments.sort((a, b) => parseLocalDate(b.date) - parseLocalDate(a.date))[0] || null;

          return (
            <Card key={card.id} className="util-card" expanded={isExpanded} style={{ marginBottom: 10, border: "1px solid " + (isExpanded ? T.accent + "66" : T.border) }}>
              <div className="util-summary" onClick={() => setExpandedCard(isExpanded ? null : card.id)} style={{ padding: 18, background: `linear-gradient(135deg, ${/^#[0-9a-f]{6}$/i.test(card.color || "") ? card.color : T.accent}16, transparent 55%)` }}>
                <button onClick={(e) => { e.stopPropagation(); setExpandedCard(isExpanded ? null : card.id); }} aria-expanded={isExpanded}
                  style={{ display: "flex", width: "100%", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 20, background: "none", border: "none", color: T.text, textAlign: "left", cursor: "pointer" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                    <div className="card-heading-icon"><Icon name="creditCard" size={19} color={card.color || T.accent} /></div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 15, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{card.name}</div>
                      <div className="tabular" style={{ fontSize: 11, color: T.textSecondary, marginTop: 4 }}>•••• {card.last4} · {cycleRange}</div>
                    </div>
                  </div>
                  <Icon name="chevronRight" size={18} color={T.textSecondary} style={{ flexShrink: 0, transform: isExpanded ? "rotate(90deg)" : "none" }} />
                </button>
                <div style={{ fontSize: 12, color: T.textSecondary, marginBottom: 6 }}>Billing cycle spend</div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 13 }}>
                  <div className="tabular card-money" style={{ color: pct > 90 ? T.danger : pct > 70 ? T.warning : T.text }}>{fmt(spent)}</div>
                  <button className="card-action" onClick={(e) => { e.stopPropagation(); onAddSpend(card.id); }}><Icon name="plus" size={14} /> Spend</button>
                </div>
                <ProgressBar value={spent} max={card.limit} color={card.color} height={7} />
                <div className="tabular" style={{ display: "flex", justifyContent: "space-between", gap: 8, fontSize: 11, color: T.textSecondary, marginTop: 8 }}>
                  <span>Limit {fmt(card.limit)}</span><span>{pct}% used</span>
                </div>
                {latestPayment && (
                  <div className="payment-line tabular">
                    <Icon name="check" size={13} color={T.success} strokeWidth={2.2} />
                    <span>Payment {Number(latestPayment.amount) > 0 ? fmt(latestPayment.amount) + " · " : ""}{latestPayment.date}</span>
                  </div>
                )}
              </div>
              {isExpanded && (
                <div style={{ borderTop: "1px solid rgba(255, 255, 255, 0.06)", background: "rgba(255, 255, 255, 0.02)", padding: "0 16px 10px" }}>
                  <div style={{ paddingTop: 12 }}>
                    <div className="tabular" style={{ fontSize: 10, fontWeight: 600, letterSpacing: "0.05em", color: T.textMuted, marginBottom: 4 }}>{getMonthLabel(selectedCatMonth).toUpperCase()} TRANSACTIONS</div>
                    {txns.length === 0
                      ? <div style={{ fontSize: 12, color: T.textMuted, padding: "8px 0" }}>No transactions</div>
                      : txns.sort((a, b) => parseLocalDate(b.date) - parseLocalDate(a.date)).map((t, idx, arr) => {
                          const cat = categories.find((c) => c.id === t.categoryId);
                          const splitBadge = getSplitBadgeText(t, categories);
                          return (
                            <div key={t.id} onClick={() => t.isEmi ? onEditEmi(emis.find((e) => e.id === t.emiId)) : onEditTxn(t.originalTxn || t)}
                              style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 0", borderBottom: idx === arr.length - 1 ? "none" : "1px solid rgba(255, 255, 255, 0.06)", cursor: "pointer", gap: 10 }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                                <div style={{ width: 32, height: 32, borderRadius: 10, background: T.cardElevated, border: "1px solid " + T.border, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                                  <CategoryIcon icon={cat?.icon} size={14} color={cat?.color || T.textSecondary} />
                                </div>
                                <div style={{ minWidth: 0 }}>
                                  <div style={{ fontSize: 13, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.note || cat?.name}</div>
                                  <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6, marginTop: 3 }}>
                                    <span className="tabular" style={{ fontSize: 11, color: T.textSecondary }}>{t.date}</span>
                                    {t.isEmi && <span style={{ fontSize: 10, fontWeight: 600, color: T.accent, background: T.accentSoft, padding: "1px 7px", borderRadius: 999 }}>EMI</span>}
                                    {splitBadge && <span className="tabular" style={{ fontSize: 10, color: T.accent, background: T.accentSoft, padding: "1px 7px", borderRadius: 999 }}>{splitBadge}</span>}
                                  </div>
                                </div>
                              </div>
                              <div className="tabular" style={{ fontSize: 14, fontWeight: 600, color: T.text, flexShrink: 0 }}>-{fmt(t.amount)}</div>
                            </div>
                          );
                        })}
                  </div>
                </div>
              )}
            </Card>
          );
        })}
        </div>
      </div>

      <div style={{ marginBottom: 24 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div className="section-title" style={{ fontSize: 11, fontWeight: 600, color: T.textMuted, letterSpacing: "0.05em", textTransform: "uppercase" }}>Category budgets</div>
        </div>
        {(() => {
          // Card-only transactions for selected month using billing cycle
          const monthCardTxns = [
            ...expandSplitTransactions(
              transactions.filter((t) => t.source === "card" && getTxnCycleMonth(t, cards) === selectedCatMonth)
            ),
            ...getEmiTransactions(emis).filter((t) => getTxnCycleMonth(t, cards) === selectedCatMonth),
          ];
          const catsWithSpend = categories.filter((c) =>
            !c.salaryOnly && monthCardTxns.some((t) => t.categoryId === c.id)
          );
          if (catsWithSpend.length === 0) {
            return <div style={{ color: T.textMuted, fontSize: 13, padding: "8px 0" }}>No card spends in {getMonthLabel(selectedCatMonth)}</div>;
          }
          return (
            <Card>
              {catsWithSpend.map((cat, idx) => {
                const txns = monthCardTxns.filter((t) => t.categoryId === cat.id);
                const spent = txns.reduce((s, t) => s + t.amount, 0);
                const isExpanded = expandedCat === cat.id;
                const isLast = idx === catsWithSpend.length - 1;
                return (
                  <div key={cat.id} style={{ borderBottom: isLast ? "none" : "1px solid rgba(255, 255, 255, 0.06)" }}>
                    <div onClick={() => setExpandedCat(isExpanded ? null : cat.id)} style={{ padding: "13px 16px", cursor: "pointer" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: cat.budget > 0 ? 9 : 0 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <div style={{ width: 32, height: 32, borderRadius: 10, background: T.cardElevated, border: "1px solid " + T.border, display: "flex", alignItems: "center", justifyContent: "center" }}>
                            <CategoryIcon icon={cat.icon} size={15} color={cat.color} />
                          </div>
                          <div style={{ fontSize: 14, fontWeight: 600 }}>{cat.name}</div>
                        </div>
                        <div className="tabular" style={{ fontSize: 13, fontWeight: 600, color: cat.budget > 0 && spent >= cat.budget ? T.danger : cat.budget > 0 && spent >= 0.75 * cat.budget ? T.warning : T.textSecondary }}>
                          {cat.budget > 0 ? `${fmt(spent)} / ${fmt(cat.budget)}` : fmt(spent)}
                        </div>
                      </div>
                      {cat.budget > 0 && <ProgressBar value={spent} max={cat.budget} color={cat.color} height={6} />}
                    </div>
                    {isExpanded && (
                      <div style={{ borderTop: "1px solid rgba(255, 255, 255, 0.06)", background: "rgba(255, 255, 255, 0.02)", padding: "4px 16px 8px" }}>
                        {txns.length === 0
                          ? <div style={{ fontSize: 12, color: T.textMuted, padding: "8px 0" }}>No card transactions</div>
                          : txns.sort((a, b) => parseLocalDate(b.date) - parseLocalDate(a.date)).map((t, tIdx, arr) => {
                              const c = cards.find((cd) => cd.id === t.cardId);
                              const splitTag = getSplitRowTag(t);
                              return (
                                <div key={t.id} onClick={() => t.isEmi ? onEditEmi(emis.find((e) => e.id === t.emiId)) : onEditTxn(t.originalTxn || t)}
                                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "9px 0", borderBottom: tIdx === arr.length - 1 ? "none" : "1px solid rgba(255, 255, 255, 0.06)", cursor: "pointer", gap: 10 }}>
                                  <div style={{ minWidth: 0 }}>
                                    <div style={{ fontSize: 13, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.note || cat.name}</div>
                                    <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 6, marginTop: 4 }}>
                                      <span className="tabular" style={{ fontSize: 11, color: T.textMuted }}>{t.date}</span>
                                      {c && <span style={{ fontSize: 11, color: T.textSecondary }}>{c.name}</span>}
                                      {t.isEmi && <span style={{ fontSize: 10, fontWeight: 600, color: T.accent, background: T.accentSoft, padding: "1px 7px", borderRadius: 999 }}>EMI</span>}
                                      {splitTag && <span className="tabular" style={{ fontSize: 10, color: T.accent, background: T.accentSoft, padding: "1px 7px", borderRadius: 999 }}>{splitTag}</span>}
                                    </div>
                                  </div>
                                  <div className="tabular" style={{ fontSize: 14, fontWeight: 600, color: T.text, flexShrink: 0 }}>-{fmt(t.amount)}</div>
                                </div>
                              );
                            })}
                      </div>
                    )}
                  </div>
                );
              })}
            </Card>
          );
        })()}
      </div>

      <div>
        <div className="section-title" style={{ fontSize: 11, fontWeight: 600, color: T.textMuted, marginBottom: 12, letterSpacing: "0.05em", textTransform: "uppercase" }}>Card-wise spend breakdown</div>
        <select value={selectedCard} onChange={(e) => setSelectedCard(e.target.value)}
          style={{ width: "100%", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "12px 16px", color: T.text, fontSize: 14, outline: "none", marginBottom: 14, colorScheme: "dark" }}>
          <option value="all">All Cards</option>
          {cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <MonthScroller months={months} currentMonth={calendarMonth}
          renderMonth={(mk) => {
            const rawFiltered = selectedCard === "all"
              ? [...transactions.filter((t) => t.source === "card" && getTxnCycleMonth(t, cards) === mk), ...getEmiTransactions(emis).filter((t) => getTxnCycleMonth(t, cards) === mk)]
              : (() => { const card = cards.find((c) => c.id === selectedCard); return card ? getCardTxns(card, mk) : []; })();
            const filtered = expandSplitTransactions(rawFiltered);
            const total = filtered.reduce((s, t) => s + t.amount, 0);
            const catRows = categories
              .map((cat) => ({ cat, spent: filtered.filter((t) => t.categoryId === cat.id).reduce((s, t) => s + t.amount, 0) }))
              .filter((r) => r.spent > 0);
            return (
              <Card style={{ padding: 0 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "13px 16px", borderBottom: catRows.length > 0 ? "1px solid rgba(255, 255, 255, 0.06)" : "none" }}>
                  <div className="tabular" style={{ fontSize: 12, fontWeight: 600, color: T.textSecondary }}>{getMonthLabel(mk)}</div>
                  {total > 0 && <div className="tabular" style={{ fontSize: 13, fontWeight: 700, color: T.accent }}>{fmt(total)}</div>}
                </div>
                {filtered.length === 0 && <div style={{ color: T.textMuted, fontSize: 12, padding: "14px 16px" }}>No transactions</div>}
                {catRows.map(({ cat, spent }, idx) => {
                  const sharePct = total > 0 ? Math.round((spent / total) * 100) : 0;
                  const isLast = idx === catRows.length - 1;
                  return (
                    <div key={cat.id} style={{ padding: "12px 16px", borderBottom: isLast ? "none" : "1px solid rgba(255, 255, 255, 0.06)" }}>
                      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 7 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, fontWeight: 500 }}>
                          <CategoryIcon icon={cat.icon} size={14} color={cat.color} />
                          <span>{cat.name}</span>
                        </div>
                        <div className="tabular" style={{ fontSize: 12, color: T.textSecondary }}>
                          <span style={{ color: T.textMuted, marginRight: 8 }}>{sharePct}%</span>
                          <span style={{ fontWeight: 600, color: T.text }}>{fmt(spent)}</span>
                        </div>
                      </div>
                      <ProgressBar value={spent} max={total} color={cat.color} height={6} />
                    </div>
                  );
                })}
              </Card>
            );
          }} />
      </div>
    </div>
  );
}

// ─── SETUP PAGE ───────────────────────────────────────────────────────────────
function SetupPage({ categories, setCategories, cards, setCards, onSignOut, user }) {
  const [editCat, setEditCat] = useState(null);
  const [editCard, setEditCard] = useState(null);
  const [newCat, setNewCat] = useState({ name: "", color: "#F59E0B", icon: "tag", budget: "" });
  const [newCard, setNewCard] = useState({ name: "", last4: "", limit: "", billingDate: "", color: "#F59E0B" });
  const [showAddCat, setShowAddCat] = useState(false);
  const [showAddCard, setShowAddCard] = useState(false);

  return (
    <div className="app-content settings-page">
      <div className="page-head" style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 24 }}>
        <div style={{ minWidth: 0 }}>
          <h1 className="page-title" style={{ marginBottom: 4 }}>Setup</h1>
          <div style={{ fontSize: 12, color: T.textSecondary }}>Categories & cards</div>
        </div>
        <div style={{ textAlign: "right", flexShrink: 0 }}>
          <div style={{ fontSize: 11, color: T.textSecondary, marginBottom: 6, maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{user?.email}</div>
          <button onClick={onSignOut} style={{ background: T.cardElevated, border: "1px solid " + T.border, color: T.textSecondary, borderRadius: 10, minHeight: 36, padding: "8px 14px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>Sign out</button>
        </div>
      </div>

      <div style={{ marginBottom: 28 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <div className="section-title" style={{ fontSize: 11, fontWeight: 600, color: T.textMuted, letterSpacing: "0.05em", textTransform: "uppercase" }}>Categories</div>
          <button onClick={() => setShowAddCat(true)} style={{ display: "inline-flex", alignItems: "center", gap: 4, background: T.accentSoft, border: "1px solid " + T.accent + "44", color: T.accent, borderRadius: 10, minHeight: 36, padding: "8px 13px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>
            <Icon name="plus" size={13} color={T.accent} /> Add
          </button>
        </div>
        {categories.length === 0 ? (
          <div style={{ color: T.textMuted, fontSize: 13, padding: "8px 0" }}>No categories yet.</div>
        ) : (
          <Card style={{ overflow: "hidden", marginBottom: showAddCat ? 10 : 0 }}>
            {categories.map((cat, idx) => (
              <div key={cat.id} style={{ padding: "13px 16px", borderTop: idx > 0 ? "1px solid rgba(255, 255, 255, 0.06)" : "none" }}>
                {editCat?.id === cat.id ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <div style={{ display: "flex", gap: 8 }}>
                      <div style={{ width: 42, flexShrink: 0, background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center" }}>
                        <CategoryIcon icon={editCat.icon} size={18} color={editCat.color || T.accent} />
                      </div>
                      <input value={editCat.name} onChange={(e) => setEditCat((p) => ({ ...p, name: e.target.value }))} placeholder="Name" style={{ flex: 1, minWidth: 0, background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "9px 12px", color: T.text, fontSize: 14, outline: "none" }} />
                      <input value={editCat.budget} onChange={(e) => setEditCat((p) => ({ ...p, budget: e.target.value }))} placeholder="Budget" type="number" className="tabular" style={{ width: 88, flexShrink: 0, background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "9px 10px", color: T.text, fontSize: 14, outline: "none" }} />
                    </div>
                    <ColorPicker value={editCat.color} onChange={(c) => setEditCat((p) => ({ ...p, color: c }))} />
                    {/* Salary Only Toggle */}
                    <div onClick={() => setEditCat((p) => ({ ...p, salaryOnly: !p.salaryOnly }))}
                      style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "10px 12px", background: T.cardElevated, borderRadius: 10, border: "1px solid " + (editCat.salaryOnly ? T.success + "55" : T.border), cursor: "pointer" }}>
                      <div>
                        <div style={{ fontSize: 13, fontWeight: 500, color: editCat.salaryOnly ? T.success : T.text }}>Salary only</div>
                        <div style={{ fontSize: 11, color: T.textSecondary, marginTop: 2 }}>Only appears in Salary page, not Cards</div>
                      </div>
                      <div style={{ width: 40, height: 22, borderRadius: 999, background: editCat.salaryOnly ? T.success : T.borderStrong, position: "relative", transition: "background 0.2s", flexShrink: 0 }}>
                        <div style={{ position: "absolute", top: 3, left: editCat.salaryOnly ? 21 : 3, width: 16, height: 16, borderRadius: 999, background: T.white, transition: "left 0.2s" }} />
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button onClick={() => { setCategories((p) => p.map((c) => c.id === editCat.id ? { ...editCat, budget: parseFloat(editCat.budget) || 0 } : c)); setEditCat(null); }}
                        style={{ flex: 1, minHeight: 40, background: T.accent, border: "none", color: T.bg, borderRadius: 10, padding: "10px", cursor: "pointer", fontSize: 13, fontWeight: 700 }}>Save</button>
                      <button onClick={() => setEditCat(null)} style={{ minHeight: 40, background: T.cardElevated, border: "1px solid " + T.border, color: T.textSecondary, borderRadius: 10, padding: "10px 16px", cursor: "pointer", fontSize: 13 }}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 10, background: T.cardElevated, border: "1px solid " + T.border, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <CategoryIcon icon={cat.icon} size={16} color={cat.color || T.accent} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                        <div style={{ fontSize: 14, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cat.name}</div>
                        {cat.salaryOnly && <div style={{ fontSize: 9, fontWeight: 700, color: T.success, background: T.successSoft, padding: "2px 7px", borderRadius: 999, flexShrink: 0 }}>SALARY</div>}
                      </div>
                      <div className="tabular" style={{ fontSize: 11, color: T.textSecondary, marginTop: 2 }}>Budget: {fmt(cat.budget || 0)}/mo</div>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                      <button onClick={() => setEditCat({ ...cat, budget: cat.budget?.toString() || "" })} aria-label={"Edit " + cat.name}
                        style={{ width: 36, height: 36, display: "flex", alignItems: "center", justifyContent: "center", background: T.cardElevated, border: "1px solid " + T.border, color: T.textSecondary, borderRadius: 10, cursor: "pointer" }}>
                        <Icon name="pencil" size={14} color={T.textSecondary} />
                      </button>
                      <button onClick={() => setCategories((p) => p.filter((c) => c.id !== cat.id))} aria-label={"Delete " + cat.name}
                        style={{ width: 36, height: 36, display: "flex", alignItems: "center", justifyContent: "center", background: T.cardElevated, border: "1px solid " + T.border, color: T.danger, borderRadius: 10, cursor: "pointer" }}>
                        <Icon name="trash" size={14} color={T.danger} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </Card>
        )}
        {showAddCat && (
          <Card style={{ padding: 14, border: "1px solid " + T.accent + "44" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ fontSize: 12, color: T.accent, fontWeight: 600 }}>New Category</div>
              <div style={{ display: "flex", gap: 8 }}>
                <div style={{ width: 42, flexShrink: 0, background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, display: "flex", alignItems: "center", justifyContent: "center" }}>
                  <CategoryIcon icon={newCat.icon} size={18} color={newCat.color} />
                </div>
                <input value={newCat.name} onChange={(e) => setNewCat((p) => ({ ...p, name: e.target.value }))} placeholder="Category name" style={{ flex: 1, minWidth: 0, background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "9px 12px", color: T.text, fontSize: 14, outline: "none" }} />
                <input value={newCat.budget} onChange={(e) => setNewCat((p) => ({ ...p, budget: e.target.value }))} placeholder="₹ Budget" type="number" className="tabular" style={{ width: 88, flexShrink: 0, background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "9px 10px", color: T.text, fontSize: 14, outline: "none" }} />
              </div>
              <ColorPicker value={newCat.color} onChange={(c) => setNewCat((p) => ({ ...p, color: c }))} />
              {/* Salary Only Toggle */}
              <div onClick={() => setNewCat((p) => ({ ...p, salaryOnly: !p.salaryOnly }))}
                style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "10px 12px", background: T.cardElevated, borderRadius: 10, border: "1px solid " + (newCat.salaryOnly ? T.success + "55" : T.border), cursor: "pointer" }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 500, color: newCat.salaryOnly ? T.success : T.text }}>Salary only</div>
                  <div style={{ fontSize: 11, color: T.textSecondary, marginTop: 2 }}>Only appears in Salary page, not Cards</div>
                </div>
                <div style={{ width: 40, height: 22, borderRadius: 999, background: newCat.salaryOnly ? T.success : T.borderStrong, position: "relative", transition: "background 0.2s", flexShrink: 0 }}>
                  <div style={{ position: "absolute", top: 3, left: newCat.salaryOnly ? 21 : 3, width: 16, height: 16, borderRadius: 999, background: T.white, transition: "left 0.2s" }} />
                </div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => { if (!newCat.name) return; setCategories((p) => [...p, { ...newCat, id: "c" + Date.now(), budget: parseFloat(newCat.budget) || 0 }]); setNewCat({ name: "", color: "#F59E0B", icon: "tag", budget: "" }); setShowAddCat(false); }}
                  style={{ flex: 1, minHeight: 40, background: T.accent, border: "none", color: T.bg, borderRadius: 10, padding: "10px", cursor: "pointer", fontSize: 13, fontWeight: 700 }}>Add Category</button>
                <button onClick={() => setShowAddCat(false)} style={{ minHeight: 40, background: T.cardElevated, border: "1px solid " + T.border, color: T.textSecondary, borderRadius: 10, padding: "10px 16px", cursor: "pointer", fontSize: 13 }}>Cancel</button>
              </div>
            </div>
          </Card>
        )}
      </div>

      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <div className="section-title">Credit cards</div>
          <button onClick={() => setShowAddCard(true)} style={{ display: "inline-flex", alignItems: "center", gap: 4, background: T.accentSoft, border: "1px solid " + T.accent + "44", color: T.accent, borderRadius: 10, minHeight: 36, padding: "8px 13px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>
            <Icon name="plus" size={13} color={T.accent} /> Add
          </button>
        </div>
        {cards.length === 0 ? (
          <div style={{ color: T.textMuted, fontSize: 13, padding: "8px 0" }}>No credit cards added yet.</div>
        ) : (
          <Card style={{ overflow: "hidden", marginBottom: showAddCard ? 10 : 0 }}>
            {cards.map((card, idx) => (
              <div key={card.id} style={{ padding: "13px 16px", borderTop: idx > 0 ? "1px solid rgba(255, 255, 255, 0.06)" : "none" }}>
                {editCard?.id === card.id ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    <input value={editCard.name} onChange={(e) => setEditCard((p) => ({ ...p, name: e.target.value }))} placeholder="Card name (e.g. HDFC Regalia)" style={{ background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "8px 12px", color: T.text, fontSize: 14, outline: "none" }} />
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                      <div>
                        <div style={{ fontSize: 10, color: T.textMuted, marginBottom: 4 }}>LAST 4 DIGITS</div>
                        <input value={editCard.last4} onChange={(e) => setEditCard((p) => ({ ...p, last4: e.target.value }))} placeholder="e.g. 4521" maxLength={4} className="tabular" style={{ width: "100%", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "8px 10px", color: T.text, fontSize: 14, outline: "none" }} />
                      </div>
                      <div>
                        <div style={{ fontSize: 10, color: T.textMuted, marginBottom: 4 }}>CARD LIMIT (₹)</div>
                        <input value={editCard.limit} onChange={(e) => setEditCard((p) => ({ ...p, limit: e.target.value }))} placeholder="e.g. 200000" type="number" className="tabular" style={{ width: "100%", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "8px 10px", color: T.text, fontSize: 14, outline: "none" }} />
                      </div>
                    </div>
                    <div>
                      <div style={{ fontSize: 10, color: T.textMuted, marginBottom: 4 }}>BILLING DATE (day of month your statement generates)</div>
                      <input value={editCard.billingDate} onChange={(e) => setEditCard((p) => ({ ...p, billingDate: e.target.value }))} placeholder="e.g. 15 (means bill generates on 15th)" type="number" min={1} max={31} className="tabular"
                        style={{ width: "100%", background: T.cardElevated, border: "1px solid " + T.accent + "44", borderRadius: 10, padding: "10px 12px", color: T.text, fontSize: 14, outline: "none" }} />
                      {editCard.billingDate && <div className="tabular" style={{ fontSize: 10, color: T.accent, marginTop: 4 }}>Cycle: {parseInt(editCard.billingDate) + 1}th prev month → {editCard.billingDate}th this month</div>}
                    </div>
                    <ColorPicker value={editCard.color} onChange={(c) => setEditCard((p) => ({ ...p, color: c }))} swatchSize={28} />
                    <div style={{ display: "flex", gap: 8 }}>
                      <button onClick={() => { setCards((p) => p.map((c) => c.id === editCard.id ? { ...editCard, limit: parseFloat(editCard.limit) || 0, billingDate: parseInt(editCard.billingDate) || 1 } : c)); setEditCard(null); }}
                        style={{ flex: 1, background: T.accent, border: "none", color: T.bg, borderRadius: 10, padding: "10px", cursor: "pointer", fontSize: 13, fontWeight: 700 }}>Save</button>
                      <button onClick={() => setEditCard(null)} style={{ background: T.cardElevated, border: "1px solid " + T.border, color: T.textSecondary, borderRadius: 10, padding: "10px 16px", cursor: "pointer", fontSize: 13 }}>Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 10, background: T.cardElevated, border: "1px solid " + T.border, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <Icon name="creditCard" size={16} color={card.color || T.accent} />
                    </div>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{card.name}</div>
                      <div className="tabular" style={{ fontSize: 11, color: T.textSecondary, marginTop: 2 }}>•••• {card.last4} · Limit: {fmt(card.limit)} · Bills {card.billingDate}th</div>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                      <button onClick={() => setEditCard({ ...card, limit: card.limit?.toString(), billingDate: card.billingDate?.toString() })} aria-label={"Edit " + card.name}
                        style={{ width: 36, height: 36, display: "flex", alignItems: "center", justifyContent: "center", background: T.cardElevated, border: "1px solid " + T.border, color: T.textSecondary, borderRadius: 10, cursor: "pointer" }}>
                        <Icon name="pencil" size={14} color={T.textSecondary} />
                      </button>
                      <button onClick={() => setCards((p) => p.filter((c) => c.id !== card.id))} aria-label={"Delete " + card.name}
                        style={{ width: 36, height: 36, display: "flex", alignItems: "center", justifyContent: "center", background: T.cardElevated, border: "1px solid " + T.border, color: T.danger, borderRadius: 10, cursor: "pointer" }}>
                        <Icon name="trash" size={14} color={T.danger} />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}
          </Card>
        )}
        {showAddCard && (
          <Card style={{ padding: 14, border: "1px solid " + T.accent + "44" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ fontSize: 12, color: T.accent, fontWeight: 600 }}>New Card</div>
              <input value={newCard.name} onChange={(e) => setNewCard((p) => ({ ...p, name: e.target.value }))} placeholder="Card name (e.g. HDFC Regalia)" style={{ background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "8px 12px", color: T.text, fontSize: 14, outline: "none" }} />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <div>
                  <div style={{ fontSize: 10, color: T.textMuted, marginBottom: 4 }}>LAST 4 DIGITS</div>
                  <input value={newCard.last4} onChange={(e) => setNewCard((p) => ({ ...p, last4: e.target.value }))} placeholder="e.g. 4521" maxLength={4} className="tabular" style={{ width: "100%", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "8px 10px", color: T.text, fontSize: 14, outline: "none" }} />
                </div>
                <div>
                  <div style={{ fontSize: 10, color: T.textMuted, marginBottom: 4 }}>CARD LIMIT (₹)</div>
                  <input value={newCard.limit} onChange={(e) => setNewCard((p) => ({ ...p, limit: e.target.value }))} placeholder="e.g. 200000" type="number" className="tabular" style={{ width: "100%", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: "8px 10px", color: T.text, fontSize: 14, outline: "none" }} />
                </div>
              </div>
              <div>
                <div style={{ fontSize: 10, color: T.textMuted, marginBottom: 4 }}>BILLING DATE (day of month your statement generates)</div>
                <input value={newCard.billingDate} onChange={(e) => setNewCard((p) => ({ ...p, billingDate: e.target.value }))} placeholder="e.g. 15 (statement on 15th every month)" type="number" min={1} max={31} className="tabular"
                  style={{ width: "100%", background: T.cardElevated, border: "1px solid " + T.accent + "44", borderRadius: 10, padding: "10px 12px", color: T.text, fontSize: 14, outline: "none" }} />
                {newCard.billingDate && <div className="tabular" style={{ fontSize: 10, color: T.accent, marginTop: 4 }}>Cycle: {parseInt(newCard.billingDate) + 1}th prev month → {newCard.billingDate}th this month</div>}
              </div>
              <ColorPicker value={newCard.color} onChange={(c) => setNewCard((p) => ({ ...p, color: c }))} swatchSize={28} />
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => { if (!newCard.name) return; setCards((p) => [...p, { ...newCard, id: "card" + Date.now(), limit: parseFloat(newCard.limit) || 0, billingDate: parseInt(newCard.billingDate) || 1 }]); setNewCard({ name: "", last4: "", limit: "", billingDate: "", color: "#F59E0B" }); setShowAddCard(false); }}
                  style={{ flex: 1, background: T.accent, border: "none", color: T.bg, borderRadius: 10, padding: "10px", cursor: "pointer", fontSize: 13, fontWeight: 700 }}>Add Card</button>
                <button onClick={() => setShowAddCard(false)} style={{ background: T.cardElevated, border: "1px solid " + T.border, color: T.textSecondary, borderRadius: 10, padding: "10px 16px", cursor: "pointer", fontSize: 13 }}>Cancel</button>
              </div>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}

// ─── LOGIN SCREEN ─────────────────────────────────────────────────────────────
function LoginScreen({ onLogin, loading }) {
  return (
    <div className="auth-screen" style={{ height: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: T.bg, padding: 32, gap: 24, margin: "0 auto" }}>
      <div style={{ textAlign: "center" }}>
        <div className="brand-mark" style={{ width: 66, height: 66, borderRadius: 20, margin: "0 auto 20px" }}>
          <Icon name="rupee" size={32} color={T.bg} />
        </div>
        <h1 style={{ fontSize: 26, fontWeight: 800, color: T.text, marginBottom: 8 }}>Spends Tracker</h1>
        <p style={{ fontSize: 14, color: T.textSecondary, lineHeight: 1.6 }}>Your personal finance dashboard.<br />All data synced across devices.</p>
      </div>
      <button onClick={onLogin} disabled={loading}
        style={{ display: "flex", alignItems: "center", gap: 12, background: T.card, border: "1px solid " + T.borderStrong, borderRadius: 14, padding: "14px 24px", cursor: loading ? "not-allowed" : "pointer", color: T.text, fontSize: 15, fontWeight: 600, opacity: loading ? 0.6 : 1 }}>
        <svg width="20" height="20" viewBox="0 0 24 24">
          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
        </svg>
        {loading ? "Signing in…" : "Continue with Google"}
      </button>
      <p style={{ fontSize: 11, color: T.textMuted, textAlign: "center", lineHeight: 1.6, maxWidth: 280 }}>Your data is stored privately in Firebase under your Google account.</p>
    </div>
  );
}

function LoadingScreen() {
  return (
    <div style={{ height: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", background: T.bg, flexDirection: "column", gap: 16 }}>
      <div style={{ width: 52, height: 52, borderRadius: 14, background: T.card, border: "1px solid " + T.border, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <Icon name="rupee" size={24} color={T.accent} />
      </div>
      <div style={{ fontSize: 13, color: T.textMuted }}>Loading your data…</div>
    </div>
  );
}

// ─── BOTTOM NAV ───────────────────────────────────────────────────────────────
const NAV_ITEMS = [
  { id: "home", label: "Home", icon: "home" },
  { id: "salary", label: "Salary", icon: "wallet" },
  { id: "cards", label: "Cards", icon: "creditCard" },
  { id: "setup", label: "Setup", icon: "settings" },
];

// ─── ERROR BOUNDARY — catches runtime crashes and shows error instead of blank screen ──
export class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(e) { return { error: e }; }
  componentDidCatch(e, info) { console.error("App crashed:", e, info); }
  render() {
    if (this.state.error) {
      return (
        <div style={{ background: T.bg, color: T.text, padding: 24, height: "100dvh", fontFamily: "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif" }}>
          <div style={{ fontSize: 18, fontWeight: 700, color: T.danger, marginBottom: 12 }}>Something went wrong</div>
          <div style={{ fontSize: 13, color: T.textMuted, marginBottom: 16 }}>{this.state.error?.message}</div>
          <button onClick={() => window.location.reload()}
            style={{ background: T.accent, border: "none", color: T.bg, padding: "12px 24px", borderRadius: 10, cursor: "pointer", fontSize: 14, fontWeight: 700 }}>
            Reload App
          </button>
        </div>
      );
    }
    return this.props.children;
  }
}

// ─── ROOT APP ─────────────────────────────────────────────────────────────────
export default function App() {
  // Refresh date-dependent views when the PWA stays open overnight.
  const [, setLocalDay] = useState(() => new Date().toDateString());
  useEffect(() => {
    let timer;
    const refreshDay = () => {
      clearTimeout(timer);
      const now = new Date();
      setLocalDay(now.toDateString());
      const midnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
      timer = setTimeout(refreshDay, midnight - now);
    };
    refreshDay();
    document.addEventListener("visibilitychange", refreshDay);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refreshDay);
    };
  }, []);
  const [user, setUser] = useState(undefined);
  const [authLoading, setAuthLoading] = useState(false);
  const [page, setPage] = useState("home");
  const [showAddSheet, setShowAddSheet] = useState(false);
  const [editTxn, setEditTxn] = useState(null);
  const [defaultCardId, setDefaultCardId] = useState(null);
  const [showAddEmi, setShowAddEmi] = useState(false);
  const [editingEmi, setEditingEmi] = useState(null);
  const [transactions, setTransactions] = useState([]);
  const [categories, setCategories] = useState([]);
  const [cards, setCards] = useState([]);
  const [salary, setSalaryState] = useState({});
  const [dataReady, setDataReady] = useState(false);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      if (u) await seedDefaultData(u.uid);
      setUser(u ?? null);
    });
    return unsub;
  }, []);

  const [staging, setStaging] = useState([]);
  const [payments, setPayments] = useState([]);
  const [emis, setEmis] = useState([]);

  useEffect(() => {
    if (!user) return;
    const unsubStaging = onSnapshot(userCol(user.uid, "staging"), (snap) => {
      const pending = snap.docs
        .map((d) => ({ id: d.id, ...d.data() }))
        .filter((d) => d.status === "pending")
        .sort((a, b) => new Date(b.importedAt) - new Date(a.importedAt));
      setStaging(pending);
    });
    const unsubPayments = onSnapshot(userCol(user.uid, "payments"), (snap) => {
      setPayments(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    const unsubEmis = onSnapshot(userCol(user.uid, "emis"), (snap) => {
      setEmis(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });
    return () => { unsubStaging(); unsubPayments(); unsubEmis(); };
  }, [user]);

  useEffect(() => {
    if (!user) return;
    let loaded = { txn: false, cat: false, cards: false, salary: false };
    const check = () => { if (Object.values(loaded).every(Boolean)) setDataReady(true); };
    const q = query(userCol(user.uid, "transactions"), orderBy("date", "desc"));
    const unsubTxn = onSnapshot(q, (snap) => { setTransactions(snap.docs.map((d) => ({ id: d.id, ...d.data() }))); loaded.txn = true; check(); });
    const unsubCat = onSnapshot(userCol(user.uid, "categories"), (snap) => { setCategories(snap.docs.map((d) => ({ id: d.id, ...d.data() }))); loaded.cat = true; check(); });
    const unsubCards = onSnapshot(userCol(user.uid, "cards"), (snap) => { setCards(snap.docs.map((d) => ({ id: d.id, ...d.data() }))); loaded.cards = true; check(); });
    const unsubSalary = onSnapshot(userCol(user.uid, "salary"), (snap) => { const data = {}; snap.docs.forEach((d) => { data[d.id] = d.data().amount; }); setSalaryState(data); loaded.salary = true; check(); });
    return () => { unsubTxn(); unsubCat(); unsubCards(); unsubSalary(); };
  }, [user]);

  const handleSaveTransaction = async (txn, isDelete = false) => {
    if (isDelete) { await deleteDoc(userDoc(user.uid, "transactions", txn.id)); }
    else { await setDoc(userDoc(user.uid, "transactions", txn.id), { ...txn, updatedAt: serverTimestamp() }); }
  };

  const handleSetCategories = async (updater) => {
    const updated = typeof updater === "function" ? updater(categories) : updater;
    await syncUserCollection(user?.uid, "categories", categories, updated);
  };

  const handleSetCards = async (updater) => {
    const updated = typeof updater === "function" ? updater(cards) : updater;
    await syncUserCollection(user?.uid, "cards", cards, updated);
  };

  const handleSetSalary = async (updater) => {
    const updated = typeof updater === "function" ? updater(salary) : updater;
    for (const [monthKey, amount] of Object.entries(updated)) {
      if (salary[monthKey] !== amount) await setDoc(userDoc(user.uid, "salary", monthKey), { amount, updatedAt: serverTimestamp() });
    }
  };

  const handleConfirmStaging = async (item) => {
    // Imported transactions use the staging ID as their permanent transaction ID.
    // This makes confirmation idempotent: repeated clicks/retries overwrite the
    // same transaction instead of creating duplicates.
    const txnId = "import_" + item.id;
    // Use manually selected card if provided, otherwise auto-match by last 4 digits
    let resolvedCardId = "salary";
    if (item.type === "card") {
      if (item.overrideCardId) {
        resolvedCardId = item.overrideCardId;
      } else {
        const matchedCard = cards.find((c) => item.cardLast4 && c.last4 === item.cardLast4) || cards[0];
        resolvedCardId = matchedCard ? matchedCard.id : "salary";
      }
    }

    await setDoc(userDoc(user.uid, "transactions", txnId), {
      id: txnId,
      amount: item.amount,
      date: item.date,
      categoryId: item.categoryId,
      cardId: resolvedCardId,
      note: item.note || item.merchant,
      merchant: item.merchant || "",
      source: item.type === "card" ? "card" : "salary",
      createdAt: new Date().toISOString(),
      updatedAt: serverTimestamp(),
      importedFrom: "gmail",
    });
    // Mark staging as confirmed so it disappears from queue
    await setDoc(userDoc(user.uid, "staging", item.id), {
      ...item,
      status: "confirmed",
      confirmedAt: serverTimestamp(),
    });
  };

  const handleDiscardStaging = async (id) => {
    await setDoc(userDoc(user.uid, "staging", id), { status: "discarded", discardedAt: serverTimestamp() });
  };

  const handleSaveEmi = async (emi) => {
    await setDoc(userDoc(user.uid, "emis", emi.id), emi);
  };

  const handleDeleteEmi = async (emi) => {
    if (!window.confirm(`Delete EMI "${emi.name}"?`)) return;
    await deleteDoc(userDoc(user.uid, "emis", emi.id));
  };

  const handleLogin = async () => {
    setAuthLoading(true);
    try { await signInWithGoogle(); }
    catch (e) { console.error(e); }
    finally { setAuthLoading(false); }
  };

  if (user === undefined || (user && !dataReady)) return <><style>{globalCSS}</style><LoadingScreen /></>;
  if (!user) return <><style>{globalCSS}</style><LoginScreen onLogin={handleLogin} loading={authLoading} /></>;

  return (
    <>
      <style>{globalCSS}</style>
      <div className="app-shell">
        <header className="mobile-topbar">
          <div className="brand"><span className="brand-mark"><Icon name="rupee" size={19} strokeWidth={2} /></span>Spends Tracker</div>
          {staging.length > 0 && <button className="mobile-inbox" onClick={() => setPage("salary")} aria-label={staging.length + " pending imports"}><Icon name="inbox" size={15} /> {staging.length} pending</button>}
        </header>
        <main className="app-main">
          {page === "home" && <HomePage transactions={transactions} categories={categories} salary={salary} cards={cards} emis={emis} onEditTxn={(t) => { setEditTxn(t); setShowAddSheet(true); }} onEditEmi={(emi) => { setEditingEmi(emi); setShowAddEmi(true); }} />}
          {page === "salary" && <SalaryPage transactions={transactions} categories={categories} salary={salary} setSalary={handleSetSalary} staging={staging} cards={cards} onConfirmStaging={handleConfirmStaging} onDiscardStaging={handleDiscardStaging} onEditTxn={(t) => { setEditTxn(t); setShowAddSheet(true); }} />}
          {page === "cards" && <CardsPage transactions={transactions} categories={categories} cards={cards} payments={payments} emis={emis} onAddEmi={() => { setEditingEmi(null); setShowAddEmi(true); }} onEditEmi={(emi) => { setEditingEmi(emi); setShowAddEmi(true); }} onDeleteEmi={handleDeleteEmi} onAddSpend={(cardId) => { setDefaultCardId(cardId); setEditTxn(null); setShowAddSheet(true); }} onEditTxn={(t) => { setEditTxn(t); setShowAddSheet(true); }} />}
          {page === "setup" && <SetupPage categories={categories} setCategories={handleSetCategories} cards={cards} setCards={handleSetCards} onSignOut={signOutUser} user={user} />}
        </main>
        <nav className="app-nav" aria-label="Main navigation">
          <div className="brand desktop-only"><span className="brand-mark"><Icon name="rupee" size={20} strokeWidth={2} /></span>Spends Tracker</div>
          {NAV_ITEMS.map((item) => {
            const active = page === item.id;
            return (
              <button key={item.id} data-page={item.id} aria-current={active ? "page" : undefined} onClick={() => setPage(item.id)} className="nav-link">
                <Icon name={item.icon} size={20} color={active ? T.accent : T.textSecondary} />
                <span className="nav-label">{item.label}</span>
                {item.id === "salary" && staging.length > 0 && <span className="nav-count tabular">{staging.length}</span>}
              </button>
            );
          })}
          <div className="add-nav">
            <button onClick={() => { setEditTxn(null); setDefaultCardId(null); setShowAddSheet(true); }} aria-label="Add transaction">
              <Icon name="plus" size={23} color={T.bg} strokeWidth={2.3} />
              <span className="desktop-only">Add transaction</span>
            </button>
          </div>
          <div className="nav-profile desktop-only">
            <div className="profile-avatar">{(user?.displayName || user?.email || "U").charAt(0).toUpperCase()}</div>
            <div style={{ minWidth: 0 }}>
              <div style={{ fontSize: 12, fontWeight: 650, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{user?.displayName || "Your account"}</div>
              <div style={{ fontSize: 11, color: T.textMuted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{user?.email}</div>
            </div>
          </div>
        </nav>
      </div>
      {showAddEmi && <AddEmiSheet cards={cards} categories={categories} initialEmi={editingEmi} onClose={() => { setShowAddEmi(false); setEditingEmi(null); }} onSave={async (emi) => { await handleSaveEmi(emi); setShowAddEmi(false); setEditingEmi(null); }} />}
      {showAddSheet && (
        <AddTransactionSheet
          onClose={() => { setShowAddSheet(false); setEditTxn(null); setDefaultCardId(null); }}
          categories={categories} cards={cards}
          onSave={handleSaveTransaction} editTxn={editTxn}
          defaultCardId={defaultCardId}
        />
      )}
    </>
  );
}
