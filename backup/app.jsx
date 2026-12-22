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

const signInWithGoogle = () => signInWithPopup(auth, googleProvider);
const signOutUser = () => signOut(auth);

const DEFAULT_CATEGORIES = [
  { id: "c1", name: "Food", color: "#F59E0B", icon: "🍜", budget: 8000 },
  { id: "c2", name: "Travel", color: "#7C6EF8", icon: "🚗", budget: 5000 },
  { id: "c3", name: "Shopping", color: "#22D3A5", icon: "🛍️", budget: 6000 },
  { id: "c4", name: "Bills", color: "#EF4444", icon: "⚡", budget: 4000 },
  { id: "c5", name: "Health", color: "#10B981", icon: "💊", budget: 3000 },
  { id: "c6", name: "Entertainment", color: "#EC4899", icon: "🎬", budget: 2000 },
  { id: "c7", name: "Groceries", color: "#F97316", icon: "🛒", budget: 5000 },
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
  bg: "#0A0A0F", surface: "#13131A", raised: "#1C1C27",
  border: "#2A2A3A", accent: "#7C6EF8", accentDim: "#7C6EF820",
  mint: "#22D3A5", warning: "#F59E0B", danger: "#EF4444",
  text: "#F0F0FF", muted: "#6B6B8A", white: "#FFFFFF",
};

// ─── HELPERS ──────────────────────────────────────────────────────────────────
const fmt = (n) => "₹" + Number(n).toLocaleString("en-IN");
const fmtK = (n) => n >= 1000 ? "₹" + (n / 1000).toFixed(1) + "k" : "₹" + n;
const getMonthKey = (date) => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
const getMonthLabel = (mk) => { const [y, m] = mk.split("-"); return new Date(+y, +m - 1, 1).toLocaleString("en-IN", { month: "short", year: "numeric" }); };
const getDaysInMonth = (mk) => { const [y, m] = mk.split("-"); return new Date(+y, +m, 0).getDate(); };
const isWeekend = (date) => { const d = new Date(date); return d.getDay() === 0 || d.getDay() === 6; };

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

function getSecondLastWorkingDay(year, month) {
  let count = 0, day = new Date(year, month + 1, 0);
  while (true) {
    if (!isWeekend(day)) { count++; if (count === 2) return day.getDate(); }
    day.setDate(day.getDate() - 1);
  }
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
  const d = new Date(t.date);
  let cycleDate = new Date(d.getFullYear(), d.getMonth(), 1);
  if (d.getDate() > card.billingDate) {
    cycleDate.setMonth(cycleDate.getMonth() + 1);
  }
  return getMonthKey(cycleDate);
}

// ─── GLOBAL CSS ───────────────────────────────────────────────────────────────
const globalCSS = `
  @import url('https://fonts.googleapis.com/css2?family=Inter:wght@300;400;500;600;700;800&display=swap');
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body, #root { height: 100%; background: #0A0A0F; color: #F0F0FF; font-family: 'Inter', sans-serif; }
  body { overflow: hidden; }
  ::-webkit-scrollbar { width: 0; height: 0; }
  * { -webkit-tap-highlight-color: transparent; }
  input, textarea, select { font-family: inherit; }
  .tabular { font-variant-numeric: tabular-nums; }
  @keyframes slideUp { from { transform: translateY(100%); opacity: 0; } to { transform: translateY(0); opacity: 1; } }
  @keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
  .slide-up { animation: slideUp 0.3s cubic-bezier(0.32, 0.72, 0, 1); }
  .fade-in { animation: fadeIn 0.2s ease; }
  .scroll-x { overflow-x: auto; overflow-y: hidden; display: flex; scroll-snap-type: x mandatory; -webkit-overflow-scrolling: touch; }
  .snap-start { scroll-snap-align: start; flex-shrink: 0; }
  @keyframes undoProgress { from { width: 100%; } to { width: 0%; } }
`;

// ─── SHARED COMPONENTS ────────────────────────────────────────────────────────
function Card({ children, style, onClick, className = "" }) {
  return (
    <div onClick={onClick} className={"card-border " + className}
      style={{ background: T.surface, borderRadius: 16, overflow: "hidden", cursor: onClick ? "pointer" : "default", ...style }}>
      {children}
    </div>
  );
}

function ProgressBar({ value, max, color }) {
  const pct = max > 0 ? Math.min((value / max) * 100, 100) : 0;
  const barColor = pct > 90 ? T.danger : pct > 70 ? T.warning : color || T.mint;
  return (
    <div style={{ background: T.border, borderRadius: 99, height: 6, overflow: "hidden" }}>
      <div style={{ width: pct + "%", height: "100%", background: barColor, borderRadius: 99, transition: "width 0.5s ease" }} />
    </div>
  );
}

// ─── COLOR PICKER ─────────────────────────────────────────────────────────────
// Wide curated grid (covers full hue spectrum + shades) plus a native color
// input for unrestricted RGB/hex selection (0-255 per channel via browser UI).
const COLOR_GRID = [
  // Reds / pinks
  "#EF4444", "#F43F5E", "#EC4899", "#DB2777", "#BE185D",
  // Oranges / ambers
  "#F97316", "#FB923C", "#F59E0B", "#FBBF24", "#D97706",
  // Yellows / limes
  "#EAB308", "#FACC15", "#84CC16", "#A3E635", "#65A30D",
  // Greens
  "#22C55E", "#22D3A5", "#10B981", "#059669", "#16A34A",
  // Teals / cyans
  "#14B8A6", "#06B6D4", "#22D3EE", "#0891B2", "#0E7490",
  // Blues
  "#3B82F6", "#60A5FA", "#2563EB", "#1D4ED8", "#1E40AF",
  // Indigos / violets
  "#7C6EF8", "#6366F1", "#818CF8", "#8B5CF6", "#A78BFA",
  // Purples / magentas
  "#A855F7", "#C084FC", "#D946EF", "#E879F9", "#9333EA",
  // Neutrals
  "#6B7280", "#9CA3AF", "#78716C", "#57534E", "#374151",
];

function ColorPicker({ value, onChange, swatchSize = 24 }) {
  const [showCustom, setShowCustom] = useState(false);
  return (
    <div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {COLOR_GRID.map((c) => (
          <div key={c} onClick={() => onChange(c)}
            style={{
              width: swatchSize, height: swatchSize, borderRadius: 6, background: c, cursor: "pointer",
              border: value === c ? "2px solid white" : "2px solid transparent",
              boxShadow: value === c ? "0 0 0 1px " + T.border : "none",
              flexShrink: 0,
            }} />
        ))}
        {/* Custom color trigger — opens native browser color picker (full 0-255 RGB) */}
        <div onClick={() => setShowCustom((s) => !s)}
          style={{
            width: swatchSize, height: swatchSize, borderRadius: 6, cursor: "pointer", flexShrink: 0,
            background: "conic-gradient(red, yellow, lime, cyan, blue, magenta, red)",
            border: showCustom ? "2px solid white" : "2px solid transparent",
            display: "flex", alignItems: "center", justifyContent: "center",
            fontSize: swatchSize * 0.55,
          }}>
          🎨
        </div>
      </div>
      {showCustom && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8 }}>
          <input
            type="color"
            value={value || "#7C6EF8"}
            onChange={(e) => onChange(e.target.value)}
            style={{ width: 40, height: 32, borderRadius: 6, border: "1px solid " + T.border, background: "none", cursor: "pointer", padding: 0 }}
          />
          <input
            type="text"
            value={value || ""}
            onChange={(e) => { const v = e.target.value; if (/^#[0-9A-Fa-f]{0,6}$/.test(v)) onChange(v); }}
            placeholder="#7C6EF8"
            style={{ flex: 1, background: T.raised, border: "1px solid " + T.border, borderRadius: 8, padding: "6px 10px", color: T.text, fontSize: 13, outline: "none", fontFamily: "monospace" }}
          />
        </div>
      )}
    </div>
  );
}

