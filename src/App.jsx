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
  bg: "#0E0E10",
  card: "#17171B",
  cardElevated: "#222228",
  border: "rgba(255, 255, 255, 0.09)",
  borderStrong: "rgba(255, 255, 255, 0.16)",
  accent: "#F59E0B",
  accentSoft: "rgba(245, 158, 11, 0.14)",
  text: "#FAFAFA",
  textSecondary: "#A1A1AA",
  textMuted: "#71717A",
  success: "#22C55E",
  successSoft: "rgba(34, 197, 94, 0.14)",
  warning: "#FB923C",
  warningSoft: "rgba(251, 146, 60, 0.14)",
  danger: "#EF4444",
  dangerSoft: "rgba(239, 68, 68, 0.14)",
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
  const result = [];
  (Array.isArray(emis) ? emis : []).forEach((emi) => {
    const schedule = calculateEmiSchedule(emi);
    schedule.forEach((row) => {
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
const globalCSS = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&display=swap');
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body, #root { height: 100%; background: #0E0E10; color: #FAFAFA; font-family: 'Inter', -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; overflow-x: hidden; }
  body { overflow: hidden; }
  ::-webkit-scrollbar { width: 0; height: 0; }
  * { -webkit-tap-highlight-color: transparent; }
  input, textarea, select { font-family: inherit; min-width: 0; }
  button { font-family: inherit; }
  button:focus { outline: none; }
  input:focus, textarea:focus, select:focus { border-color: rgba(255, 255, 255, 0.16) !important; }
  .tabular { font-variant-numeric: tabular-nums; }
  .card-border { border: 1px solid rgba(255, 255, 255, 0.09); }
  @keyframes slideUp { from { transform: translateY(100%); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
  @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
  .slide-up { animation: slideUp 0.3s cubic-bezier(0.32, 0.72, 0, 1); }
  .fade-in { animation: fadeIn 0.2s ease; }
  .scroll-x { overflow-x: auto; overflow-y: hidden; display: flex; scroll-snap-type: x mandatory; -webkit-overflow-scrolling: touch; }
  .snap-start { scroll-snap-align: start; flex-shrink: 0; }
  @keyframes undoProgress { from { width: 100%; } to { width: 0%; } }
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
function Card({ children, style, onClick, className = "" }) {
  return (
    <div onClick={onClick} className={"card-border " + className}
      style={{ background: T.card, borderRadius: 14, border: "1px solid " + T.border, overflow: "hidden", cursor: onClick ? "pointer" : "default", ...style }}>
      {children}
    </div>
  );
}

function ProgressBar({ value, max, color, height = 6 }) {
  const pct = max > 0 ? Math.min((value / max) * 100, 100) : 0;
  const isOver = max > 0 ? value > max : false;
  const barColor = isOver || pct >= 100 ? T.danger : pct >= 75 ? T.warning : color || T.success;
  return (
    <div style={{ background: T.cardElevated, borderRadius: 999, height, overflow: "hidden" }}>
      <div style={{ width: pct + "%", height: "100%", background: barColor, borderRadius: 999, transition: "width 0.5s ease" }} />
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

function DonutChart({ data, total, size = 104, label }) {
  const r = (size - 20) / 2, cx = size / 2, cy = size / 2, circumference = 2 * Math.PI * r;
  let offset = 0;
  const segments = data.map((d) => {
    const pct = total > 0 ? d.value / total : 0;
    const seg = { ...d, pct, offset, dash: pct * circumference };
    offset += pct * circumference;
    return seg;
  });
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 14, width: "100%", minWidth: 0 }}>
      <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
        <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
          <circle cx={cx} cy={cy} r={r} fill="none" stroke={T.cardElevated} strokeWidth={10} />
          {segments.map((s, i) => (
            <circle key={i} cx={cx} cy={cy} r={r} fill="none" stroke={s.color} strokeWidth={10}
              strokeDasharray={s.dash + " " + (circumference - s.dash)}
              strokeDashoffset={-s.offset} strokeLinecap="round" />
          ))}
        </svg>
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
          <div className="tabular" style={{ fontSize: 12, fontWeight: 700, color: T.text }}>{fmtK(total)}</div>
          <div style={{ fontSize: 9, color: T.textSecondary, textTransform: "uppercase", letterSpacing: "0.05em", marginTop: 1 }}>{label || "total"}</div>
        </div>
      </div>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: segments.length > 5 ? 6 : 8, maxHeight: 152, overflowY: "auto" }}>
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

function DailyBarChart({ transactions, monthKey, onDayTap }) {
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
    dailyData.push({ day, dateStr, total, isToday: dateStr === todayStr });
    cursor.setDate(cursor.getDate() + 1);
  }
  const maxVal = Math.max(...dailyData.map((d) => d.total), 1);
  const hoveredItem = hoveredDate ? dailyData.find((d) => d.dateStr === hoveredDate) : null;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8, minHeight: 18 }}>
        <div className="tabular" style={{ fontSize: 10, color: T.textMuted }}>Peak: {fmtK(maxVal)}</div>
        {hoveredItem && hoveredItem.total > 0 && (
          <div className="tabular" style={{ fontSize: 11, fontWeight: 600, color: T.accent, background: T.accentSoft, padding: "2px 8px", borderRadius: 999 }}>
            {parseLocalDate(hoveredItem.dateStr).toLocaleDateString("en-IN", { day: "numeric", month: "short" })} · {fmt(hoveredItem.total)}
          </div>
        )}
      </div>
      <div style={{ position: "relative", height: 108 }}>
        {/* Subtle horizontal baseline and mid-gridlines */}
        <div style={{ position: "absolute", left: 0, right: 0, top: 0, borderTop: "1px dashed rgba(255, 255, 255, 0.06)", pointerEvents: "none" }} />
        <div style={{ position: "absolute", left: 0, right: 0, top: 44, borderTop: "1px dashed rgba(255, 255, 255, 0.06)", pointerEvents: "none" }} />
        <div style={{ position: "absolute", left: 0, right: 0, bottom: 18, borderBottom: "1px solid " + T.border, pointerEvents: "none" }} />
        <div style={{ position: "relative", display: "flex", alignItems: "flex-end", gap: 2, height: "100%", padding: "0 2px" }}>
          {dailyData.map((d) => {
            const h = Math.max((d.total / maxVal) * 84, d.total > 0 ? 6 : 2);
            const showLabel = d.day === 1 || d.day % 5 === 0 || d.isToday;
            const isActive = d.isToday || hoveredDate === d.dateStr;
            const barBg = d.total > 0
              ? (isActive ? T.accent : "rgba(245, 158, 11, 0.52)")
              : T.cardElevated;
            return (
              <div key={d.dateStr}
                onMouseEnter={() => d.total > 0 && setHoveredDate(d.dateStr)}
                onMouseLeave={() => setHoveredDate(null)}
                onClick={() => d.total > 0 && onDayTap && onDayTap(d.dateStr)}
                style={{ display: "flex", flexDirection: "column", alignItems: "center", flex: 1, gap: 4, cursor: d.total > 0 ? "pointer" : "default" }}>
                <div style={{ width: "100%", height: h, background: barBg, borderRadius: "3px 3px 0 0", transition: "height 0.25s ease, background 0.15s ease", minHeight: 2 }} />
                <div className="tabular" style={{ fontSize: 8, lineHeight: "14px", color: isActive ? T.accent : T.textMuted, fontWeight: isActive ? 700 : 400, visibility: showLabel ? "visible" : "hidden" }}>{d.day}</div>
              </div>
            );
          })}
        </div>
      </div>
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
    <div style={{ position: "fixed", inset: 0, zIndex: 100, display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "rgba(0, 0, 0, 0.65)" }} className="fade-in" />
      <div className="slide-up" style={{ position: "relative", width: "100%", maxWidth: 430, background: T.card, borderRadius: "20px 20px 0 0", padding: "12px 20px calc(28px + env(safe-area-inset-bottom, 0px))", border: "1px solid " + T.border, borderBottom: "none", maxHeight: "90dvh", overflowY: "auto" }}>
        <div style={{ width: 36, height: 4, borderRadius: 999, background: T.borderStrong, margin: "0 auto 14px" }} />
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
          <div style={{ fontSize: 11, fontWeight: 600, letterSpacing: "0.05em", color: T.textMuted, marginBottom: 8 }}>CATEGORY</div>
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
                      {myShareCatName
                        ? `${fmt(parsedMyShare)} → ${myShareCatName} · ${fmt(remainder)} → ${mainCatName}`
                        : `${fmt(parsedMyShare)} → ${mainCatName} (${fmt(remainder)} excluded from budgets)`}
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
  const budgetedSpent = mixedCycleTxns.filter((t) => budgetedCatIds.has(t.categoryId)).reduce((s, t) => s + t.amount, 0);
  const budgetBurn = totalBudget > 0 ? Math.round((budgetedSpent / totalBudget) * 100) : 0;

  // Donut — all spend categories except salary-only
  const getDonutData = (mk) => categories
    .filter((c) => !c.salaryOnly)
    .map((c) => ({ name: c.name, color: c.color, value: getMonthTxns(mk).filter((t) => t.categoryId === c.id).reduce((s, t) => s + t.amount, 0) }))
    .filter((d) => d.value > 0);

  // Day tap handler
  const handleDayTap = (dateStr) => {
    const dayTxns = expandedTxns.filter((t) => t.date === dateStr && !salaryOnlyIds.has(t.categoryId));
    if (dayTxns.length > 0) setSelectedDay({ date: dateStr, txns: dayTxns });
  };

  const { start: periodStart, end: periodEnd } = getSalaryPeriod(selectedMonth);
  const periodRangeLabel = `${periodStart.getDate()} ${periodStart.toLocaleString("en-IN", { month: "short" })} – ${periodEnd.getDate()} ${periodEnd.toLocaleString("en-IN", { month: "short" })}`;

  return (
    <div style={{ height: "100%", overflowY: "auto", padding: "20px 16px 96px" }}>
      {/* Header & Period Selector */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <h1 style={{ fontSize: 24, fontWeight: 800, letterSpacing: "-0.5px" }}>Overview</h1>
          <div className="tabular" style={{ fontSize: 12, color: T.textSecondary, fontWeight: 500 }}>{getMonthLabel(selectedMonth)} · {periodRangeLabel}</div>
        </div>
        <div style={{ display: "flex", gap: 4, overflowX: "auto", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: 4 }}>
          {months.map((m) => {
            const active = selectedMonth === m;
            return (
              <button key={m} onClick={() => setSelectedMonth(m)}
                className="tabular"
                style={{ flex: 1, minWidth: 44, minHeight: 36, padding: "8px 8px", borderRadius: 8, border: "none", background: active ? T.accent : "transparent", color: active ? T.bg : T.textSecondary, fontSize: 11, cursor: "pointer", fontWeight: active ? 700 : 500, whiteSpace: "nowrap" }}>
                {getMonthLabel(m).split(" ")[0]}
              </button>
            );
          })}
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 16 }}>
        {[
          { label: "SPENDS", value: fmtK(totalSpent), color: T.text },
          { label: "BUDGET USED", value: budgetBurn + "%", color: budgetBurn >= 100 ? T.danger : budgetBurn >= 75 ? T.warning : T.text },
        ].map((s) => (
          <Card key={s.label} style={{ padding: "14px 14px" }}>
            <div style={{ fontSize: 10, color: T.textMuted, fontWeight: 600, letterSpacing: "0.06em", textTransform: "uppercase", marginBottom: 6 }}>{s.label}</div>
            <div className="tabular" style={{ fontSize: 22, fontWeight: 800, color: s.color, letterSpacing: "-0.5px" }}>{s.value}</div>
          </Card>
        ))}
      </div>

      {/* Bar Chart */}
      <Card style={{ marginBottom: 12, padding: "16px 16px 12px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: T.text }}>Daily Spends</div>
            <div style={{ fontSize: 11, color: T.textMuted, marginTop: 2 }}>Tap a bar to view day details</div>
          </div>
          <div className="tabular" style={{ fontSize: 18, fontWeight: 800, color: T.accent }}>{fmt(totalSpent)}</div>
        </div>
        {currentTxns.length === 0
          ? <div style={{ textAlign: "center", color: T.textMuted, padding: 32, fontSize: 13 }}>No spends in {getMonthLabel(selectedMonth)}</div>
          : <DailyBarChart transactions={currentTxns} monthKey={selectedMonth} onDayTap={handleDayTap} />
        }
      </Card>

      {/* Donut */}
      <Card style={{ padding: 16, marginBottom: 16 }}>
        <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 16 }}>By Category</div>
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
        <div style={{ fontSize: 11, fontWeight: 600, color: T.textMuted, marginBottom: 10, letterSpacing: "0.05em", textTransform: "uppercase" }}>CATEGORY BUDGETS</div>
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
                        <div className="tabular" style={{ fontSize: 13, fontWeight: 600, color: cat.budget > 0 && spent > cat.budget ? T.danger : T.textSecondary }}>
                          {cat.budget > 0 ? `${fmt(spent)} / ${fmt(cat.budget)}` : fmt(spent)}
                        </div>
                      </div>
                      {cat.budget > 0 && <ProgressBar value={spent} max={cat.budget} color={T.accent} height={6} />}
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
      <Card style={{ padding: 0 }}>
        <div style={{ fontSize: 14, fontWeight: 600, padding: "16px 16px 10px" }}>Recent Transactions</div>
        {(() => {
          const today = new Date();
          const localTodayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
          const recentTxns = [
            ...transactions,
            ...emiTxns.filter((t) => parseLocalDate(t.date) <= localTodayMidnight),
          ]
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
        <div style={{ position: "fixed", inset: 0, zIndex: 100, display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center" }}>
          <div onClick={() => setSelectedDay(null)} style={{ position: "absolute", inset: 0, background: "rgba(0, 0, 0, 0.65)" }} />
          <div className="slide-up" style={{ position: "relative", width: "100%", maxWidth: 430, background: T.card, borderRadius: "20px 20px 0 0", padding: "12px 20px calc(32px + env(safe-area-inset-bottom, 0px))", maxHeight: "65dvh", overflowY: "auto", border: "1px solid " + T.border, borderBottom: "none" }}>
            <div style={{ width: 36, height: 4, borderRadius: 999, background: T.borderStrong, margin: "0 auto 14px" }} />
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
    const catData = categories.map((c) => ({ name: c.name, color: c.color, value: txns.filter((t) => t.categoryId === c.id).reduce((s, t) => s + t.amount, 0) })).filter((d) => d.value > 0);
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
    <div style={{ height: "100%", overflowY: "auto", padding: "20px 16px 96px" }}>
      {/* Header & Period Selector */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
          <div>
            <h1 style={{ fontSize: 24, fontWeight: 800, letterSpacing: "-0.5px" }}>Salary</h1>
            <div style={{ fontSize: 12, color: T.textSecondary, marginTop: 2 }}>Salary period tracking</div>
          </div>
          <div className="tabular" style={{ fontSize: 12, color: T.textSecondary, fontWeight: 500 }}>{getMonthLabel(selectedSalaryMonth)} · {salPeriodLabel}</div>
        </div>
        <div style={{ display: "flex", gap: 4, overflowX: "auto", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: 4 }}>
          {months.map((m) => {
            const active = selectedSalaryMonth === m;
            return (
              <button key={m} onClick={() => setSelectedSalaryMonth(m)}
                className="tabular"
                style={{ flex: 1, minWidth: 44, minHeight: 36, padding: "8px 8px", borderRadius: 8, border: "none", background: active ? T.accent : "transparent", color: active ? T.bg : T.textSecondary, fontSize: 11, cursor: "pointer", fontWeight: active ? 700 : 500, whiteSpace: "nowrap" }}>
                {getMonthLabel(m).split(" ")[0]}
              </button>
            );
          })}
        </div>
      </div>

      <ReviewQueue
        staging={staging}
        categories={categories}
        cards={cards}
        onConfirm={onConfirmStaging}
        onDiscard={onDiscardStaging}
      />
      <MonthScroller months={months} currentMonth={selectedSalaryMonth} onMonthChange={setSelectedSalaryMonth}
        renderMonth={(mk) => {
          const txns = getMonthTxns(mk);
          const spent = txns.reduce((s, t) => s + t.amount, 0);
          const sal = salary[mk] || 0;
          const { start, end } = getSalaryPeriod(mk);
          const periodLabel = start.getDate() + " " + start.toLocaleString("en-IN", { month: "short" }) + " – " + end.getDate() + " " + end.toLocaleString("en-IN", { month: "short" });
          return (
            <Card style={{ padding: 16, marginBottom: 16 }}>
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
              {sal > 0 && <ProgressBar value={spent} max={sal} color={T.accent} />}
              <div style={{ marginTop: 16 }}>{renderCalendar(mk)}</div>
            </Card>
          );
        }} />
      <Card style={{ padding: 16, marginBottom: 16 }}>
        <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 16 }}>Salary Breakdown</div>
        {(() => {
          const data = getDonutData(selectedSalaryMonth);
          const total = salary[selectedSalaryMonth] || 0;
          return data.length > 0
            ? <DonutChart data={data} total={total} label="salary" />
            : <div style={{ textAlign: "center", color: T.textMuted, padding: 24, fontSize: 13 }}>No salary spends logged yet</div>;
        })()}
      </Card>

      {/* Category-wise breakdown with expandable transactions */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: T.textMuted, marginBottom: 10, letterSpacing: "0.05em", textTransform: "uppercase" }}>SALARY CATEGORIES</div>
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
        <div style={{ position: "fixed", inset: 0, zIndex: 100, display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center" }}>
          <div onClick={() => setSelectedDate(null)} style={{ position: "absolute", inset: 0, background: "rgba(0, 0, 0, 0.65)" }} />
          <div className="slide-up" style={{ position: "relative", width: "100%", maxWidth: 430, background: T.card, borderRadius: "20px 20px 0 0", padding: "12px 20px calc(32px + env(safe-area-inset-bottom, 0px))", maxHeight: "65dvh", overflowY: "auto", border: "1px solid " + T.border, borderBottom: "none" }}>
            <div style={{ width: 36, height: 4, borderRadius: 999, background: T.borderStrong, margin: "0 auto 14px" }} />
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
    <div style={{ position: "fixed", inset: 0, background: "rgba(0, 0, 0, 0.65)", zIndex: 100, display: "flex", alignItems: "flex-end", justifyContent: "center" }} onClick={onClose}>
      <div onClick={(e) => e.stopPropagation()} className="slide-up" style={{ width: "100%", maxWidth: 430, maxHeight: "92dvh", overflowY: "auto", background: T.card, borderRadius: "20px 20px 0 0", padding: "12px 20px calc(28px + env(safe-area-inset-bottom, 0px))", border: "1px solid " + T.border, borderBottom: "none" }}>
        <div style={{ width: 36, height: 4, borderRadius: 999, background: T.borderStrong, margin: "0 auto 14px" }} />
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

  const getCardTxns = (card, monthKey) => {
    const { start, end } = getBillingPeriod(card, monthKey);
    const actual = transactions.filter((t) => { const d = parseLocalDate(t.date); return t.cardId === card.id && d >= start && d <= end; });
    const emiTxns = getEmiTransactions(emis).filter((t) => { const d = parseLocalDate(t.date); return t.cardId === card.id && d >= start && d <= end; });
    return [...actual, ...emiTxns];
  };

  return (
    <div style={{ height: "100%", overflowY: "auto", padding: "20px 16px 96px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, marginBottom: 14 }}>
        <div style={{ minWidth: 0 }}>
          <h1 style={{ fontSize: 24, fontWeight: 800, letterSpacing: "-0.5px" }}>Cards</h1>
          <div style={{ fontSize: 12, color: T.textSecondary, marginTop: 2 }}>Utilization & billing cycles</div>
        </div>
        <button onClick={onAddEmi} style={{ display: "inline-flex", alignItems: "center", gap: 5, minHeight: 36, padding: "8px 13px", borderRadius: 10, border: "1px solid " + T.accent + "44", background: T.accentSoft, color: T.accent, fontSize: 12, fontWeight: 700, cursor: "pointer", flexShrink: 0 }}>
          <Icon name="plus" size={13} color={T.accent} /> Add EMI
        </button>
      </div>

      {/* Shared month selector — matches HomePage segmented #222228 control */}
      <div ref={pillsScrollRef} style={{ display: "flex", gap: 4, overflowX: "auto", background: T.cardElevated, border: "1px solid " + T.border, borderRadius: 10, padding: 4, marginBottom: 18 }}>
        {months.map((m) => {
          const active = m === selectedCatMonth;
          return (
            <button key={m} data-active={active} onClick={() => setSelectedCatMonth(m)}
              className="tabular"
              style={{ flex: "1 0 auto", minHeight: 36, padding: "8px 12px", borderRadius: 8, border: "none", background: active ? T.accent : "transparent", color: active ? T.bg : T.textSecondary, fontSize: 11, cursor: "pointer", fontWeight: active ? 700 : 500, whiteSpace: "nowrap" }}>
              {getMonthLabel(m)}
            </button>
          );
        })}
      </div>

      {emis.length > 0 && (
        <div style={{ marginBottom: 20 }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
            <div style={{ fontSize: 11, fontWeight: 600, color: T.textMuted, letterSpacing: "0.05em", textTransform: "uppercase" }}>ACTIVE EMIs</div>
            <div className="tabular" style={{ fontSize: 11, color: T.textMuted }}>{emis.length} active</div>
          </div>
          <Card>
            {emis.map((emi, idx) => {
              const schedule = calculateEmiSchedule(emi);
              const today = new Date();
              const todayMidnight = new Date(today.getFullYear(), today.getMonth(), today.getDate());
              const paid = schedule.filter((r) => parseLocalDate(r.date) <= todayMidnight).length;
              const next = schedule.find((r) => parseLocalDate(r.date) >= todayMidnight) || schedule[schedule.length - 1];
              const card = cards.find((c) => c.id === emi.cardId);
              const cat = categories.find((c) => c.id === emi.categoryId);
              const isLast = idx === emis.length - 1;
              return (
                <div key={emi.id} style={{ padding: "13px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, borderBottom: isLast ? "none" : "1px solid rgba(255, 255, 255, 0.06)" }}>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 14, fontWeight: 600, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{emi.name}</div>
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

      <div style={{ marginBottom: 24 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: T.textMuted, marginBottom: 12, letterSpacing: "0.05em", textTransform: "uppercase" }}>UTILIZATION</div>
        {cards.length === 0 && <div style={{ color: T.textMuted, fontSize: 13, padding: "12px 0" }}>No cards added yet. Go to Setup to add your cards.</div>}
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
            <Card key={card.id} style={{ marginBottom: 10, border: "1px solid " + (isExpanded ? T.accent + "66" : T.border) }}>
              <div onClick={() => setExpandedCard(isExpanded ? null : card.id)} style={{ padding: 16, cursor: "pointer" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10, marginBottom: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 10, background: T.cardElevated, border: "1px solid " + T.border, display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }}>
                      <Icon name="creditCard" size={17} color={isExpanded ? T.accent : T.textSecondary} />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 14, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{card.name}</div>
                      <div className="tabular" style={{ fontSize: 11, color: T.textSecondary, marginTop: 2 }}>•••• {card.last4} · {cycleRange}</div>
                    </div>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4, flexShrink: 0 }}>
                    {latestPayment && (
                      <div className="tabular" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, color: T.success, fontWeight: 600, background: T.successSoft, border: "1px solid " + T.success + "33", padding: "3px 9px", borderRadius: 999 }}>
                        <Icon name="check" size={11} color={T.success} strokeWidth={2.2} />
                        <span>Paid {latestPayment.date}{Number(latestPayment.amount) > 0 ? ` · ${fmt(latestPayment.amount)}` : ""}</span>
                      </div>
                    )}
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10 }}>
                  <div className="tabular" style={{ fontSize: 17, fontWeight: 700, color: pct > 90 ? T.danger : pct > 70 ? T.warning : T.text }}>{fmt(spent)}</div>
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <div className="tabular" style={{ fontSize: 11, color: T.textSecondary }}>of {fmt(card.limit)} · {pct}%</div>
                    <button onClick={(e) => { e.stopPropagation(); onAddSpend(card.id); }}
                      style={{ display: "inline-flex", alignItems: "center", gap: 4, minHeight: 34, background: T.cardElevated, border: "1px solid " + T.borderStrong, color: T.accent, borderRadius: 999, padding: "6px 11px", cursor: "pointer", fontSize: 11, fontWeight: 600 }}>
                      <Icon name="plus" size={12} color={T.accent} /> Spend
                    </button>
                  </div>
                </div>
                <ProgressBar value={spent} max={card.limit} color={T.accent} height={6} />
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

      <div style={{ marginBottom: 24 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: T.textMuted, letterSpacing: "0.05em", textTransform: "uppercase" }}>CATEGORY BUDGETS</div>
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
                        <div className="tabular" style={{ fontSize: 13, fontWeight: 600, color: cat.budget > 0 && spent > cat.budget ? T.danger : T.textSecondary }}>
                          {cat.budget > 0 ? `${fmt(spent)} / ${fmt(cat.budget)}` : fmt(spent)}
                        </div>
                      </div>
                      {cat.budget > 0 && <ProgressBar value={spent} max={cat.budget} color={T.accent} height={6} />}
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
        <div style={{ fontSize: 11, fontWeight: 600, color: T.textMuted, marginBottom: 12, letterSpacing: "0.05em", textTransform: "uppercase" }}>CARD-WISE SPEND BREAKDOWN</div>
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
                      <ProgressBar value={spent} max={total} color={T.accent} height={6} />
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
    <div style={{ height: "100%", overflowY: "auto", padding: "20px 16px 96px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 24 }}>
        <div style={{ minWidth: 0 }}>
          <h1 style={{ fontSize: 24, fontWeight: 800, letterSpacing: "-0.5px", marginBottom: 4 }}>Setup</h1>
          <div style={{ fontSize: 12, color: T.textSecondary }}>Categories & cards</div>
        </div>
        <div style={{ textAlign: "right", flexShrink: 0 }}>
          <div style={{ fontSize: 11, color: T.textSecondary, marginBottom: 6, maxWidth: 180, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{user?.email}</div>
          <button onClick={onSignOut} style={{ background: T.cardElevated, border: "1px solid " + T.border, color: T.textSecondary, borderRadius: 10, minHeight: 36, padding: "8px 14px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>Sign out</button>
        </div>
      </div>

      <div style={{ marginBottom: 28 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: T.textMuted, letterSpacing: "0.05em", textTransform: "uppercase" }}>CATEGORIES</div>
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
          <div style={{ fontSize: 11, fontWeight: 600, color: T.textMuted, letterSpacing: "0.05em", textTransform: "uppercase" }}>CREDIT CARDS</div>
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
    <div style={{ height: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", background: T.bg, padding: 32, gap: 24, maxWidth: 430, margin: "0 auto" }}>
      <div style={{ textAlign: "center" }}>
        <div style={{ width: 64, height: 64, borderRadius: 14, background: T.card, border: "1px solid " + T.borderStrong, display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 16px" }}>
          <Icon name="rupee" size={30} color={T.accent} />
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

  if (user === undefined) return <LoadingScreen />;
  if (!user) return <LoginScreen onLogin={handleLogin} loading={authLoading} />;
  if (!dataReady) return <LoadingScreen />;

  return (
    <>
      <style>{globalCSS}</style>
      <div style={{ height: "100dvh", width: "100%", display: "flex", flexDirection: "column", background: T.bg, maxWidth: 430, margin: "0 auto", position: "relative", overflowX: "hidden" }}>
        <div style={{ paddingTop: "env(safe-area-inset-top, 12px)", background: T.bg }} />
        <div style={{ flex: 1, overflow: "hidden", position: "relative" }}>
          {page === "home" && <HomePage transactions={transactions} categories={categories} salary={salary} cards={cards} emis={emis} onEditTxn={(t) => { setEditTxn(t); setShowAddSheet(true); }} onEditEmi={(emi) => { setEditingEmi(emi); setShowAddEmi(true); }} />}
          {page === "salary" && <SalaryPage transactions={transactions} categories={categories} salary={salary} setSalary={handleSetSalary} staging={staging} cards={cards} onConfirmStaging={handleConfirmStaging} onDiscardStaging={handleDiscardStaging} onEditTxn={(t) => { setEditTxn(t); setShowAddSheet(true); }} />}
          {page === "cards" && <CardsPage transactions={transactions} categories={categories} cards={cards} payments={payments} emis={emis} onAddEmi={() => { setEditingEmi(null); setShowAddEmi(true); }} onEditEmi={(emi) => { setEditingEmi(emi); setShowAddEmi(true); }} onDeleteEmi={handleDeleteEmi} onAddSpend={(cardId) => { setDefaultCardId(cardId); setEditTxn(null); setShowAddSheet(true); }} onEditTxn={(t) => { setEditTxn(t); setShowAddSheet(true); }} />}
          {page === "setup" && <SetupPage categories={categories} setCategories={handleSetCategories} cards={cards} setCards={handleSetCards} onSignOut={signOutUser} user={user} />}
        </div>
        <div style={{ position: "relative", background: T.card, borderTop: "1px solid " + T.border, paddingTop: 6, paddingBottom: "max(8px, env(safe-area-inset-bottom, 8px))", display: "flex", alignItems: "center", justifyContent: "space-around", zIndex: 50, minHeight: 62 }}>
          {[NAV_ITEMS[0], NAV_ITEMS[1], null, NAV_ITEMS[2], NAV_ITEMS[3]].map((item) => {
            if (!item) {
              return (
                <div key="add-txn" style={{ flex: 0.9, display: "flex", justifyContent: "center", alignItems: "center" }}>
                  <button onClick={() => { setEditTxn(null); setDefaultCardId(null); setShowAddSheet(true); }}
                    aria-label="Add transaction"
                    style={{ width: 42, height: 42, borderRadius: 999, border: "none", outline: "none", background: T.accent, color: T.bg, cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <Icon name="plus" size={19} color={T.bg} strokeWidth={2.25} />
                  </button>
                </div>
              );
            }
            const active = page === item.id;
            return (
              <button key={item.id} onClick={() => setPage(item.id)}
                style={{ flex: 1, minHeight: 48, background: "none", border: "none", outline: "none", padding: "6px 0 4px", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 4, cursor: "pointer", color: active ? T.accent : T.textSecondary, position: "relative" }}>
                {active && <div style={{ position: "absolute", top: -6, width: 20, height: 2, borderRadius: 999, background: T.accent }} />}
                <Icon name={item.icon} size={19} color={active ? T.accent : T.textMuted} />
                <span style={{ fontSize: 10, fontWeight: active ? 600 : 500, color: active ? T.accent : T.textSecondary }}>{item.label}</span>
                {item.id === "salary" && staging.length > 0 && (
                  <div className="tabular" style={{ position: "absolute", top: 2, right: "22%", minWidth: 16, height: 16, padding: "0 4px", borderRadius: 999, background: T.accent, color: T.bg, fontSize: 9, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center" }}>{staging.length}</div>
                )}
              </button>
            );
          })}
        </div>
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