function MonthScroller({ months, renderMonth, currentMonth, onMonthChange }) {
  const scrollRef = useRef(null);
  const getWidth = () => scrollRef.current ? scrollRef.current.offsetWidth : window.innerWidth - 32;

  useEffect(() => {
    if (scrollRef.current) {
      const idx = months.indexOf(currentMonth);
      const w = getWidth();
      scrollRef.current.scrollLeft = (idx === -1 ? 0 : idx) * w;
    }
  }, []);

  const handleScroll = () => {
    if (scrollRef.current) {
      const w = getWidth();
      const idx = Math.round(scrollRef.current.scrollLeft / w);
      if (months[idx] && months[idx] !== currentMonth) onMonthChange && onMonthChange(months[idx]);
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

function DonutChart({ data, total, size = 120, label }) {
  const r = (size - 24) / 2, cx = size / 2, cy = size / 2, circumference = 2 * Math.PI * r;
  let offset = 0;
  const segments = data.map((d) => {
    const pct = total > 0 ? d.value / total : 0;
    const seg = { ...d, pct, offset, dash: pct * circumference };
    offset += pct * circumference;
    return seg;
  });
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", minWidth: 0 }}>
      <div style={{ position: "relative", width: size, height: size, flexShrink: 0 }}>
        <svg width={size} height={size} style={{ transform: "rotate(-90deg)" }}>
          <circle cx={cx} cy={cy} r={r} fill="none" stroke={T.border} strokeWidth={12} />
          {segments.map((s, i) => (
            <circle key={i} cx={cx} cy={cy} r={r} fill="none" stroke={s.color} strokeWidth={12}
              strokeDasharray={s.dash + " " + (circumference - s.dash)}
              strokeDashoffset={-s.offset} strokeLinecap="round" />
          ))}
        </svg>
        <div style={{ position: "absolute", inset: 0, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
          <div className="tabular" style={{ fontSize: 13, fontWeight: 700 }}>{fmtK(total)}</div>
          <div style={{ fontSize: 10, color: T.muted }}>{label || "total"}</div>
        </div>
      </div>
      <div style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: 8 }}>
        {segments.map((s, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 6, minWidth: 0 }}>
            <div style={{ width: 8, height: 8, borderRadius: 2, background: s.color, flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0, fontSize: 12, color: T.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.name}</div>
            <div style={{ flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 1 }}>
              <div className="tabular" style={{ fontSize: 12, fontWeight: 600, color: T.text }}>{Math.round(s.pct * 100)}%</div>
              <div className="tabular" style={{ fontSize: 10, color: T.muted }}>{fmtK(s.value)}</div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function DailyBarChart({ transactions, monthKey, categories, onDayTap }) {
  const days = getDaysInMonth(monthKey);
  const today = new Date();
  const todayStr = today.getFullYear() + "-" + String(today.getMonth() + 1).padStart(2, "0") + "-" + String(today.getDate()).padStart(2, "0");
  const safeTxns = transactions.filter((t) => typeof t.date === "string" && typeof t.amount === "number");
  const dailyData = Array.from({ length: days }, (_, i) => {
    const day = i + 1;
    const dateStr = monthKey + "-" + String(day).padStart(2, "0");
    const dayTxns = safeTxns.filter((t) => t.date === dateStr);
    const total = dayTxns.reduce((s, t) => s + t.amount, 0);
    const topCat = dayTxns.reduce((acc, t) => { acc[t.categoryId] = (acc[t.categoryId] || 0) + t.amount; return acc; }, {});
    const domCat = Object.entries(topCat).sort((a, b) => b[1] - a[1])[0]?.[0];
    const color = categories.find((c) => c.id === domCat)?.color || T.accent;
    return { day, total, color, isToday: dateStr === todayStr };
  });
  const maxVal = Math.max(...dailyData.map((d) => d.total), 1);
  return (
    <div style={{ display: "flex", alignItems: "flex-end", gap: 2, height: 110, padding: "0 2px" }}>
      {dailyData.map((d) => {
        const h = Math.max((d.total / maxVal) * 80, d.total > 0 ? 6 : 2);
        const showLabel = d.day === 1 || d.day % 5 === 0 || d.isToday;
        const dateStr = monthKey + "-" + String(d.day).padStart(2, "0");
        return (
          <div key={d.day} onClick={() => d.total > 0 && onDayTap && onDayTap(dateStr)}
            style={{ display: "flex", flexDirection: "column", alignItems: "center", flex: 1, gap: 3, cursor: d.total > 0 ? "pointer" : "default" }}>
            <div style={{ width: "100%", height: h, background: d.total > 0 ? d.color : T.border, borderRadius: "3px 3px 0 0", opacity: d.isToday ? 1 : 0.7, boxShadow: d.isToday ? "0 0 6px " + d.color + "99" : "none", transition: "height 0.3s ease", minHeight: 2 }} />
            <div style={{ fontSize: 7.5, color: d.isToday ? T.accent : T.muted, fontWeight: d.isToday ? 700 : 400, visibility: showLabel ? "visible" : "hidden" }}>{d.day}</div>
          </div>
        );
      })}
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
  const sources = [{ id: "salary", name: "Salary", color: T.mint, icon: "💰", sub: "Bank" }, ...cards.map((c) => ({ ...c, icon: "💳", sub: "Bills " + c.billingDate + "th" }))];
  const isCard = cardId !== "salary";
  const handleSave = () => {
    if (!amount || !categoryId) return;
    const txn = { id: editTxn?.id || "t" + Date.now(), amount: parseFloat(amount), date, categoryId, cardId, note, source: cardId === "salary" ? "salary" : "card", createdAt: editTxn?.createdAt || new Date().toISOString(), updatedAt: new Date().toISOString() };
    if (isCard && myShare && parseFloat(myShare) > 0) txn.myShare = parseFloat(myShare);
    else txn.myShare = null;
    onSave(txn);
    onClose();
  };
  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 100, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
      <div onClick={onClose} style={{ position: "absolute", inset: 0, background: "#00000088" }} className="fade-in" />
      <div className="slide-up" style={{ position: "relative", background: T.surface, borderRadius: "24px 24px 0 0", padding: 24, paddingBottom: 40, border: "1px solid " + T.border, borderBottom: "none", maxHeight: "90vh", overflowY: "auto" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 24 }}>
          <h2 style={{ fontSize: 18, fontWeight: 700 }}>{editTxn ? "Edit Transaction" : "Add Transaction"}</h2>
          <button onClick={onClose} style={{ background: T.raised, border: "none", color: T.muted, borderRadius: 99, width: 32, height: 32, cursor: "pointer", fontSize: 16 }}>✕</button>
        </div>
        {/* Amount */}
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 12, color: T.muted, marginBottom: 8 }}>AMOUNT</div>
          <div style={{ display: "flex", alignItems: "center", background: T.raised, borderRadius: 12, padding: "12px 16px", border: "1px solid " + T.border }}>
            <span style={{ color: T.muted, marginRight: 8, fontSize: 20 }}>₹</span>
            <input value={amount} onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))} placeholder="0" type="number"
              style={{ background: "none", border: "none", outline: "none", color: T.text, fontSize: 28, fontWeight: 700, flex: 1, width: "100%" }} />
          </div>
        </div>
        {/* Date */}
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 12, color: T.muted, marginBottom: 8 }}>DATE</div>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)}
            style={{ width: "100%", background: T.raised, border: "1px solid " + T.border, borderRadius: 12, padding: "12px 16px", color: T.text, fontSize: 14, outline: "none", colorScheme: "dark" }} />
        </div>
        {/* Paid Via */}
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 12, color: T.muted, marginBottom: 8 }}>PAID VIA</div>
          <div style={{ display: "flex", gap: 8, overflowX: "auto", paddingBottom: 4 }}>
            {sources.map((s) => {
              const active = cardId === s.id;
              const col = s.color || T.accent;
              return (
                <button key={s.id} onClick={() => setCardId(s.id)}
                  style={{ flexShrink: 0, display: "flex", flexDirection: "column", alignItems: "center", gap: 3, padding: "10px 14px", borderRadius: 12, border: "1px solid " + (active ? col : T.border), background: active ? col + "22" : T.raised, color: active ? col : T.muted, cursor: "pointer", minWidth: 72 }}>
                  <span style={{ fontSize: 20 }}>{s.icon}</span>
                  <span style={{ fontSize: 11, fontWeight: 600, whiteSpace: "nowrap" }}>{s.name.length > 10 ? s.name.slice(0, 10) + "…" : s.name}</span>
                  <span style={{ fontSize: 9, color: active ? col : T.muted, opacity: 0.8 }}>{s.sub}</span>
                </button>
              );
            })}
          </div>
        </div>
        {/* Category */}
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 12, color: T.muted, marginBottom: 8 }}>CATEGORY</div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {categories
              .filter((c) => cardId === "salary" ? true : !c.salaryOnly)
              .map((c) => (
                <button key={c.id} onClick={() => setCategoryId(c.id)}
                  style={{ display: "flex", alignItems: "center", gap: 6, padding: "8px 12px", borderRadius: 10, border: "1px solid " + (categoryId === c.id ? c.color : T.border), background: categoryId === c.id ? c.color + "22" : T.raised, color: categoryId === c.id ? c.color : T.muted, cursor: "pointer", fontSize: 13, fontWeight: 500 }}>
                  <span>{c.icon}</span> {c.name}
                </button>
              ))}
          </div>
        </div>
        {/* Note */}
        <div style={{ marginBottom: 20 }}>
          <div style={{ fontSize: 12, color: T.muted, marginBottom: 8 }}>NOTE (optional)</div>
          <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Merchant or description"
            style={{ width: "100%", background: T.raised, border: "1px solid " + T.border, borderRadius: 12, padding: "12px 16px", color: T.text, fontSize: 14, outline: "none" }} />
        </div>
        {/* My Share — only for card transactions */}
        {isCard && (
          <div style={{ marginBottom: 24 }}>
            <div style={{ fontSize: 12, color: T.muted, marginBottom: 4 }}>MY SHARE (optional)</div>
            <div style={{ fontSize: 11, color: T.muted, marginBottom: 8 }}>Paid full bill but only owe a portion? Enter your share here.</div>
            <div style={{ display: "flex", alignItems: "center", background: T.raised, borderRadius: 12, padding: "12px 16px", border: "1px solid " + (myShare ? T.accent + "88" : T.border) }}>
              <span style={{ color: T.muted, marginRight: 8, fontSize: 20 }}>₹</span>
              <input value={myShare} onChange={(e) => setMyShare(e.target.value.replace(/[^0-9.]/g, ""))} placeholder={"Full: " + (amount || "0")} type="number"
                style={{ background: "none", border: "none", outline: "none", color: T.text, fontSize: 20, fontWeight: 600, flex: 1, width: "100%" }} />
              {myShare && parseFloat(myShare) > 0 && parseFloat(amount) > 0 && (
                <span style={{ fontSize: 11, color: T.accent, fontWeight: 600, flexShrink: 0 }}>
                  {Math.round((parseFloat(myShare) / parseFloat(amount)) * 100)}% of bill
                </span>
              )}
            </div>
          </div>
        )}
        <button onClick={handleSave} disabled={!amount || !categoryId}
          style={{ width: "100%", padding: "16px", borderRadius: 14, border: "none", background: amount && categoryId ? T.accent : T.border, color: T.white, fontSize: 16, fontWeight: 700, cursor: amount && categoryId ? "pointer" : "not-allowed" }}>
          {editTxn ? "Save Changes" : "Save Transaction"}
        </button>
        {editTxn && (
          <button onClick={() => { onSave(editTxn, true); onClose(); }}
            style={{ width: "100%", marginTop: 12, padding: "14px", borderRadius: 14, border: "1px solid " + T.danger + "22", background: T.danger + "11", color: T.danger, fontSize: 14, fontWeight: 600, cursor: "pointer" }}>
            Delete Transaction
          </button>
        )}
      </div>
    </div>
  );
}

// ─── HOME PAGE ────────────────────────────────────────────────────────────────
function HomePage({ transactions, categories, salary, cards, onEditTxn }) {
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

  // All transactions EXCEPT those in salary-only categories
  const getMonthTxns = (mk) => transactions.filter((t) =>
    typeof t.date === "string" && t.date.startsWith(mk) && !salaryOnlyIds.has(t.categoryId)
  );

  const currentTxns = getMonthTxns(selectedMonth);
  const totalSpent = currentTxns.reduce((s, t) => s + t.amount, 0);

  // Budget only from categories with a real positive numeric budget
  const totalBudget = cardCategories.reduce((s, c) => s + (Number(c.budget) > 0 ? Number(c.budget) : 0), 0);
  const budgetedCatIds = new Set(cardCategories.filter((c) => Number(c.budget) > 0).map((c) => c.id));
  const budgetedSpent = currentTxns.filter((t) => budgetedCatIds.has(t.categoryId)).reduce((s, t) => s + t.amount, 0);
  const budgetBurn = totalBudget > 0 ? Math.round((budgetedSpent / totalBudget) * 100) : 0;

  // Donut — all spend categories except salary-only
  const getDonutData = (mk) => categories
    .filter((c) => !c.salaryOnly)
    .map((c) => ({ name: c.name, color: c.color, value: getMonthTxns(mk).filter((t) => t.categoryId === c.id).reduce((s, t) => s + t.amount, 0) }))
    .filter((d) => d.value > 0);

  // Day tap handler
  const handleDayTap = (dateStr) => {
    const dayTxns = transactions.filter((t) => t.date === dateStr && !salaryOnlyIds.has(t.categoryId));
    if (dayTxns.length > 0) setSelectedDay({ date: dateStr, txns: dayTxns });
  };

  return (
    <div style={{ height: "100%", overflowY: "auto", padding: "20px 16px 100px" }}>
      <div style={{ marginBottom: 12 }}>
        <h1 style={{ fontSize: 26, fontWeight: 800, marginBottom: 2, letterSpacing: "-0.5px" }}>Overview</h1>
      </div>

      {/* Stats — only Spent and Budget */}
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 20 }}>
        {[
          { label: "Spends", value: fmtK(totalSpent), color: T.danger },
          { label: "Budget Used", value: budgetBurn + "%", color: budgetBurn > 90 ? T.danger : budgetBurn > 70 ? T.warning : T.accent },
        ].map((s) => (
          <Card key={s.label} style={{ padding: "14px 12px" }}>
            <div className="tabular" style={{ fontSize: 20, fontWeight: 800, color: s.color, letterSpacing: "-0.5px" }}>{s.value}</div>
            <div style={{ fontSize: 11, color: T.muted, marginTop: 4, fontWeight: 500 }}>{s.label}</div>
          </Card>
        ))}
      </div>

      {/* Month selector — single scroll drives entire page */}
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <div style={{ fontSize: 14, fontWeight: 700 }}>{getMonthLabel(selectedMonth)}</div>
        <div style={{ display: "flex", gap: 8 }}>
          {months.map((m) => (
            <button key={m} onClick={() => setSelectedMonth(m)}
              style={{ padding: "4px 10px", borderRadius: 8, border: "1px solid " + (selectedMonth === m ? T.accent : T.border), background: selectedMonth === m ? T.accentDim : T.raised, color: selectedMonth === m ? T.accent : T.muted, fontSize: 11, cursor: "pointer", fontWeight: selectedMonth === m ? 700 : 400 }}>
              {getMonthLabel(m).split(" ")[0]}
            </button>
          ))}
        </div>
      </div>

      {/* Bar Chart */}
      <Card style={{ marginBottom: 12, padding: "16px 16px 12px" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14 }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: T.text }}>Daily Spends</div>
            <div style={{ fontSize: 11, color: T.muted, marginTop: 2 }}>tap a bar to see transactions</div>
          </div>
          <div className="tabular" style={{ fontSize: 18, fontWeight: 800, color: T.accent }}>{fmt(currentTxns.reduce((s, t) => s + t.amount, 0))}</div>
        </div>
        {currentTxns.length === 0
          ? <div style={{ textAlign: "center", color: T.muted, padding: 32, fontSize: 13 }}>No spends in {getMonthLabel(selectedMonth)}</div>
          : <DailyBarChart transactions={currentTxns} monthKey={selectedMonth} categories={cardCategories} onDayTap={handleDayTap} />
        }
      </Card>

      {/* Donut */}
      <Card style={{ padding: 16, marginBottom: 12 }}>
        <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 16 }}>By Category</div>
        {(() => {
          const data = getDonutData(selectedMonth);
          const total = data.reduce((s, d) => s + d.value, 0);
          return data.length > 0
            ? <DonutChart data={data} total={total} label="spent" />
            : <div style={{ textAlign: "center", color: T.muted, padding: 24, fontSize: 13 }}>No spends in {getMonthLabel(selectedMonth)}</div>;
        })()}
      </Card>

      {/* Category Budgets — salary spend uses calendar month, card spend uses
          each card's own billing cycle; combined into one total per category */}
      <div style={{ marginBottom: 12 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: T.muted, marginBottom: 12, letterSpacing: "0.05em", textTransform: "uppercase" }}>CATEGORY BUDGETS</div>
        {(() => {
          // Build the mixed-mode transaction set once per render:
          // salary txns → calendar month; card txns → own billing cycle
          const mixedCycleTxns = transactions.filter((t) =>
            !salaryOnlyIds.has(t.categoryId) && getTxnCycleMonth(t, cards) === selectedMonth
          );
          const categoriesWithSpend = cardCategories.filter((cat) => mixedCycleTxns.some((t) => t.categoryId === cat.id));

          if (categoriesWithSpend.length === 0) {
            return <div style={{ color: T.muted, fontSize: 13, padding: "8px 0" }}>No spends recorded this period.</div>;
          }

          return categoriesWithSpend.map((cat) => {
            const catTxns = mixedCycleTxns.filter((t) => t.categoryId === cat.id);
            const spent = catTxns.reduce((s, t) => s + t.amount, 0);
            const isExpanded = expandedHomeCat === cat.id;
            return (
              <Card key={cat.id} style={{ marginBottom: 10 }}>
                <div onClick={() => setExpandedHomeCat(isExpanded ? null : cat.id)} style={{ padding: 16, cursor: "pointer" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div style={{ width: 32, height: 32, borderRadius: 8, background: cat.color + "22", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }}>{cat.icon}</div>
                      <div style={{ fontSize: 14, fontWeight: 500 }}>{cat.name}</div>
                    </div>
                    <div className="tabular" style={{ fontSize: 13, color: T.muted }}>
                      {cat.budget > 0 ? fmt(spent) + " / " + fmt(cat.budget) : fmt(spent)}
                    </div>
                  </div>
                  {cat.budget > 0 && <ProgressBar value={spent} max={cat.budget} color={cat.color} />}
                </div>
                {isExpanded && (
                  <div style={{ borderTop: "1px solid " + T.border, padding: "12px 16px 16px" }}>
                    {catTxns.length === 0 ? <div style={{ fontSize: 12, color: T.muted }}>No transactions this period</div>
                      : catTxns.sort((a, b) => new Date(b.date) - new Date(a.date)).map((t) => (
                          <div key={t.id} onClick={() => onEditTxn(t)}
                            style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid " + T.border, cursor: "pointer" }}>
                            <div>
                              <div style={{ fontSize: 13 }}>{t.note || cat.name}</div>
                              <div style={{ fontSize: 11, color: T.muted }}>{t.date} · {t.source === "salary" ? "Salary" : "Card"} · tap to edit</div>
                            </div>
                            <div className="tabular" style={{ fontSize: 14, fontWeight: 600, color: T.danger }}>-{fmt(t.amount)}</div>
                          </div>
                        ))}
                  </div>
                )}
              </Card>
            );
          });
        })()}
      </div>

      {/* Recent Transactions */}
      <Card style={{ padding: 16, marginTop: 12 }}>
        <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 14 }}>Recent Transactions</div>
        {transactions.filter((t) => !salaryOnlyIds.has(t.categoryId)).slice(0, 10).length === 0
          ? <div style={{ color: T.muted, fontSize: 13, textAlign: "center", padding: 16 }}>No transactions yet</div>
          : transactions.filter((t) => !salaryOnlyIds.has(t.categoryId)).slice(0, 10).map((t) => {
              const cat = categories.find((c) => c.id === t.categoryId);
              return (
                <div key={t.id} onClick={() => onEditTxn(t)}
                  style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderBottom: "1px solid " + T.border, cursor: "pointer" }}>
                  <div style={{ width: 36, height: 36, borderRadius: 10, background: (cat?.color || T.accent) + "22", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18, flexShrink: 0 }}>{cat?.icon || "💸"}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.note || cat?.name}</div>
                    <div style={{ fontSize: 11, color: T.muted, marginTop: 2 }}>{t.date} · {cat?.name}</div>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 2 }}>
                    <div className="tabular" style={{ fontSize: 14, fontWeight: 700, color: T.danger }}>-{fmt(t.amount)}</div>
                    <div style={{ fontSize: 9, color: T.muted }}>tap to edit</div>
                  </div>
                </div>
              );
            })}
      </Card>

      {/* Day tap popup */}
      {selectedDay && (
        <div style={{ position: "fixed", inset: 0, zIndex: 100, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
          <div onClick={() => setSelectedDay(null)} style={{ position: "absolute", inset: 0, background: "#00000088" }} />
          <div className="slide-up" style={{ position: "relative", background: T.surface, borderRadius: "24px 24px 0 0", padding: 24, paddingBottom: 40, maxHeight: "60vh", overflowY: "auto", border: "1px solid " + T.border, borderBottom: "none" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 16 }}>
              <div style={{ fontSize: 16, fontWeight: 700 }}>
                {new Date(selectedDay.date).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}
              </div>
              <div className="tabular" style={{ fontSize: 15, fontWeight: 700, color: T.danger }}>
                -{fmt(selectedDay.txns.reduce((s, t) => s + t.amount, 0))}
              </div>
            </div>
            {selectedDay.txns.map((t) => {
              const cat = categories.find((c) => c.id === t.categoryId);
              return (
                <div key={t.id} onClick={() => { setSelectedDay(null); onEditTxn(t); }}
                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 0", borderBottom: "1px solid " + T.border, cursor: "pointer" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 10, background: (cat?.color || T.accent) + "22", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>{cat?.icon || "💸"}</div>
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 500 }}>{t.note || cat?.name}</div>
                      <div style={{ fontSize: 11, color: T.muted }}>{cat?.name} · tap to edit</div>
                    </div>
                  </div>
                  <div className="tabular" style={{ fontSize: 15, fontWeight: 700, color: T.danger }}>-{fmt(t.amount)}</div>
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
        <div style={{ fontSize: 11, fontWeight: 600, color: T.warning, letterSpacing: "0.05em", textTransform: "uppercase" }}>
          📥 INBOX — {visibleStaging.length} pending
        </div>
      </div>

      {/* One undo bar per discarded item */}
      {discardingIds.map((id) => (
        <div key={id} className="fade-in" style={{ marginBottom: 10, background: T.raised, border: "1px solid " + T.border, borderRadius: 12, padding: "12px 14px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, color: T.muted }}>
              Discarded <span style={{ color: T.text, fontWeight: 600 }}>{discarding[id].merchant}</span>
              <span className="tabular" style={{ color: T.danger }}> -₹{discarding[id].amount}</span>
            </div>
            <div style={{ marginTop: 6, height: 3, background: T.border, borderRadius: 99, overflow: "hidden" }}>
              <div style={{ height: "100%", background: T.warning, borderRadius: 99, animation: "undoProgress 5s linear forwards" }} />
            </div>
          </div>
          <button onClick={() => handleUndo(id)}
            style={{ background: T.warning + "22", border: "1px solid " + T.warning + "44", color: T.warning, borderRadius: 8, padding: "7px 14px", cursor: "pointer", fontSize: 13, fontWeight: 700, marginLeft: 12, flexShrink: 0 }}>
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
    <Card style={{ marginBottom: 10, border: "1px solid " + T.warning + "44" }}>
      <div style={{ padding: 14 }}>
        {/* Header — merchant + amount */}
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 10 }}>
          <div style={{ flex: 1, marginRight: 10 }}>
            {editingMerchant ? (
              <input
                value={merchant}
                onChange={(e) => setMerchant(e.target.value)}
                onBlur={() => setEditingMerchant(false)}
                autoFocus
                placeholder="Merchant name"
                style={{ width: "100%", background: T.raised, border: "1px solid " + T.border, borderRadius: 8, padding: "6px 10px", color: T.text, fontSize: 14, fontWeight: 700, outline: "none" }}
              />
            ) : (
              <div style={{ fontSize: 15, fontWeight: 700, display: "flex", alignItems: "center", gap: 6 }}>
                {merchant === "Unknown" || !merchant ? <span style={{ color: T.warning }}>⚠ Unknown</span> : merchant}
                <button onClick={() => setEditingMerchant(true)}
                  style={{ background: "none", border: "none", color: T.accent, cursor: "pointer", fontSize: 11, fontWeight: 400 }}>edit</button>
              </div>
            )}
            <div style={{ fontSize: 11, color: T.muted, marginTop: 4 }}>
              {item.date} · {item.type === "card"
                ? (selectedCard
                    ? "💳 " + selectedCard.name + (item.cardLast4 ? " ••" + item.cardLast4 : "")
                    : item.cardLast4
                      ? "💳 Unmatched card ••" + item.cardLast4
                      : "💳 Credit Card")
                : "🏦 Bank Account"}
            </div>
          </div>
          <div className="tabular" style={{ fontSize: 18, fontWeight: 800, color: T.danger, flexShrink: 0 }}>-₹{item.amount}</div>
        </div>

        {!selectedCard && item.type === "card" && (
          <div style={{ fontSize: 11, color: T.warning, marginBottom: 10, padding: "6px 10px", background: T.warning + "11", borderRadius: 6 }}>
            ⚠ {item.cardLast4
                ? "No card in Setup matches last 4 digits \"" + item.cardLast4 + "\""
                : "Card digits weren't in the email"} — pick the correct card below
          </div>
        )}

        {/* Category — fully independent */}
        <div style={{ marginBottom: 12 }}>
          {!editingCategory ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              <div style={{ fontSize: 11, color: T.muted }}>Category:</div>
              {categoryId ? (
                (() => {
                  const c = categories.find((cc) => cc.id === categoryId);
                  return c ? (
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 5, padding: "4px 10px", borderRadius: 8, background: c.color + "22", color: c.color, fontSize: 12, fontWeight: 500 }}>
                      {c.icon} {c.name}
                    </div>
                  ) : null;
                })()
              ) : (
                <div style={{ fontSize: 12, color: T.warning }}>⚠ Pick one below</div>
              )}
              <button onClick={() => setEditingCategory(true)}
                style={{ background: "none", border: "none", color: T.accent, cursor: "pointer", fontSize: 11, marginLeft: "auto" }}>Change</button>
            </div>
          ) : (
            <div>
              <div style={{ fontSize: 11, color: T.muted, marginBottom: 8 }}>Pick category:</div>
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {categories
                  .filter((c) => item.type === "card" ? !c.salaryOnly : true)
                  .map((c) => (
                    <button key={c.id} onClick={() => { setCategoryId(c.id); setEditingCategory(false); }}
                      style={{ display: "flex", alignItems: "center", gap: 5, padding: "6px 10px", borderRadius: 8, border: "1px solid " + (categoryId === c.id ? c.color : T.border), background: categoryId === c.id ? c.color + "22" : T.raised, color: categoryId === c.id ? c.color : T.muted, cursor: "pointer", fontSize: 12 }}>
                      {c.icon} {c.name}
                    </button>
                  ))}
              </div>
            </div>
          )}
        </div>

        {/* Card — fully independent */}
        {item.type === "card" && cards.length > 0 && (
          <div style={{ marginBottom: 12 }}>
            <div style={{ fontSize: 11, color: T.muted, marginBottom: 6 }}>Card:</div>
            {(selectedCard && !editingCard) ? (
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 5, padding: "6px 10px", borderRadius: 8, border: "1px solid " + selectedCard.color, background: selectedCard.color + "22", color: selectedCard.color, fontSize: 12, fontWeight: 600 }}>
                  💳 {selectedCard.name} ••{selectedCard.last4} <span style={{ fontSize: 10 }}>✓</span>
                </div>
                <button onClick={() => setEditingCard(true)}
                  style={{ background: "none", border: "none", color: T.accent, cursor: "pointer", fontSize: 11 }}>change</button>
              </div>
            ) : (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                {cards.map((c) => (
                  <button key={c.id} onClick={() => { setCardId(c.id); setEditingCard(false); }}
                    style={{ display: "flex", alignItems: "center", gap: 5, padding: "6px 10px", borderRadius: 8, border: "1px solid " + (cardId === c.id ? c.color : T.border), background: cardId === c.id ? c.color + "22" : T.raised, color: cardId === c.id ? c.color : T.muted, cursor: "pointer", fontSize: 12 }}>
                    💳 {c.name} ••{c.last4}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Note — fully independent */}
        <div style={{ marginBottom: 12 }}>
          <div style={{ fontSize: 11, color: T.muted, marginBottom: 6 }}>Note (optional):</div>
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Add a note..."
            style={{ width: "100%", background: T.raised, border: "1px solid " + T.border, borderRadius: 8, padding: "8px 10px", color: T.text, fontSize: 13, outline: "none" }}
          />
        </div>

        {item.rawNote && (
          <div style={{ fontSize: 10, color: T.muted, marginBottom: 10, padding: "8px 10px", background: T.raised, borderRadius: 6, wordBreak: "break-word" }}>
            <span style={{ color: T.warning }}>Raw email text:</span> {item.rawNote}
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
            style={{ flex: 1, background: canConfirm ? T.mint + "22" : T.border, border: "1px solid " + (canConfirm ? T.mint + "44" : T.border), color: canConfirm ? T.mint : T.muted, borderRadius: 10, padding: "10px", cursor: canConfirm ? "pointer" : "not-allowed", fontSize: 13, fontWeight: 600 }}>
            ✓ Confirm
          </button>
          <button onClick={onDiscard}
            style={{ background: T.danger + "11", border: "1px solid " + T.danger + "22", color: T.danger, borderRadius: 10, padding: "10px 14px", cursor: "pointer", fontSize: 13 }}>
            ✕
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

  const getSalaryPeriod = (monthKey) => {
    const [y, m] = monthKey.split("-").map(Number);
    const prevLastWD = getLastWorkingDay(y, m - 2);
    const start = new Date(y, m - 2, prevLastWD);
    const secondLastWD = getSecondLastWorkingDay(y, m - 1);
    const end = new Date(y, m - 1, secondLastWD);
    return { start, end };
  };

  const getMonthTxns = (mk) => {
    const { start, end } = getSalaryPeriod(mk);
    return transactions.filter((t) => { const d = new Date(t.date); return t.source === "salary" && d >= start && d <= end; });
  };

  const getDonutData = (mk) => {
    const txns = getMonthTxns(mk);
    const spent = txns.reduce((s, t) => s + t.amount, 0);
    const sal = salary[mk] || 0;
    const savings = Math.max(0, sal - spent);
    const catData = categories.map((c) => ({ name: c.name, color: c.color, value: txns.filter((t) => t.categoryId === c.id).reduce((s, t) => s + t.amount, 0) })).filter((d) => d.value > 0);
    if (savings > 0) catData.push({ name: "Savings", color: T.mint, value: savings });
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
          {["S","M","T","W","T","F","S"].map((d, i) => <div key={i} style={{ textAlign: "center", fontSize: 10, color: T.muted, padding: "4px 0" }}>{d}</div>)}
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
                style={{ aspectRatio: "1/1", borderRadius: 8, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 2, background: isToday ? T.accentDim : hasTxn ? dotColor + "15" : "transparent", border: "1px solid " + (isToday ? T.accent + "44" : "transparent"), cursor: hasTxn ? "pointer" : "default" }}>
                <div style={{ fontSize: 11, color: isToday ? T.accent : T.text, fontWeight: isToday ? 700 : 400 }}>{day.getDate()}</div>
                {hasTxn && <div style={{ width: 4, height: 4, borderRadius: 99, background: dotColor }} />}
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div style={{ height: "100%", overflowY: "auto", padding: "20px 16px 100px" }}>
      <h1 style={{ fontSize: 26, fontWeight: 800, marginBottom: 4, letterSpacing: "-0.5px" }}>Salary</h1>
      <div style={{ fontSize: 13, color: T.muted, marginBottom: 20 }}>Salary period tracking</div>

      <ReviewQueue
        staging={staging}
        categories={categories}
        cards={cards}
        onConfirm={onConfirmStaging}
        onDiscard={onDiscardStaging}
      />
      <MonthScroller months={months} currentMonth={calendarMonth} onMonthChange={setSelectedSalaryMonth}
        renderMonth={(mk) => {
          const txns = getMonthTxns(mk);
          const spent = txns.reduce((s, t) => s + t.amount, 0);
          const sal = salary[mk] || 0;
          const { start, end } = getSalaryPeriod(mk);
          const periodLabel = start.getDate() + " " + start.toLocaleString("en-IN", { month: "short" }) + " – " + end.getDate() + " " + end.toLocaleString("en-IN", { month: "short" });
          return (
            <Card style={{ padding: 16, marginBottom: 16 }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 16 }}>
                <div><div style={{ fontSize: 14, fontWeight: 600 }}>{getMonthLabel(mk)}</div><div style={{ fontSize: 11, color: T.muted }}>{periodLabel}</div></div>
                {editingMonth === mk ? (
                  <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                    <input value={salaryInput} onChange={(e) => setSalaryInput(e.target.value)} placeholder="Enter salary" type="number"
                      style={{ width: 120, background: T.raised, border: "1px solid " + T.border, borderRadius: 8, padding: "6px 10px", color: T.text, fontSize: 13, outline: "none" }} />
                    <button onClick={() => { setSalary((p) => ({ ...p, [mk]: parseFloat(salaryInput) || 0 })); setEditingMonth(null); }}
                      style={{ background: T.accent, border: "none", color: T.white, borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 13 }}>Save</button>
                  </div>
                ) : (
                  <div style={{ textAlign: "right" }}>
                    <div className="tabular" style={{ fontSize: 18, fontWeight: 800, color: T.mint }}>{fmt(sal)}</div>
                    <button onClick={() => { setEditingMonth(mk); setSalaryInput(sal.toString()); }}
                      style={{ background: "none", border: "none", color: T.accent, cursor: "pointer", fontSize: 11, padding: 0 }}>Edit</button>
                  </div>
                )}
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginBottom: 16 }}>
                <div style={{ background: T.raised, borderRadius: 10, padding: 12 }}>
                  <div className="tabular" style={{ fontSize: 16, fontWeight: 700, color: T.danger }}>{fmt(spent)}</div>
                  <div style={{ fontSize: 11, color: T.muted }}>Spent</div>
                </div>
                <div style={{ background: T.raised, borderRadius: 10, padding: 12 }}>
                  <div className="tabular" style={{ fontSize: 16, fontWeight: 700, color: T.mint }}>{fmt(Math.max(0, sal - spent))}</div>
                  <div style={{ fontSize: 11, color: T.muted }}>Remaining</div>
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
            : <div style={{ textAlign: "center", color: T.muted, padding: 24, fontSize: 13 }}>No salary spends logged yet</div>;
        })()}
      </Card>

      {/* Category-wise breakdown with expandable transactions */}
      <div style={{ marginBottom: 16 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: T.muted, marginBottom: 12, letterSpacing: "0.05em", textTransform: "uppercase" }}>SALARY CATEGORIES</div>
        {(() => {
          const salaryCatTxns = transactions.filter((t) => t.source === "salary" && t.date.startsWith(selectedSalaryMonth));
          const catsWithSalarySpend = categories.filter((c) => salaryCatTxns.some((t) => t.categoryId === c.id));
          if (catsWithSalarySpend.length === 0) {
            return <div style={{ color: T.muted, fontSize: 13, padding: "8px 0" }}>No salary spends recorded in {getMonthLabel(selectedSalaryMonth)}</div>;
          }
          return catsWithSalarySpend.map((cat) => {
            const catTxns = salaryCatTxns.filter((t) => t.categoryId === cat.id);
            const spent = catTxns.reduce((s, t) => s + t.amount, 0);
            const isExpanded = expandedSalaryCat === cat.id;
            return (
              <Card key={cat.id} style={{ marginBottom: 10 }}>
                <div onClick={() => setExpandedSalaryCat(isExpanded ? null : cat.id)} style={{ padding: 16, cursor: "pointer" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div style={{ width: 32, height: 32, borderRadius: 8, background: cat.color + "22", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }}>{cat.icon}</div>
                      <div style={{ fontSize: 14, fontWeight: 500 }}>{cat.name}</div>
                    </div>
                    <div className="tabular" style={{ fontSize: 14, fontWeight: 700, color: T.danger }}>{fmt(spent)}</div>
                  </div>
                </div>
                {isExpanded && (
                  <div style={{ borderTop: "1px solid " + T.border, padding: "12px 16px 16px" }}>
                    {catTxns.sort((a, b) => new Date(b.date) - new Date(a.date)).map((t) => (
                      <div key={t.id} onClick={() => onEditTxn(t)}
                        style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid " + T.border, cursor: "pointer" }}>
                        <div>
                          <div style={{ fontSize: 13 }}>{t.note || cat.name}</div>
                          <div style={{ fontSize: 11, color: T.muted }}>{t.date} · tap to edit</div>
                        </div>
                        <div className="tabular" style={{ fontSize: 14, fontWeight: 600, color: T.danger }}>-{fmt(t.amount)}</div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            );
          });
        })()}
      </div>
      {selectedDate && (
        <div style={{ position: "fixed", inset: 0, zIndex: 100, display: "flex", flexDirection: "column", justifyContent: "flex-end" }}>
          <div onClick={() => setSelectedDate(null)} style={{ position: "absolute", inset: 0, background: "#00000088" }} />
          <div className="slide-up" style={{ position: "relative", background: T.surface, borderRadius: "24px 24px 0 0", padding: 24, paddingBottom: 40, maxHeight: "60vh", overflowY: "auto" }}>
            <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 16 }}>{new Date(selectedDate.date).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" })}</div>
            {selectedDate.txns.map((t) => {
              const cat = categories.find((c) => c.id === t.categoryId);
              return (
                <div key={t.id} onClick={() => { setSelectedDate(null); onEditTxn(t); }}
                  style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "12px 0", borderBottom: "1px solid " + T.border, cursor: "pointer" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 10, background: cat?.color + "22", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>{cat?.icon}</div>
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 500 }}>{t.note || cat?.name}</div>
                      <div style={{ fontSize: 11, color: T.muted }}>{cat?.name} · tap to edit</div>
                    </div>
                  </div>
                  <div className="tabular" style={{ fontSize: 16, fontWeight: 700, color: T.danger }}>-{fmt(t.amount)}</div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

// ─── CARDS PAGE ───────────────────────────────────────────────────────────────
function CardsPage({ transactions, categories, cards, payments, onAddSpend, onEditTxn }) {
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
    const start = new Date(y, m - 2, card.billingDate + 1);
    const end = new Date(y, m - 1, card.billingDate);
    return { start, end };
  };

  const getCardTxns = (card, monthKey) => {
    const { start, end } = getBillingPeriod(card, monthKey);
    return transactions.filter((t) => { const d = new Date(t.date); return t.cardId === card.id && d >= start && d <= end; });
  };

  return (
    <div style={{ height: "100%", overflowY: "auto", padding: "16px 16px 100px" }}>
      <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 4 }}>Cards</h1>
      <div style={{ fontSize: 13, color: T.muted, marginBottom: 12 }}>Utilization & spends</div>

      {/* Shared month pills — drives both utilization and category sections */}
      <div ref={pillsScrollRef} style={{ display: "flex", gap: 6, overflowX: "auto", paddingBottom: 8, marginBottom: 16 }}>
        {months.map((m) => (
          <button key={m} data-active={m === selectedCatMonth} onClick={() => setSelectedCatMonth(m)}
            style={{ flexShrink: 0, padding: "4px 12px", borderRadius: 8, border: "1px solid " + (selectedCatMonth === m ? T.accent : T.border), background: selectedCatMonth === m ? T.accentDim : T.raised, color: selectedCatMonth === m ? T.accent : T.muted, fontSize: 11, cursor: "pointer", fontWeight: selectedCatMonth === m ? 700 : 400 }}>
            {getMonthLabel(m).split(" ")[0]} {getMonthLabel(m).split(" ")[1]}
          </button>
        ))}
      </div>

      <div style={{ marginBottom: 24 }}>
        <div style={{ fontSize: 11, fontWeight: 600, color: T.muted, marginBottom: 12, letterSpacing: "0.05em", textTransform: "uppercase" }}>UTILIZATION</div>
        {cards.length === 0 && <div style={{ color: T.muted, fontSize: 13, padding: "12px 0" }}>No cards added yet. Go to Setup to add your cards.</div>}
        {cards.map((card) => {
          const txns = getCardTxns(card, selectedCatMonth);
          const spent = txns.reduce((s, t) => s + t.amount, 0);
          const pct = Math.round((spent / card.limit) * 100);
          const isExpanded = expandedCard === card.id;

          // Find latest payment for this card by bank name match
          const cardPayments = (payments || []).filter((p) => p.bank && card.name.toLowerCase().includes(p.bank));
          const latestPayment = cardPayments.sort((a, b) => new Date(b.date) - new Date(a.date))[0] || null;

          return (
            <Card key={card.id} style={{ marginBottom: 10 }}>
              <div onClick={() => setExpandedCard(isExpanded ? null : card.id)} style={{ padding: 16, cursor: "pointer" }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 12 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <div style={{ width: 36, height: 36, borderRadius: 10, background: card.color + "22", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }}>💳</div>
                    <div>
                      <div style={{ fontSize: 14, fontWeight: 600 }}>{card.name}</div>
                      <div style={{ fontSize: 11, color: T.muted }}>•••• {card.last4} · Bills {card.billingDate}th</div>
                    </div>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                    {latestPayment && (
                      <div style={{ fontSize: 11, color: T.mint, fontWeight: 600, background: T.mint + "22", padding: "2px 8px", borderRadius: 6 }}>
                        ✓ Paid {latestPayment.date}
                      </div>
                    )}
                  </div>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                  <div className="tabular" style={{ fontSize: 16, fontWeight: 700, color: pct > 90 ? T.danger : pct > 70 ? T.warning : T.text }}>{fmt(spent)}</div>
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    <div style={{ fontSize: 11, color: T.muted }}>of {fmt(card.limit)} · {pct}%</div>
                    <button onClick={(e) => { e.stopPropagation(); onAddSpend(card.id); }}
                      style={{ background: T.accentDim, border: "1px solid " + T.accent + "44", color: T.accent, borderRadius: 6, padding: "3px 8px", cursor: "pointer", fontSize: 11, fontWeight: 600 }}>+ Spend</button>
                  </div>
                </div>
                <ProgressBar value={spent} max={card.limit} color={card.color} />
              </div>
              {isExpanded && (
                <div style={{ borderTop: "1px solid " + T.border, padding: "0 16px 16px" }}>
                  <div style={{ paddingTop: 12 }}>
                    <div style={{ fontSize: 11, color: T.muted, marginBottom: 8 }}>{getMonthLabel(selectedCatMonth)} TRANSACTIONS</div>
                    {txns.length === 0
                      ? <div style={{ fontSize: 12, color: T.muted, padding: "8px 0" }}>No transactions</div>
                      : txns.sort((a, b) => new Date(b.date) - new Date(a.date)).map((t) => {
                          const cat = categories.find((c) => c.id === t.categoryId);
                          return (
                            <div key={t.id} onClick={() => onEditTxn(t)}
                              style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid " + T.border, cursor: "pointer" }}>
                              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                                <span style={{ fontSize: 16 }}>{cat?.icon}</span>
                                <div>
                                  <div style={{ fontSize: 13 }}>{t.note || cat?.name}</div>
                                  <div style={{ fontSize: 11, color: T.muted }}>{t.date} · tap to edit</div>
                                </div>
                              </div>
                              <div className="tabular" style={{ fontSize: 14, fontWeight: 600, color: T.danger }}>-{fmt(t.amount)}</div>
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
          <div style={{ fontSize: 11, fontWeight: 600, color: T.muted, letterSpacing: "0.05em", textTransform: "uppercase" }}>CATEGORY BUDGETS</div>
        </div>
        {(() => {
          // Card-only transactions for selected month using billing cycle
          const monthCardTxns = transactions.filter((t) =>
            t.source === "card" && getTxnCycleMonth(t, cards) === selectedCatMonth
          );
          const catsWithSpend = categories.filter((c) =>
            !c.salaryOnly && monthCardTxns.some((t) => t.categoryId === c.id)
          );
          if (catsWithSpend.length === 0) {
            return <div style={{ color: T.muted, fontSize: 13, padding: "8px 0" }}>No card spends in {getMonthLabel(selectedCatMonth)}</div>;
          }
          return catsWithSpend.map((cat) => {
            const txns = monthCardTxns.filter((t) => t.categoryId === cat.id);
            const spent = txns.reduce((s, t) => s + t.amount, 0);
            const isExpanded = expandedCat === cat.id;
            return (
              <Card key={cat.id} style={{ marginBottom: 10 }}>
                <div onClick={() => setExpandedCat(isExpanded ? null : cat.id)} style={{ padding: 16, cursor: "pointer" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10 }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                      <div style={{ width: 32, height: 32, borderRadius: 8, background: cat.color + "22", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 16 }}>{cat.icon}</div>
                      <div style={{ fontSize: 14, fontWeight: 500 }}>{cat.name}</div>
                    </div>
                    <div className="tabular" style={{ fontSize: 13, color: T.muted }}>
                      {cat.budget > 0 ? fmt(spent) + " / " + fmt(cat.budget) : fmt(spent)}
                    </div>
                  </div>
                  {cat.budget > 0 && <ProgressBar value={spent} max={cat.budget} color={cat.color} />}
                </div>
                {isExpanded && (
                  <div style={{ borderTop: "1px solid " + T.border, padding: "12px 16px 16px" }}>
                    {txns.length === 0
                      ? <div style={{ fontSize: 12, color: T.muted }}>No card transactions</div>
                      : txns.sort((a, b) => new Date(b.date) - new Date(a.date)).map((t) => {
                          const c = cards.find((cd) => cd.id === t.cardId);
                          return (
                            <div key={t.id} onClick={() => onEditTxn(t)}
                              style={{ display: "flex", justifyContent: "space-between", padding: "8px 0", borderBottom: "1px solid " + T.border, cursor: "pointer" }}>
                              <div>
                                <div style={{ fontSize: 13 }}>{t.note || cat.name}</div>
                                <div style={{ fontSize: 11, color: T.muted }}>{t.date} · {c ? c.name : ""} · tap to edit</div>
                              </div>
                              <div className="tabular" style={{ fontSize: 14, fontWeight: 600, color: T.danger }}>-{fmt(t.amount)}</div>
                            </div>
                          );
                        })}
                  </div>
                )}
              </Card>
            );
          });
        })()}
      </div>

      <div>
        <div style={{ fontSize: 11, fontWeight: 600, color: T.muted, marginBottom: 12, letterSpacing: "0.05em", textTransform: "uppercase" }}>CARD-WISE BREAKDOWN</div>
        <select value={selectedCard} onChange={(e) => setSelectedCard(e.target.value)}
          style={{ width: "100%", background: T.raised, border: "1px solid " + T.border, borderRadius: 12, padding: "12px 16px", color: T.text, fontSize: 14, outline: "none", marginBottom: 16, colorScheme: "dark" }}>
          <option value="all">All Cards</option>
          {cards.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <MonthScroller months={months} currentMonth={calendarMonth}
          renderMonth={(mk) => {
            const filtered = selectedCard === "all"
              ? transactions.filter((t) => t.source === "card" && getTxnCycleMonth(t, cards) === mk)
              : (() => { const card = cards.find((c) => c.id === selectedCard); return card ? getCardTxns(card, mk) : []; })();
            return (
              <Card style={{ padding: 16 }}>
                <div style={{ fontSize: 12, color: T.muted, marginBottom: 12 }}>{getMonthLabel(mk)}</div>
                {filtered.length === 0 && <div style={{ color: T.muted, fontSize: 12 }}>No transactions</div>}
                {categories.map((cat) => {
                  const spent = filtered.filter((t) => t.categoryId === cat.id).reduce((s, t) => s + t.amount, 0);
                  if (spent === 0) return null;
                  const total = filtered.reduce((s, t) => s + t.amount, 0);
                  return (
                    <div key={cat.id} style={{ marginBottom: 12 }}>
                      <div style={{ display: "flex", justifyContent: "space-between", marginBottom: 4 }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13 }}><span>{cat.icon}</span> {cat.name}</div>
                        <div className="tabular" style={{ fontSize: 13, color: T.muted }}>{fmt(spent)}</div>
                      </div>
                      <ProgressBar value={spent} max={total} color={cat.color} />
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
  const [newCat, setNewCat] = useState({ name: "", color: "#7C6EF8", icon: "🏷️", budget: "" });
  const [newCard, setNewCard] = useState({ name: "", last4: "", limit: "", billingDate: "", color: "#7C6EF8" });
  const [showAddCat, setShowAddCat] = useState(false);
  const [showAddCard, setShowAddCard] = useState(false);

  return (
    <div style={{ height: "100%", overflowY: "auto", padding: "16px 16px 100px" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", marginBottom: 24 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 4 }}>Setup</h1>
          <div style={{ fontSize: 13, color: T.muted }}>Categories & cards</div>
        </div>
        <div style={{ textAlign: "right" }}>
          <div style={{ fontSize: 11, color: T.muted, marginBottom: 6 }}>{user?.email}</div>
          <button onClick={onSignOut} style={{ background: T.danger + "11", border: "1px solid " + T.danger + "22", color: T.danger, borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 12 }}>Sign out</button>
        </div>
      </div>

      <div style={{ marginBottom: 32 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: T.muted, letterSpacing: "0.05em", textTransform: "uppercase" }}>CATEGORIES</div>
          <button onClick={() => setShowAddCat(true)} style={{ background: T.accentDim, border: "1px solid " + T.accent + "44", color: T.accent, borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>+ Add</button>
        </div>
        {categories.map((cat) => (
          <Card key={cat.id} style={{ marginBottom: 8, padding: 14 }}>
            {editCat?.id === cat.id ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <div style={{ display: "flex", gap: 8 }}>
                  <input value={editCat.icon} onChange={(e) => setEditCat((p) => ({ ...p, icon: e.target.value }))} style={{ width: 48, background: T.raised, border: "1px solid " + T.border, borderRadius: 8, padding: "8px", color: T.text, fontSize: 18, textAlign: "center", outline: "none" }} />
                  <input value={editCat.name} onChange={(e) => setEditCat((p) => ({ ...p, name: e.target.value }))} placeholder="Name" style={{ flex: 1, background: T.raised, border: "1px solid " + T.border, borderRadius: 8, padding: "8px 12px", color: T.text, fontSize: 14, outline: "none" }} />
                  <input value={editCat.budget} onChange={(e) => setEditCat((p) => ({ ...p, budget: e.target.value }))} placeholder="Budget" type="number" style={{ width: 90, background: T.raised, border: "1px solid " + T.border, borderRadius: 8, padding: "8px 10px", color: T.text, fontSize: 14, outline: "none" }} />
                </div>
                <ColorPicker value={editCat.color} onChange={(c) => setEditCat((p) => ({ ...p, color: c }))} />
                {/* Salary Only Toggle */}
                <div onClick={() => setEditCat((p) => ({ ...p, salaryOnly: !p.salaryOnly }))}
                  style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 12px", background: T.raised, borderRadius: 10, border: "1px solid " + (editCat.salaryOnly ? T.mint + "55" : T.border), cursor: "pointer" }}>
                  <div>
                    <div style={{ fontSize: 13, fontWeight: 500, color: editCat.salaryOnly ? T.mint : T.text }}>Salary only</div>
                    <div style={{ fontSize: 11, color: T.muted, marginTop: 2 }}>Only appears in Salary page, not Cards</div>
                  </div>
                  <div style={{ width: 40, height: 22, borderRadius: 99, background: editCat.salaryOnly ? T.mint : T.border, position: "relative", transition: "background 0.2s", flexShrink: 0 }}>
                    <div style={{ position: "absolute", top: 3, left: editCat.salaryOnly ? 21 : 3, width: 16, height: 16, borderRadius: 99, background: T.white, transition: "left 0.2s" }} />
                  </div>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={() => { setCategories((p) => p.map((c) => c.id === editCat.id ? { ...editCat, budget: parseFloat(editCat.budget) || 0 } : c)); setEditCat(null); }}
                    style={{ flex: 1, background: T.accent, border: "none", color: T.white, borderRadius: 8, padding: "10px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>Save</button>
                  <button onClick={() => setEditCat(null)} style={{ background: T.raised, border: "1px solid " + T.border, color: T.muted, borderRadius: 8, padding: "10px 16px", cursor: "pointer", fontSize: 13 }}>Cancel</button>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: cat.color + "22", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>{cat.icon}</div>
                <div style={{ flex: 1 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                    <div style={{ fontSize: 14, fontWeight: 500 }}>{cat.name}</div>
                    {cat.salaryOnly && <div style={{ fontSize: 9, fontWeight: 700, color: T.mint, background: T.mint + "22", padding: "2px 6px", borderRadius: 4 }}>SALARY</div>}
                  </div>
                  <div className="tabular" style={{ fontSize: 11, color: T.muted }}>Budget: {fmt(cat.budget || 0)}/mo</div>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={() => setEditCat({ ...cat, budget: cat.budget?.toString() || "" })} style={{ background: T.raised, border: "1px solid " + T.border, color: T.muted, borderRadius: 8, padding: "6px 10px", cursor: "pointer", fontSize: 12 }}>Edit</button>
                  <button onClick={() => setCategories((p) => p.filter((c) => c.id !== cat.id))} style={{ background: T.danger + "11", border: "1px solid " + T.danger + "22", color: T.danger, borderRadius: 8, padding: "6px 10px", cursor: "pointer", fontSize: 12 }}>Del</button>
                </div>
              </div>
            )}
          </Card>
        ))}
        {showAddCat && (
          <Card style={{ padding: 14, border: "1px solid " + T.accent + "44" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ fontSize: 12, color: T.accent, fontWeight: 600 }}>New Category</div>
              <div style={{ display: "flex", gap: 8 }}>
                <input value={newCat.icon} onChange={(e) => setNewCat((p) => ({ ...p, icon: e.target.value }))} style={{ width: 48, background: T.raised, border: "1px solid " + T.border, borderRadius: 8, padding: "8px", color: T.text, fontSize: 18, textAlign: "center", outline: "none" }} />
                <input value={newCat.name} onChange={(e) => setNewCat((p) => ({ ...p, name: e.target.value }))} placeholder="Category name" style={{ flex: 1, background: T.raised, border: "1px solid " + T.border, borderRadius: 8, padding: "8px 12px", color: T.text, fontSize: 14, outline: "none" }} />
                <input value={newCat.budget} onChange={(e) => setNewCat((p) => ({ ...p, budget: e.target.value }))} placeholder="₹ Budget" type="number" style={{ width: 90, background: T.raised, border: "1px solid " + T.border, borderRadius: 8, padding: "8px 10px", color: T.text, fontSize: 14, outline: "none" }} />
              </div>
              <ColorPicker value={newCat.color} onChange={(c) => setNewCat((p) => ({ ...p, color: c }))} />
              {/* Salary Only Toggle */}
              <div onClick={() => setNewCat((p) => ({ ...p, salaryOnly: !p.salaryOnly }))}
                style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "10px 12px", background: T.raised, borderRadius: 10, border: "1px solid " + (newCat.salaryOnly ? T.mint + "55" : T.border), cursor: "pointer" }}>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 500, color: newCat.salaryOnly ? T.mint : T.text }}>Salary only</div>
                  <div style={{ fontSize: 11, color: T.muted, marginTop: 2 }}>Only appears in Salary page, not Cards</div>
                </div>
                <div style={{ width: 40, height: 22, borderRadius: 99, background: newCat.salaryOnly ? T.mint : T.border, position: "relative", transition: "background 0.2s", flexShrink: 0 }}>
                  <div style={{ position: "absolute", top: 3, left: newCat.salaryOnly ? 21 : 3, width: 16, height: 16, borderRadius: 99, background: T.white, transition: "left 0.2s" }} />
                </div>
              </div>
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => { if (!newCat.name) return; setCategories((p) => [...p, { ...newCat, id: "c" + Date.now(), budget: parseFloat(newCat.budget) || 0 }]); setNewCat({ name: "", color: "#7C6EF8", icon: "🏷️", budget: "" }); setShowAddCat(false); }}
                  style={{ flex: 1, background: T.accent, border: "none", color: T.white, borderRadius: 8, padding: "10px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>Add Category</button>
                <button onClick={() => setShowAddCat(false)} style={{ background: T.raised, border: "1px solid " + T.border, color: T.muted, borderRadius: 8, padding: "10px 16px", cursor: "pointer", fontSize: 13 }}>Cancel</button>
              </div>
            </div>
          </Card>
        )}
      </div>

      <div>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
          <div style={{ fontSize: 11, fontWeight: 600, color: T.muted, letterSpacing: "0.05em", textTransform: "uppercase" }}>CREDIT CARDS</div>
          <button onClick={() => setShowAddCard(true)} style={{ background: T.accentDim, border: "1px solid " + T.accent + "44", color: T.accent, borderRadius: 8, padding: "6px 12px", cursor: "pointer", fontSize: 12, fontWeight: 600 }}>+ Add</button>
        </div>
        {cards.map((card) => (
          <Card key={card.id} style={{ marginBottom: 8, padding: 14 }}>
            {editCard?.id === card.id ? (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <input value={editCard.name} onChange={(e) => setEditCard((p) => ({ ...p, name: e.target.value }))} placeholder="Card name (e.g. HDFC Regalia)" style={{ background: T.raised, border: "1px solid " + T.border, borderRadius: 8, padding: "8px 12px", color: T.text, fontSize: 14, outline: "none" }} />
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                  <div>
                    <div style={{ fontSize: 10, color: T.muted, marginBottom: 4 }}>LAST 4 DIGITS</div>
                    <input value={editCard.last4} onChange={(e) => setEditCard((p) => ({ ...p, last4: e.target.value }))} placeholder="e.g. 4521" maxLength={4} style={{ width: "100%", background: T.raised, border: "1px solid " + T.border, borderRadius: 8, padding: "8px 10px", color: T.text, fontSize: 14, outline: "none" }} />
                  </div>
                  <div>
                    <div style={{ fontSize: 10, color: T.muted, marginBottom: 4 }}>CARD LIMIT (₹)</div>
                    <input value={editCard.limit} onChange={(e) => setEditCard((p) => ({ ...p, limit: e.target.value }))} placeholder="e.g. 200000" type="number" style={{ width: "100%", background: T.raised, border: "1px solid " + T.border, borderRadius: 8, padding: "8px 10px", color: T.text, fontSize: 14, outline: "none" }} />
                  </div>
                </div>
                <div>
                  <div style={{ fontSize: 10, color: T.muted, marginBottom: 4 }}>BILLING DATE (day of month your statement generates)</div>
                  <input value={editCard.billingDate} onChange={(e) => setEditCard((p) => ({ ...p, billingDate: e.target.value }))} placeholder="e.g. 15 (means bill generates on 15th)" type="number" min={1} max={31}
                    style={{ width: "100%", background: T.raised, border: "1px solid " + T.accent + "44", borderRadius: 8, padding: "10px 12px", color: T.text, fontSize: 14, outline: "none" }} />
                  {editCard.billingDate && <div style={{ fontSize: 10, color: T.accent, marginTop: 4 }}>Cycle: {parseInt(editCard.billingDate) + 1}th prev month → {editCard.billingDate}th this month</div>}
                </div>
                <ColorPicker value={editCard.color} onChange={(c) => setEditCard((p) => ({ ...p, color: c }))} swatchSize={28} />
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={() => { setCards((p) => p.map((c) => c.id === editCard.id ? { ...editCard, limit: parseFloat(editCard.limit) || 0, billingDate: parseInt(editCard.billingDate) || 1 } : c)); setEditCard(null); }}
                    style={{ flex: 1, background: T.accent, border: "none", color: T.white, borderRadius: 8, padding: "10px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>Save</button>
                  <button onClick={() => setEditCard(null)} style={{ background: T.raised, border: "1px solid " + T.border, color: T.muted, borderRadius: 8, padding: "10px 16px", cursor: "pointer", fontSize: 13 }}>Cancel</button>
                </div>
              </div>
            ) : (
              <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <div style={{ width: 36, height: 36, borderRadius: 10, background: card.color + "22", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 18 }}>💳</div>
                <div style={{ flex: 1 }}>
                  <div style={{ fontSize: 14, fontWeight: 500 }}>{card.name}</div>
                  <div style={{ fontSize: 11, color: T.muted }}>•••• {card.last4} · Limit: {fmt(card.limit)} · Bills {card.billingDate}th</div>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                  <button onClick={() => setEditCard({ ...card, limit: card.limit?.toString(), billingDate: card.billingDate?.toString() })} style={{ background: T.raised, border: "1px solid " + T.border, color: T.muted, borderRadius: 8, padding: "6px 10px", cursor: "pointer", fontSize: 12 }}>Edit</button>
                  <button onClick={() => setCards((p) => p.filter((c) => c.id !== card.id))} style={{ background: T.danger + "11", border: "1px solid " + T.danger + "22", color: T.danger, borderRadius: 8, padding: "6px 10px", cursor: "pointer", fontSize: 12 }}>Del</button>
                </div>
              </div>
            )}
          </Card>
        ))}
        {showAddCard && (
          <Card style={{ padding: 14, border: "1px solid " + T.accent + "44" }}>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              <div style={{ fontSize: 12, color: T.accent, fontWeight: 600 }}>New Card</div>
              <input value={newCard.name} onChange={(e) => setNewCard((p) => ({ ...p, name: e.target.value }))} placeholder="Card name (e.g. HDFC Regalia)" style={{ background: T.raised, border: "1px solid " + T.border, borderRadius: 8, padding: "8px 12px", color: T.text, fontSize: 14, outline: "none" }} />
              <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                <div>
                  <div style={{ fontSize: 10, color: T.muted, marginBottom: 4 }}>LAST 4 DIGITS</div>
                  <input value={newCard.last4} onChange={(e) => setNewCard((p) => ({ ...p, last4: e.target.value }))} placeholder="e.g. 4521" maxLength={4} style={{ width: "100%", background: T.raised, border: "1px solid " + T.border, borderRadius: 8, padding: "8px 10px", color: T.text, fontSize: 14, outline: "none" }} />
                </div>
                <div>
                  <div style={{ fontSize: 10, color: T.muted, marginBottom: 4 }}>CARD LIMIT (₹)</div>
                  <input value={newCard.limit} onChange={(e) => setNewCard((p) => ({ ...p, limit: e.target.value }))} placeholder="e.g. 200000" type="number" style={{ width: "100%", background: T.raised, border: "1px solid " + T.border, borderRadius: 8, padding: "8px 10px", color: T.text, fontSize: 14, outline: "none" }} />
                </div>
              </div>
              <div>
                <div style={{ fontSize: 10, color: T.muted, marginBottom: 4 }}>BILLING DATE (day of month your statement generates)</div>
                <input value={newCard.billingDate} onChange={(e) => setNewCard((p) => ({ ...p, billingDate: e.target.value }))} placeholder="e.g. 15 (statement on 15th every month)" type="number" min={1} max={31}
                  style={{ width: "100%", background: T.raised, border: "1px solid " + T.accent + "44", borderRadius: 8, padding: "10px 12px", color: T.text, fontSize: 14, outline: "none" }} />
                {newCard.billingDate && <div style={{ fontSize: 10, color: T.accent, marginTop: 4 }}>Cycle: {parseInt(newCard.billingDate) + 1}th prev month → {newCard.billingDate}th this month</div>}
              </div>
              <ColorPicker value={newCard.color} onChange={(c) => setNewCard((p) => ({ ...p, color: c }))} swatchSize={28} />
              <div style={{ display: "flex", gap: 8 }}>
                <button onClick={() => { if (!newCard.name) return; setCards((p) => [...p, { ...newCard, id: "card" + Date.now(), limit: parseFloat(newCard.limit) || 0, billingDate: parseInt(newCard.billingDate) || 1 }]); setNewCard({ name: "", last4: "", limit: "", billingDate: "", color: "#7C6EF8" }); setShowAddCard(false); }}
                  style={{ flex: 1, background: T.accent, border: "none", color: T.white, borderRadius: 8, padding: "10px", cursor: "pointer", fontSize: 13, fontWeight: 600 }}>Add Card</button>
                <button onClick={() => setShowAddCard(false)} style={{ background: T.raised, border: "1px solid " + T.border, color: T.muted, borderRadius: 8, padding: "10px 16px", cursor: "pointer", fontSize: 13 }}>Cancel</button>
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
        <div style={{ fontSize: 56, marginBottom: 16, color: T.accent, fontWeight: 800 }}>₹</div>
        <h1 style={{ fontSize: 26, fontWeight: 800, color: T.text, marginBottom: 8 }}>Spends Tracker</h1>
        <p style={{ fontSize: 14, color: T.muted, lineHeight: 1.6 }}>Your personal finance dashboard.<br />All data synced across devices.</p>
      </div>
      <button onClick={onLogin} disabled={loading}
        style={{ display: "flex", alignItems: "center", gap: 12, background: T.surface, border: "1px solid " + T.border, borderRadius: 14, padding: "14px 24px", cursor: loading ? "not-allowed" : "pointer", color: T.text, fontSize: 15, fontWeight: 600, opacity: loading ? 0.6 : 1 }}>
        <svg width="20" height="20" viewBox="0 0 24 24">
          <path fill="#4285F4" d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
          <path fill="#34A853" d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
          <path fill="#FBBC05" d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
          <path fill="#EA4335" d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
        </svg>
        {loading ? "Signing in…" : "Continue with Google"}
      </button>
      <p style={{ fontSize: 11, color: T.muted, textAlign: "center", lineHeight: 1.6, maxWidth: 280 }}>Your data is stored privately in Firebase under your Google account.</p>
    </div>
  );
}

function LoadingScreen() {
  return (
    <div style={{ height: "100dvh", display: "flex", alignItems: "center", justifyContent: "center", background: T.bg, flexDirection: "column", gap: 16 }}>
      <div style={{ fontSize: 40, color: T.accent, fontWeight: 800 }}>₹</div>
      <div style={{ fontSize: 13, color: T.muted }}>Loading your data…</div>
    </div>
  );
}

// ─── BOTTOM NAV ───────────────────────────────────────────────────────────────
const NAV_ITEMS = [
  { id: "home", label: "Home", icon: "⬡" },
  { id: "salary", label: "Salary", icon: "💰" },
  { id: "cards", label: "Cards", icon: "💳" },
  { id: "setup", label: "Setup", icon: "⚙️" },
];

// ─── ERROR BOUNDARY — catches runtime crashes and shows error instead of blank screen ──
export class ErrorBoundary extends Component {
  constructor(props) { super(props); this.state = { error: null }; }
  static getDerivedStateFromError(e) { return { error: e }; }
  componentDidCatch(e, info) { console.error("App crashed:", e, info); }
  render() {
    if (this.state.error) {
      return (
        <div style={{ background: "#0A0A0F", color: "#F0F0FF", padding: 24, height: "100dvh", fontFamily: "sans-serif" }}>
          <div style={{ fontSize: 18, fontWeight: 700, color: "#EF4444", marginBottom: 12 }}>Something went wrong</div>
          <div style={{ fontSize: 13, color: "#6B6B8A", marginBottom: 16 }}>{this.state.error?.message}</div>
          <button onClick={() => window.location.reload()}
            style={{ background: "#7C6EF8", border: "none", color: "white", padding: "12px 24px", borderRadius: 10, cursor: "pointer", fontSize: 14 }}>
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
    return () => { unsubStaging(); unsubPayments(); };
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
    for (const cat of updated) await setDoc(userDoc(user.uid, "categories", cat.id), cat);
    for (const cat of categories) { if (!updated.find((c) => c.id === cat.id)) await deleteDoc(userDoc(user.uid, "categories", cat.id)); }
  };

  const handleSetCards = async (updater) => {
    const updated = typeof updater === "function" ? updater(cards) : updater;
    for (const card of updated) await setDoc(userDoc(user.uid, "cards", card.id), card);
    for (const card of cards) { if (!updated.find((c) => c.id === card.id)) await deleteDoc(userDoc(user.uid, "cards", card.id)); }
  };

  const handleSetSalary = async (updater) => {
    const updated = typeof updater === "function" ? updater(salary) : updater;
    for (const [monthKey, amount] of Object.entries(updated)) {
      if (salary[monthKey] !== amount) await setDoc(userDoc(user.uid, "salary", monthKey), { amount, updatedAt: serverTimestamp() });
    }
  };

  const handleConfirmStaging = async (item) => {
    const txnId = "t" + Date.now();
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
      <div style={{ height: "100dvh", display: "flex", flexDirection: "column", background: T.bg, maxWidth: 430, margin: "0 auto", position: "relative" }}>
        <div style={{ paddingTop: "env(safe-area-inset-top, 12px)", background: T.bg }} />
        <div style={{ flex: 1, overflow: "hidden", position: "relative" }}>
          {page === "home" && <HomePage transactions={transactions} categories={categories} salary={salary} cards={cards} onEditTxn={(t) => { setEditTxn(t); setShowAddSheet(true); }} />}
          {page === "salary" && <SalaryPage transactions={transactions} categories={categories} salary={salary} setSalary={handleSetSalary} staging={staging} cards={cards} onConfirmStaging={handleConfirmStaging} onDiscardStaging={handleDiscardStaging} onEditTxn={(t) => { setEditTxn(t); setShowAddSheet(true); }} />}
          {page === "cards" && <CardsPage transactions={transactions} categories={categories} cards={cards} payments={payments} onAddSpend={(cardId) => { setDefaultCardId(cardId); setEditTxn(null); setShowAddSheet(true); }} onEditTxn={(t) => { setEditTxn(t); setShowAddSheet(true); }} />}
          {page === "setup" && <SetupPage categories={categories} setCategories={handleSetCategories} cards={cards} setCards={handleSetCards} onSignOut={signOutUser} user={user} />}
        </div>
        <div style={{ position: "relative", background: T.surface, borderTop: "1px solid " + T.border, paddingBottom: "env(safe-area-inset-bottom, 8px)", display: "flex", alignItems: "center", justifyContent: "space-around", zIndex: 50, height: 64 }}>
          {/* Home */}
          <button onClick={() => setPage("home")} style={{ flex: 1, background: "none", border: "none", padding: "8px 0 6px", display: "flex", flexDirection: "column", alignItems: "center", gap: 3, cursor: "pointer", color: page === "home" ? T.accent : T.muted }}>
            <span style={{ fontSize: 22 }}>⬡</span>
            <span style={{ fontSize: 10, fontWeight: page === "home" ? 600 : 400 }}>Home</span>
          </button>
          {/* Salary */}
          <button onClick={() => setPage("salary")} style={{ flex: 1, background: "none", border: "none", padding: "8px 0 6px", display: "flex", flexDirection: "column", alignItems: "center", gap: 3, cursor: "pointer", color: page === "salary" ? T.accent : T.muted, position: "relative" }}>
            <span style={{ fontSize: 22 }}>💰</span>
            <span style={{ fontSize: 10, fontWeight: page === "salary" ? 600 : 400 }}>Salary</span>
            {staging.length > 0 && (
              <div style={{ position: "absolute", top: 6, right: "18%", width: 16, height: 16, borderRadius: 99, background: T.warning, color: "#000", fontSize: 9, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center" }}>{staging.length}</div>
            )}
          </button>
          {/* Plus button center */}
          <div style={{ flex: 1, display: "flex", justifyContent: "center", alignItems: "center" }}>
            <button onClick={() => { setEditTxn(null); setShowAddSheet(true); }}
              style={{ width: 52, height: 52, borderRadius: 16, border: "none", background: "linear-gradient(135deg, " + T.accent + ", #5A4FD4)", color: T.white, fontSize: 28, cursor: "pointer", boxShadow: "0 4px 20px " + T.accent + "55", display: "flex", alignItems: "center", justifyContent: "center", marginBottom: 16 }}>+</button>
          </div>
          {/* Cards */}
          <button onClick={() => setPage("cards")} style={{ flex: 1, background: "none", border: "none", padding: "8px 0 6px", display: "flex", flexDirection: "column", alignItems: "center", gap: 3, cursor: "pointer", color: page === "cards" ? T.accent : T.muted }}>
            <span style={{ fontSize: 22 }}>💳</span>
            <span style={{ fontSize: 10, fontWeight: page === "cards" ? 600 : 400 }}>Cards</span>
          </button>
          {/* Setup */}
          <button onClick={() => setPage("setup")} style={{ flex: 1, background: "none", border: "none", padding: "8px 0 6px", display: "flex", flexDirection: "column", alignItems: "center", gap: 3, cursor: "pointer", color: page === "setup" ? T.accent : T.muted }}>
            <span style={{ fontSize: 22 }}>⚙️</span>
            <span style={{ fontSize: 10, fontWeight: page === "setup" ? 600 : 400 }}>Setup</span>
          </button>
        </div>
      </div>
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