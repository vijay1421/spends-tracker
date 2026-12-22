const GMAIL_LABEL           = "bank-transactions";
const PROCESSED_LABEL       = "bank-processed"; // script moves emails here after reading

// Supported bank senders — add ALL of these to your Gmail filter, separated by |:
// Transaction alerts:
// alerts@axis.bank.in|onlinesbicard@sbicard.com|credit_cards@icici.bank.in|alerts@hdfcbank.bank.in|transactionalert@indusind.com|cardnet@billdesk.in
// Statement emails (add these too):
// creditcard.estatements@indusind.com|Emailstatements.cards@hdfcbank.bank.in

// ─── BILLING DATES (day of month each card's statement generates) ────────────
// Used only on the FIRST run to decide how far back to look.
// After the first run, the script remembers and only processes new emails.
const CARD_BILLING_DATES = {
  axis: 10,
  hdfc: 14,
  indusind: 15,
  sbi: 22,
  icici: 25,
};

// Script properties key used to track first-run state
const FIRST_RUN_KEY = "spendsTracker_firstRunDone";

// ─── KEYWORD → CATEGORY MAPPING ──────────────────────────────────────────────
// Add more keywords as you discover merchants
// All keywords are lowercase — matching is case-insensitive
const CATEGORY_RULES = [
  { keywords: ["swiggy", "zomato", "dominos", "mcdonalds", "kfc", "pizza", "burger", "food", "cafe", "restaurant", "eat"], category: "Food" },
  { keywords: ["uber", "ola", "rapido", "irctc", "indigo", "makemytrip", "goibibo", "flight", "train", "bus", "metro"], category: "Travel" },
  { keywords: ["amazon", "flipkart", "myntra", "ajio", "nykaa", "meesho", "snapdeal", "shopping", "mall", "store"], category: "Shopping" },
  { keywords: ["electricity", "bescom", "bwssb", "jio", "airtel", "vodafone", "vi", "internet", "bill", "recharge", "broadband"], category: "Bills" },
  { keywords: ["apollo", "practo", "netmeds", "medplus", "pharmacy", "hospital", "clinic", "doctor", "health", "medicine"], category: "Health" },
  { keywords: ["netflix", "spotify", "hotstar", "prime", "youtube", "bookmyshow", "pvr", "inox", "steam", "gaming"], category: "Entertainment" },
  { keywords: ["bigbasket", "blinkit", "zepto", "dmart", "reliance", "more", "grocery", "vegetables", "fruits", "supermarket"], category: "Groceries" },
];

// ─── DATE HELPER — calculate earliest date to process on first run ───────────
function getEarliestProcessDate() {
  const props = PropertiesService.getScriptProperties();
  const firstRunDone = props.getProperty(FIRST_RUN_KEY);

  if (firstRunDone) {
    // Not first run — no date restriction, process everything currently labeled
    return null;
  }

  // First run — find the earliest "last billing date" across all cards
  // so we capture the full current billing cycle for every card
  const today = new Date();
  let earliestDate = null;

  for (const bank in CARD_BILLING_DATES) {
    const billDay = CARD_BILLING_DATES[bank];
    // Last billing date = most recent occurrence of billDay on or before today
    let lastBillDate = new Date(today.getFullYear(), today.getMonth(), billDay);
    if (lastBillDate > today) {
      // billing day hasn't happened yet this month — go to previous month
      lastBillDate = new Date(today.getFullYear(), today.getMonth() - 1, billDay);
    }
    // The cycle started the day AFTER the previous billing date (1 cycle back)
    const cycleStart = new Date(lastBillDate);
    cycleStart.setMonth(cycleStart.getMonth() - 1);
    cycleStart.setDate(cycleStart.getDate() + 1);

    if (!earliestDate || cycleStart < earliestDate) {
      earliestDate = cycleStart;
    }
  }

  Logger.log("First run detected. Earliest date to process: " + earliestDate.toDateString());
  return earliestDate;
}

function markFirstRunDone() {
  PropertiesService.getScriptProperties().setProperty(FIRST_RUN_KEY, "true");
}

// ─── SHARED NON-SPEND EMAIL DETECTOR ──────────────────────────────────────────
// Used by main loop and reprocess functions to skip bill payments, statements,
// credits, refunds, and promotional emails that aren't actual spends.
const SKIP_KEYWORDS = [
  "was credited",
  "payment of inr", "payment received", "payment confirmation",
  "bill paid", "bill payment", "bill due", "bill generated",
  "statement generated", "amount due", "minimum amount due",
  "thank you for your payment", "due date", "switch to digital",
  "go digital", "auto-debit", "autopay",
  "reward points", "cashback credited", "refund",
  "converted to emi", "emi has been created",
];
function isNonSpendEmail(subject, body) {
  const subjectLower = (subject || "").toLowerCase();
  const bodyLower = (body || "").toLowerCase();
  return SKIP_KEYWORDS.some((kw) => bodyLower.includes(kw) || subjectLower.includes(kw));
}

// ─── MAIN FUNCTION (triggered every 30 mins) ──────────────────────────────────
function processAxisBankEmails() {
  const label = GmailApp.getUserLabelByName(GMAIL_LABEL);
  if (!label) {
    Logger.log("Label '" + GMAIL_LABEL + "' not found. Create it in Gmail first.");
    return;
  }

  let processedLabel = GmailApp.getUserLabelByName(PROCESSED_LABEL);
  if (!processedLabel) {
    processedLabel = GmailApp.createLabel(PROCESSED_LABEL);
  }

  const earliestDate = getEarliestProcessDate();
  const isFirstRun = earliestDate !== null;

  const threads = label.getThreads();
  Logger.log("Found " + threads.length + " threads to process" + (isFirstRun ? " (FIRST RUN — filtering by billing cycle)" : ""));

  let processed = 0;
  let skipped = 0;
  let skippedTooOld = 0;

  for (const thread of threads) {
    const messages = thread.getMessages();
    let allMessagesHandled = true;

    for (const message of messages) {
      const msgId = message.getId();
      const from = message.getFrom();
      const subject = message.getSubject();
      const date = message.getDate();

      const fromLower = from.toLowerCase();

      // Only process known bank emails
      if (!fromLower.includes("alerts@axis.bank.in") &&
          !fromLower.includes("onlinesbicard@sbicard.com") &&
          !fromLower.includes("icicibank.com") &&
          !fromLower.includes("icici.bank.in") &&
          !fromLower.includes("hdfcbank.bank.in") &&
          !fromLower.includes("transactionalert@indusind.com") &&
          !fromLower.includes("estatements@indusind.com") &&
          !fromLower.includes("emailstatements.cards@hdfcbank") &&
          !fromLower.includes("cardnet@billdesk.in")) {
        Logger.log("Skipping non-bank email from: " + from);
        skipped++;
        continue;
      }

      // First-run date filter — skip emails older than the earliest billing cycle start
      if (isFirstRun && date < earliestDate) {
        Logger.log("Skipping (older than billing cycle start): " + subject + " | Date: " + date.toDateString());
        skippedTooOld++;
        continue;
      }

      // Get plain body; fall back to stripped HTML if plain text is empty/too short
      // (some banks, e.g. IndusInd, send HTML-only emails with no usable plain text)
      let body = message.getPlainBody();
      if (!body || body.trim().length < 50) {
        body = stripHtml(message.getBody());
      }

      // Guard against empty/missing email body
      if (!body || typeof body !== "string" || body.trim().length === 0) {
        Logger.log("⚠ Empty body, skipping. Subject: " + subject + " | From: " + from);
        skipped++;
        continue;
      }

      try {
        let parsed = null;
        const subjectLower = subject.toLowerCase();
        const bodyLower = body.toLowerCase();

        // ── Route payment confirmation emails → write to /payments collection ──
        const isPaymentEmail = [
          "payment of inr", "payment received", "payment confirmation",
          "thank you for your payment", "bill paid", "bill payment",
          "auto-debit", "autopay", "card bill payment was successful",
        ].some((kw) => bodyLower.includes(kw) || subjectLower.includes(kw));

        if (isPaymentEmail) {
          const payment = parsePaymentEmail(body, date, from);
          if (payment) {
            writePaymentToFirestore(payment);
            Logger.log("✅ Payment recorded: ₹" + payment.amount + " for " + payment.bank + " (" + (payment.cardLast4 || "unknown") + ") on " + payment.date);
          } else {
            Logger.log("⚠ Payment email detected but could not parse: " + subject);
            allMessagesHandled = false;
          }
          continue;
        }

        // ── Skip statement, promo, credit emails ──
        const isSkippable = [
          "statement generated", "bill generated", "amount due",
          "minimum amount due", "bill due", "due date", "total due",
          "credit card statement", "estatement", "e-statement",
          "switch to digital", "go digital", "converted to emi",
          "emi has been created", "refund", "cashback credited",
          "reward points", "fuel surcharge", "reversal", "was credited",
        ].some((kw) => bodyLower.includes(kw) || subjectLower.includes(kw));

        if (isSkippable) {
          Logger.log("Skipping non-spend email: " + subject);
          skipped++;
          continue;
        }

        // Detect Axis credit card email
        if (fromLower.includes("alerts@axis.bank.in") &&
            (bodyLower.includes("axis bank credit card") ||
             bodyLower.includes("credit card no") ||
             subjectLower.includes("credit card") ||
             subjectLower.includes("spent on credit card"))) {
          parsed = parseCreditCardEmail(body, date, msgId);
          Logger.log("Detected: AXIS CREDIT CARD email");

        // Detect SBI Card email (includes co-branded like BPCL SBI Card)
        } else if (fromLower.includes("onlinesbicard@sbicard.com") ||
                   fromLower.includes("sbicard") ||
                   subjectLower.includes("sbi card")) {
          parsed = parseSBICardEmail(body, date, msgId);
          Logger.log("Detected: SBI CARD email");

        // Detect ICICI Card email
        } else if (fromLower.includes("icicibank.com") ||
                   fromLower.includes("icici.bank.in") ||
                   subjectLower.includes("icici bank credit card") ||
                   subjectLower.includes("icici bank debit card")) {
          parsed = parseICICICardEmail(body, date, msgId);
          Logger.log("Detected: ICICI CARD email");

        // Detect HDFC Card email
        } else if (fromLower.includes("hdfcbank.bank.in") ||
                   subjectLower.includes("hdfc")) {
          parsed = parseHDFCEmail(body, date, msgId);
          Logger.log("Detected: HDFC CARD email");

        // Detect IndusInd Card email
        } else if (fromLower.includes("transactionalert@indusind.com") ||
                   subjectLower.includes("indusind")) {
          parsed = parseIndusIndEmail(body, date, msgId);
          Logger.log("Detected: INDUSIND CARD email");

        // Detect Axis account debit email
        } else if (fromLower.includes("alerts@axis.bank.in") &&
                   (bodyLower.includes("debited from your a/c") ||
                    bodyLower.includes("was debited") ||
                    subjectLower.includes("was debited") ||
                    subjectLower.includes("debited from"))) {
          parsed = parseAccountDebitEmail(body, date, msgId);
          Logger.log("Detected: AXIS ACCOUNT DEBIT email");

        } else {
          Logger.log("Unknown email format, skipping: " + subject);
          Logger.log("From: " + from);
          Logger.log("Body preview: " + body.substring(0, 200));
          skipped++;
          continue;
        }

        if (parsed) {
          writeToFirestore(parsed);
          processed++;
          Logger.log("✅ Processed: " + parsed.merchant + " — ₹" + parsed.amount + " on " + parsed.date);
        } else {
          Logger.log("⚠ Parsed returned null for: " + subject);
          allMessagesHandled = false;
        }
      } catch (e) {
        allMessagesHandled = false;
        Logger.log("❌ Error processing email: " + e.toString());
        Logger.log("Subject: " + subject);
        Logger.log("Body preview: " + (body ? body.substring(0, 300) : "(no body)"));
      }
    }

    if (allMessagesHandled) {
      thread.removeLabel(label);
      thread.addLabel(processedLabel);
    } else {
      Logger.log("Keeping label on thread due to unparsed/failed message: " + thread.getFirstMessageSubject());
    }
  }

  if (isFirstRun) {
    markFirstRunDone();
    Logger.log("🎉 First run complete — future runs will process all new labeled emails without date filtering.");
  }

  Logger.log("Done. Processed: " + processed + " | Skipped: " + skipped + " | Skipped (too old, first run): " + skippedTooOld);
}

// ─── RESET FIRST-RUN FLAG (run manually if you want to re-trigger billing-date filtering) ──
function resetFirstRunFlag() {
  PropertiesService.getScriptProperties().deleteProperty(FIRST_RUN_KEY);
  Logger.log("First-run flag reset. Next run will use billing-date filtering again.");
}

// ─── REPROCESS INDUSIND EMAILS ONLY, FROM A SPECIFIC DATE ─────────────────────
function reprocessIndusIndOnly() {
  const SINCE_DATE = "2026/05/16"; // yyyy/mm/dd — change this if needed

  const query = "from:transactionalert@indusind.com after:" + SINCE_DATE;
  const threads = GmailApp.search(query);
  Logger.log("Found " + threads.length + " IndusInd threads since " + SINCE_DATE);

  let processed = 0;
  let skipped = 0;

  for (const thread of threads) {
    const messages = thread.getMessages();
    for (const message of messages) {
      const msgId = message.getId();
      const from = message.getFrom();
      const subject = message.getSubject();
      const date = message.getDate();

      if (!from.toLowerCase().includes("transactionalert@indusind.com")) {
        continue;
      }

      let body = message.getPlainBody();
      if (!body || body.trim().length < 50) {
        const html = message.getBody();
        body = stripHtml(html);
        Logger.log("Plain body too short, using stripped HTML instead. Length: " + body.length);
      }

      if (!body || typeof body !== "string" || body.trim().length === 0) {
        Logger.log("⚠ Empty body (both plain and HTML), skipping. Subject: " + subject);
        skipped++;
        continue;
      }

      if (isNonSpendEmail(subject, body)) {
        Logger.log("Skipping non-spend email (bill/payment/promo): " + subject);
        skipped++;
        continue;
      }

      try {
        const parsed = parseIndusIndEmail(body, date, msgId);
        if (parsed) {
          writeToFirestore(parsed);
          processed++;
          Logger.log("✅ Processed: " + parsed.merchant + " — ₹" + parsed.amount + " on " + parsed.date);
        } else {
          Logger.log("⚠ Parsed returned null for: " + subject);
          skipped++;
        }
      } catch (e) {
        Logger.log("❌ Error processing email: " + e.toString());
        Logger.log("Subject: " + subject);
      }
    }
  }

  Logger.log("IndusInd reprocess done. Processed: " + processed + " | Skipped: " + skipped);
  Logger.log("Note: this does NOT move any Gmail labels — your existing labels are untouched.");
}

// ─── STRIP HTML TAGS — fallback for emails with empty/broken plain text body ──
function stripHtml(html) {
  if (!html) return "";
  let text = html;
  text = text.replace(/<script[\s\S]*?<\/script>/gi, "");
  text = text.replace(/<style[\s\S]*?<\/style>/gi, "");
  text = text.replace(/<\/(p|div|tr|br|li|h[1-6])\s*>/gi, "\n");
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<[^>]+>/g, " ");
  text = text.replace(/&nbsp;/gi, " ")
             .replace(/&amp;/gi, "&")
             .replace(/&lt;/gi, "<")
             .replace(/&gt;/gi, ">")
             .replace(/&#39;/gi, "'")
             .replace(/&quot;/gi, "\"");
  text = text.replace(/[ \t]+/g, " ").replace(/\n\s*\n+/g, "\n").trim();
  return text;
}

// ─── REPROCESS SBI EMAILS ONLY, FROM A SPECIFIC DATE ──────────────────────────
function reprocessSBIOnly() {
  const SINCE_DATE = "2026/09/23";

  const query = "from:onlinesbicard@sbicard.com after:" + SINCE_DATE;
  const threads = GmailApp.search(query);
  Logger.log("Found " + threads.length + " SBI threads since " + SINCE_DATE);

  let processed = 0;
  let skipped = 0;

  for (const thread of threads) {
    const messages = thread.getMessages();
    for (const message of messages) {
      const msgId = message.getId();
      const from = message.getFrom();
      const subject = message.getSubject();
      const date = message.getDate();

      if (!from.toLowerCase().includes("onlinesbicard@sbicard.com")) continue;

      if (isNonSpendEmail(subject, message.getPlainBody() || "")) {
        Logger.log("Skipping non-spend: " + subject);
        skipped++;
        continue;
      }

      let body = message.getPlainBody();
      if (!body || body.trim().length < 50) {
        body = stripHtml(message.getBody());
        Logger.log("Using stripped HTML. Length: " + body.length);
      }

      if (!body || body.trim().length === 0) {
        Logger.log("⚠ Empty body, skipping: " + subject);
        skipped++;
        continue;
      }

      try {
        const parsed = parseSBICardEmail(body, date, msgId);
        if (parsed) {
          writeToFirestore(parsed);
          processed++;
          Logger.log("✅ " + parsed.merchant + " — ₹" + parsed.amount + " on " + parsed.date);
        } else {
          Logger.log("⚠ Parsed null for: " + subject);
          Logger.log("Body preview: " + body.substring(0, 250));
          skipped++;
        }
      } catch (e) {
        Logger.log("❌ Error: " + e.toString() + " | Subject: " + subject);
      }
    }
  }

  Logger.log("SBI reprocess done. Processed: " + processed + " | Skipped: " + skipped);
}

// ─── REPROCESS ICICI EMAILS ONLY, FROM A SPECIFIC DATE ────────────────────────
function reprocessICICIOnly() {
  const SINCE_DATE = "2026/05/26"; // yyyy/mm/dd — change this if needed

  const query = "from:icici.bank.in after:" + SINCE_DATE;
  const threads = GmailApp.search(query);
  Logger.log("Found " + threads.length + " ICICI threads since " + SINCE_DATE);

  let processed = 0;
  let skipped = 0;

  for (const thread of threads) {
    const messages = thread.getMessages();
    for (const message of messages) {
      const msgId = message.getId();
      const from = message.getFrom();
      const subject = message.getSubject();
      const date = message.getDate();

      if (!from.toLowerCase().includes("icicibank.com") && !from.toLowerCase().includes("icici.bank.in")) {
        continue;
      }

      let body = message.getPlainBody();
      if (!body || body.trim().length < 50) {
        body = stripHtml(message.getBody());
        Logger.log("Plain body too short, using stripped HTML instead. Length: " + body.length);
      }

      if (!body || typeof body !== "string" || body.trim().length === 0) {
        Logger.log("⚠ Empty body (both plain and HTML), skipping. Subject: " + subject);
        skipped++;
        continue;
      }

      if (isNonSpendEmail(subject, body)) {
        Logger.log("Skipping non-spend email (bill/payment/promo): " + subject);
        skipped++;
        continue;
      }

      try {
        const parsed = parseICICICardEmail(body, date, msgId);
        if (parsed) {
          writeToFirestore(parsed);
          processed++;
          Logger.log("✅ Processed: " + parsed.merchant + " — ₹" + parsed.amount + " on " + parsed.date);
        } else {
          Logger.log("⚠ Parsed returned null for: " + subject);
          Logger.log("Body preview: " + body.substring(0, 250));
          skipped++;
        }
      } catch (e) {
        Logger.log("❌ Error processing email: " + e.toString());
        Logger.log("Subject: " + subject);
      }
    }
  }

  Logger.log("ICICI reprocess done. Processed: " + processed + " | Skipped: " + skipped);
  Logger.log("Note: this does NOT move any Gmail labels — your existing labels are untouched.");
}

// ─── PARSE CREDIT CARD EMAIL ──────────────────────────────────────────────────
function parseCreditCardEmail(body, emailDate, messageId) {
  if (!body || typeof body !== "string") {
    Logger.log("parseCreditCardEmail: body is empty/undefined, skipping");
    return null;
  }
  const normalized = body.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ");

  const amountMatch = normalized.match(/Transaction Amount[:\s]+INR\s*([\d,]+\.?\d*)/i)
    || normalized.match(/INR\s*([\d,]+\.?\d*)\s*spent/i);
  if (!amountMatch) return null;
  const amount = parseFloat(amountMatch[1].replace(/,/g, ""));

  const merchantMatch = normalized.match(/Merchant Name[:\s]+([^\n]+)/i);
  const merchant = merchantMatch ? merchantMatch[1].trim() : "Unknown";

  const dateMatch = normalized.match(/Date & Time[:\s]+([\d]{2}-[\d]{2}-[\d]{4})/i);
  const txnDate = dateMatch ? formatDate(dateMatch[1], "DD-MM-YYYY") : formatDateFromJs(emailDate);

  const availLimitMatch = normalized.match(/Available Limit[*:\s]+INR\s*([\d,]+)/i);
  const totalLimitMatch = normalized.match(/Total Credit Limit[*:\s]+INR\s*([\d,]+)/i);
  const availableLimit = availLimitMatch ? parseFloat(availLimitMatch[1].replace(/,/g, "")) : null;
  const totalLimit = totalLimitMatch ? parseFloat(totalLimitMatch[1].replace(/,/g, "")) : null;

  const cardLast4Match = normalized.match(/Credit Card No[.\s]+[X*]+(\d{4})/i);
  const cardLast4 = cardLast4Match ? cardLast4Match[1] : null;

  return {
    id: makeStagingId("axis", amount, txnDate, merchant, messageId),
    type: "card",
    amount: amount,
    merchant: merchant,
    date: txnDate,
    source: "card",
    cardLast4: cardLast4,
    bankHint: "axis",
    suggestedCategory: guessCategory(merchant),
    availableLimit: availableLimit,
    totalLimit: totalLimit,
    rawNote: merchant,
    status: "pending",
    importedAt: new Date().toISOString(),
  };
}

// ─── PARSE SBI CARD EMAIL ─────────────────────────────────────────────────────
function parseSBICardEmail(body, emailDate, messageId) {
  if (!body || typeof body !== "string") {
    Logger.log("parseSBICardEmail: body is empty/undefined, skipping");
    return null;
  }
  const normalized = body.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ");

  const txnMatch = normalized.match(
    /Rs\.?\s*([\d,]+\.?\d*)\s+spent on your SBI Credit Card ending\s+(?:with\s+)?(\w+)\s+at\s+(.+?)\s+on\s+([\d]{2}[\/\-][\d]{2}[\/\-][\d]{2,4})/i
  );

  if (!txnMatch) {
    Logger.log("SBI parser: Could not match transaction line. Body: " + normalized.substring(0, 300));
    return null;
  }

  const amount = parseFloat(txnMatch[1].replace(/,/g, ""));
  const cardLast4 = txnMatch[2].replace(/X/gi, "").trim() || null;
  const merchant = toTitleCase(txnMatch[3].trim());

  const rawDate = txnMatch[4].replace(/\//g, "-");
  const txnDate = formatDate(rawDate, rawDate.split("-")[2].length === 2 ? "DD-MM-YY" : "DD-MM-YYYY");

  return {
    id: makeStagingId("sbi", amount, txnDate, merchant, messageId),
    type: "card",
    amount: amount,
    merchant: merchant,
    date: txnDate,
    source: "card",
    cardLast4: cardLast4,
    bankHint: "sbi",
    suggestedCategory: guessCategory(merchant),
    rawNote: txnMatch[0].trim(),
    status: "pending",
    importedAt: new Date().toISOString(),
  };
}

// ─── PARSE ICICI CARD EMAIL ───────────────────────────────────────────────────
function parseICICICardEmail(body, emailDate, messageId) {
  if (!body || typeof body !== "string") {
    Logger.log("parseICICICardEmail: body is empty/undefined, skipping");
    return null;
  }
  const normalized = body.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ");

  const amountMatch = normalized.match(/transaction of INR\s*([\d,]+\.?\d*)/i)
    || normalized.match(/INR\s*([\d,]+\.?\d*)/i);
  if (!amountMatch) return null;
  const amount = parseFloat(amountMatch[1].replace(/,/g, ""));

  let cardLast4 = null;
  const cardMatch1 = normalized.match(/Credit Card\s+[X*]+(\d{4})/i);
  const cardMatch2 = normalized.match(/Credit Card\s+(\d{4,6})\b/i);
  const cardMatch3 = normalized.match(/card\s+(?:ending|no\.?)\s*[:\s]*[X*]*(\d{4})/i);
  const cardMatch = cardMatch1 || cardMatch2 || cardMatch3;
  if (cardMatch) {
    const digits = cardMatch[1];
    cardLast4 = digits.length > 4 ? digits.slice(-4) : digits;
  }

  const dateMatch = normalized.match(/on\s+([A-Za-z]+\s+\d{1,2},\s+\d{4})/i);
  let txnDate = formatDateFromJs(emailDate);
  if (dateMatch) {
    const d = new Date(dateMatch[1]);
    if (!isNaN(d)) {
      txnDate = d.getFullYear() + "-" +
        String(d.getMonth() + 1).padStart(2, "0") + "-" +
        String(d.getDate()).padStart(2, "0");
    }
  }

  let rawMerchant = "Unknown";
  const merchantMatch1 = normalized.match(/Info[:\s]+([A-Z0-9 .&'\-]+?)[\.\n,]/i);
  const merchantMatch2 = normalized.match(/Info[:\s]+([^\n]+)/i);
  const merchantMatch3 = normalized.match(/at\s+([A-Z0-9 .&'\-]{2,40}?)\s+(?:on|for|using)/i);
  const merchantMatch = merchantMatch1 || merchantMatch2 || merchantMatch3;
  if (merchantMatch) {
    rawMerchant = merchantMatch[1].trim().replace(/\.$/, "");
  }
  const merchant = rawMerchant === "Unknown" ? "Unknown" : toTitleCase(rawMerchant);
  if (rawMerchant === "Unknown") {
    Logger.log("⚠ ICICI merchant extraction FAILED. Body snippet: " + normalized.substring(0, 250));
  }
  if (!cardLast4) {
    Logger.log("⚠ ICICI card last4 extraction FAILED. Body snippet: " + normalized.substring(0, 250));
  }

  const availMatch = normalized.match(/Available Credit Limit[^I]*INR\s*([\d,]+\.?\d*)/i);
  const totalMatch = normalized.match(/Total Credit Limit[^I]*INR\s*([\d,]+\.?\d*)/i);

  return {
    id: makeStagingId("icici", amount, txnDate, merchant, messageId),
    type: "card",
    amount: amount,
    merchant: merchant,
    date: txnDate,
    source: "card",
    cardLast4: cardLast4,
    bankHint: "icici",
    suggestedCategory: guessCategory(merchant),
    availableLimit: availMatch ? parseFloat(availMatch[1].replace(/,/g, "")) : null,
    totalLimit: totalMatch ? parseFloat(totalMatch[1].replace(/,/g, "")) : null,
    rawNote: rawMerchant !== "Unknown" ? rawMerchant : normalized.substring(0, 200),
    status: "pending",
    importedAt: new Date().toISOString(),
  };
}

// ─── PARSE HDFC CARD EMAIL ────────────────────────────────────────────────────
function parseHDFCEmail(body, emailDate, messageId) {
  if (!body || typeof body !== "string") {
    Logger.log("parseHDFCEmail: body is empty/undefined, skipping");
    return null;
  }
  const normalized = body.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ");

  const amountMatch = normalized.match(/Rs\.?\s*([\d,]+\.?\d*)\s+(?:has been|is)\s+debited/i)
    || normalized.match(/Rs\.?\s*([\d,]+\.?\d*)/i);
  if (!amountMatch) return null;
  const amount = parseFloat(amountMatch[1].replace(/,/g, ""));

  const cardMatch = normalized.match(/(?:Credit|Debit|RuPay|Visa|Mastercard)\s*Card\s+(?:ending\s+)?([X*\d]+)/i);
  let cardLast4 = null;
  if (cardMatch) {
    const digitsOnly = cardMatch[1].replace(/[X*]/gi, "");
    if (digitsOnly.length >= 4) cardLast4 = digitsOnly.slice(-4);
  }

  let rawMerchant = "Unknown";
  const parenMatch = normalized.match(/\(([A-Z0-9 .&'\-]{2,40})\)/);
  const paidToMatch = normalized.match(/Paid to\s+([^\n(]+?)(?:\s*\(|\s+Date:|\n|$)/i);
  const vpaMatch = normalized.match(/credited to VPA\s+([^\s(]+)/i);

  if (parenMatch) {
    rawMerchant = parenMatch[1].trim();
  } else if (paidToMatch) {
    rawMerchant = paidToMatch[1].trim();
  } else if (vpaMatch) {
    rawMerchant = vpaMatch[1].trim();
  }

  const merchant = rawMerchant === "Unknown"
    ? "Unknown"
    : toTitleCase(rawMerchant.split("@")[0].replace(/[0-9]+$/, "").replace(/qr/i, ""));

  let txnDate = formatDateFromJs(emailDate);
  const dateMatch1 = normalized.match(/Date:\s*([\d]{2}-[\d]{2}-[\d]{2,4})/i);
  const dateMatch2 = normalized.match(/on\s+(\d{1,2}\s+[A-Za-z]+,?\s+\d{4})/i);
  if (dateMatch1) {
    txnDate = formatDate(dateMatch1[1], dateMatch1[1].split("-")[2].length === 2 ? "DD-MM-YY" : "DD-MM-YYYY");
  } else if (dateMatch2) {
    const d = new Date(dateMatch2[1].replace(",", ""));
    if (!isNaN(d)) {
      txnDate = d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }
  }

  if (rawMerchant === "Unknown") {
    Logger.log("⚠ HDFC merchant extraction FAILED. Body snippet: " + normalized.substring(0, 250));
  }
  if (!cardLast4) {
    Logger.log("⚠ HDFC card last4 extraction FAILED. Body snippet: " + normalized.substring(0, 250));
  }

  return {
    id: makeStagingId("hdfc", amount, txnDate, merchant || rawMerchant, messageId),
    type: "card",
    amount: amount,
    merchant: merchant || rawMerchant,
    date: txnDate,
    source: "card",
    cardLast4: cardLast4,
    bankHint: "hdfc",
    suggestedCategory: guessCategory(rawMerchant),
    rawNote: rawMerchant !== "Unknown" ? rawMerchant : normalized.substring(0, 200),
    status: "pending",
    importedAt: new Date().toISOString(),
  };
}

// ─── PARSE INDUSIND CARD EMAIL ────────────────────────────────────────────────
function parseIndusIndEmail(body, emailDate, messageId) {
  if (!body || typeof body !== "string") {
    Logger.log("parseIndusIndEmail: body is empty/undefined, skipping");
    return null;
  }
  const normalized = body.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ");

  const txnMatch1 = normalized.match(
    /Credit Card ending\s+([X*\d]+)\s+for\s+INR\s*([\d,]+\.?\d*)\s+on\s+(\d{2}-\d{2}-\d{4})\s+\d{1,2}:\d{2}:\d{2}\s*(?:am|pm)?\s+at\s+(.+?)\s+is\s+(Approved|Declined)/i
  );
  const txnMatch2 = normalized.match(
    /Credit Card ending\s+([X*\d]+)\s+for\s+INR\s*([\d,]+\.?\d*)\s+on\s+(\d{2}-\d{2}-\d{4})[\s\S]{0,20}?at\s+(.+?)\s+is\s+(Approved|Declined)/i
  );
  const txnMatch = txnMatch1 || txnMatch2;

  if (!txnMatch) {
    Logger.log("IndusInd parser: Could not match transaction line. Body: " + normalized.substring(0, 300));
    return null;
  }

  const rawCardDigits = txnMatch[1].replace(/[X*]/gi, "");
  const cardLast4 = rawCardDigits.length >= 4 ? rawCardDigits.slice(-4) : null;
  const amount = parseFloat(txnMatch[2].replace(/,/g, ""));
  const rawDate = txnMatch[3];
  const txnDate = formatDate(rawDate, "DD-MM-YYYY");
  const merchant = toTitleCase(txnMatch[4].trim());
  const status = txnMatch[5];

  if (status.toLowerCase() === "declined") {
    Logger.log("IndusInd transaction declined, skipping: " + merchant);
    return null;
  }

  const limitMatch = normalized.match(/Available Limit[:\s]+INR\s*([\d,]+\.?\d*)/i);
  const availableLimit = limitMatch ? parseFloat(limitMatch[1].replace(/,/g, "")) : null;

  return {
    id: makeStagingId("indusind", amount, txnDate, merchant, messageId),
    type: "card",
    amount: amount,
    merchant: merchant,
    date: txnDate,
    source: "card",
    cardLast4: cardLast4,
    bankHint: "indusind",
    suggestedCategory: guessCategory(merchant),
    availableLimit: availableLimit,
    rawNote: txnMatch[0].trim(),
    status: "pending",
    importedAt: new Date().toISOString(),
  };
}

// ─── PARSE ACCOUNT DEBIT EMAIL ────────────────────────────────────────────────
function parseAccountDebitEmail(body, emailDate, messageId) {
  if (!body || typeof body !== "string") {
    Logger.log("parseAccountDebitEmail: body is empty/undefined, skipping");
    return null;
  }
  const normalized = body.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ");

  let amount = null;
  const amountMatch1 = normalized.match(/Amount Debited[:\s]+INR\s*([\d,]+\.?\d*)/i);
  const amountMatch2 = normalized.match(/INR\s*([\d,]+\.?\d*)\s*was debited/i);
  const amountMatch3 = normalized.match(/INR\s*([\d,]+\.?\d*)/i);
  const amountMatch = amountMatch1 || amountMatch2 || amountMatch3;
  if (!amountMatch) return null;
  amount = parseFloat(amountMatch[1].replace(/,/g, ""));

  const infoMatch = normalized.match(/Transaction Info[:\s]+([^\n]+)/i);
  const rawInfo = infoMatch ? infoMatch[1].trim() : "Unknown";

  const merchant = extractUpiMerchant(rawInfo);

  const dateMatch = normalized.match(/Date & Time[:\s]+([\d]{2}-[\d]{2}-[\d]{2,4})/i);
  const txnDate = dateMatch ? formatDate(dateMatch[1], dateMatch[1].split("-")[2].length === 2 ? "DD-MM-YY" : "DD-MM-YYYY") : formatDateFromJs(emailDate);

  return {
    id: makeStagingId("axis_account", amount, txnDate, merchant, messageId),
    type: "account",
    amount: amount,
    merchant: merchant,
    date: txnDate,
    source: "salary",
    suggestedCategory: guessCategory(merchant),
    rawNote: rawInfo,
    status: "pending",
    importedAt: new Date().toISOString(),
  };
}

// ─── HELPERS ──────────────────────────────────────────────────────────────────
function makeStagingId(bank, amount, date, merchant, messageId) {
  const msgPart = messageId ? "_" + String(messageId) : "";
  const raw =
    bank +
    "_" +
    amount +
    "_" +
    date +
    "_" +
    (merchant || "").toLowerCase().replace(/\s+/g, "") +
    msgPart;
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    hash = ((hash << 5) - hash) + raw.charCodeAt(i);
    hash |= 0;
  }
  return "staging_" + Math.abs(hash).toString(36) + "_" + raw.length;
}

function extractUpiMerchant(info) {
  const parts = info.split("/");
  if (parts.length >= 2) {
    const last = parts[parts.length - 1].trim();
    if (last && last.length > 1 && !/^\d+$/.test(last)) {
      return toTitleCase(last);
    }
    const secondLast = parts[parts.length - 2].trim();
    if (secondLast && !/^\d+$/.test(secondLast)) {
      return toTitleCase(secondLast);
    }
  }
  return toTitleCase(info);
}

function toTitleCase(str) {
  return str.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

function guessCategory(merchant) {
  const lower = merchant.toLowerCase();
  for (const rule of CATEGORY_RULES) {
    for (const keyword of rule.keywords) {
      if (lower.includes(keyword)) {
        return rule.category;
      }
    }
  }
  return "";
}

function formatDate(dateStr, format) {
  let day, month, year;
  const parts = dateStr.split("-");

  if (format === "DD-MM-YYYY") {
    day = parts[0]; month = parts[1]; year = parts[2];
  } else if (format === "DD-MM-YY") {
    day = parts[0]; month = parts[1];
    year = "20" + parts[2];
  }

  return year + "-" + month.padStart(2, "0") + "-" + day.padStart(2, "0");
}

function formatDateFromJs(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return y + "-" + m + "-" + d;
}

// ─── FIRESTORE WRITE ──────────────────────────────────────────────────────────
function writeToFirestore(data) {
  const token = getFirestoreToken();
  const url = "https://firestore.googleapis.com/v1/projects/" + FIREBASE_PROJECT_ID +
              "/databases/(default)/documents/users/" + FIREBASE_USER_UID +
              "/staging/" + data.id;

  const payload = { fields: toFirestoreFields(data) };

  const options = {
    method: "PATCH",
    headers: {
      "Authorization": "Bearer " + token,
      "Content-Type": "application/json",
    },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true,
  };

  const response = UrlFetchApp.fetch(url, options);
  const code = response.getResponseCode();

  if (code !== 200) {
    throw new Error("Firestore write failed (" + code + "): " + response.getContentText());
  }
  Logger.log("Successfully written to: users/" + FIREBASE_USER_UID + "/staging/" + data.id);
}

function toFirestoreFields(obj) {
  const fields = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value === null || value === undefined) continue;
    if (typeof value === "string") fields[key] = { stringValue: value };
    else if (typeof value === "number") fields[key] = { doubleValue: value };
    else if (typeof value === "boolean") fields[key] = { booleanValue: value };
  }
  return fields;
}

// ─── WRITE PAYMENT TO FIRESTORE ───────────────────────────────────────────────
function writePaymentToFirestore(data) {
  const token = getFirestoreToken();
  const url = "https://firestore.googleapis.com/v1/projects/" + FIREBASE_PROJECT_ID +
              "/databases/(default)/documents/users/" + FIREBASE_USER_UID +
              "/payments/" + data.id;
  const options = {
    method: "PATCH",
    headers: { "Authorization": "Bearer " + token, "Content-Type": "application/json" },
    payload: JSON.stringify({ fields: toFirestoreFields(data) }),
    muteHttpExceptions: true,
  };
  const response = UrlFetchApp.fetch(url, options);
  const code = response.getResponseCode();
  if (code !== 200) {
    throw new Error("Payment write failed (" + code + "): " + response.getContentText());
  }
}

// ─── PARSE PAYMENT EMAIL ──────────────────────────────────────────────────────
function parsePaymentEmail(body, emailDate, from) {
  if (!body) return null;
  const normalized = body.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ");
  const bank = detectBank(from);

  // ── Amount extraction — try all known formats ──
  const m1 = normalized.match(/payment of INR\s*([\d,]+\.?\d*)/i);
  const m2 = normalized.match(/Payment Amount\s*\(INR\)[:\s]*([\d,]+\.?\d*)/i);
  const m3 = normalized.match(/Amount Paid[:\s]*Rs\.?\s*([\d,]+\.?\d*)/i);
  const m4 = normalized.match(/(?:INR|Rs\.?|₹)\s*([\d,]+\.?\d*)/i);

  const amountMatch = m1 || m2 || m3 || m4;
  if (!amountMatch) {
    Logger.log("Payment parser: could not extract amount. Body: " + normalized.substring(0, 200));
    return null;
  }
  const amount = parseFloat(amountMatch[1].replace(/,/g, ""));

  // ── Date extraction — try all known formats ──
  let payDate = formatDateFromJs(emailDate);

  const d1 = normalized.match(/credited.*?on\s+(\d{2}\/\d{2}\/\d{4})/i);
  const d2 = normalized.match(/on\s+(\d{2}-[A-Za-z]+-\d{4})/i);
  const d3 = normalized.match(/Payment Date[:\s]*(\d{1,2}(?:st|nd|rd|th)?\s+[A-Za-z]+\s+\d{4})/i);
  const d4 = normalized.match(/Payment Date[:\s]*(\d{1,2}\s+[A-Za-z]+\s+\d{4})/i);
  const d5 = normalized.match(/(\d{2}\/\d{2}\/\d{4})/);

  const dateStr = (d1 || d2 || d3 || d4 || d5)?.[1];
  if (dateStr) {
    const cleaned = dateStr.replace(/(\d+)(st|nd|rd|th)/i, "$1");
    const parsed = parseDateString(cleaned) || formatDateFromJs(new Date(cleaned));
    if (parsed) payDate = parsed;
  }

  // ── Card last 4 — supports "ending 1234", "Card account ...", and "Card: ..." ──
  const cardMatch =
    normalized.match(/\bending\s+(\d{4})\b/i) ||
    normalized.match(/Card account\s+(\d{4})\s+[X*]+\s+[X*]+\s+(\d{4})/i) ||
    normalized.match(/Card[:\s]+[Xx*\s]+(\d{4,5})\b/);
  const cardLast4 = cardMatch ? cardMatch[cardMatch.length - 1] : null;

  const id = "pay_" + bank + "_" + (cardLast4 || "na") + "_" + payDate + "_" + amount;
  Logger.log("Payment parsed: bank=" + bank + " amount=₹" + amount + " date=" + payDate + " card=" + (cardLast4 || "unknown"));

  return {
    id,
    bank,
    amount,
    date: payDate,
    cardLast4: cardLast4,
    type: "payment",
    importedAt: new Date().toISOString(),
  };
}

// ─── DETECT BANK FROM EMAIL SENDER ────────────────────────────────────────────
function detectBank(from) {
  const f = (from || "").toLowerCase();
  if (f.includes("axis")) return "axis";
  if (f.includes("hdfc")) return "hdfc";
  if (f.includes("icici")) return "icici";
  if (f.includes("sbi")) return "sbi";
  if (f.includes("indusind")) return "indusind";
  if (f.includes("amex") || f.includes("americanexpress") || f.includes("billdesk")) return "amex";
  return "unknown";
}

// ─── PARSE DATE STRING (multiple formats) ─────────────────────────────────────
function parseDateString(str) {
  if (!str) return null;
  const dmyMatch = str.match(/(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})/);
  if (dmyMatch) {
    const y = dmyMatch[3].length === 2 ? "20" + dmyMatch[3] : dmyMatch[3];
    return y + "-" + dmyMatch[2].padStart(2, "0") + "-" + dmyMatch[1].padStart(2, "0");
  }
  const d = new Date(str.replace(/-/g, " "));
  if (!isNaN(d)) {
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  }
  return null;
}

// ─── FIREBASE AUTH TOKEN ──────────────────────────────────────────────────────
function getFirestoreToken() {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const payload = {
    iss: FIREBASE_CLIENT_EMAIL,
    sub: FIREBASE_CLIENT_EMAIL,
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
    scope: "https://www.googleapis.com/auth/datastore",
  };

  const b64Header = Utilities.base64EncodeWebSafe(JSON.stringify(header));
  const b64Payload = Utilities.base64EncodeWebSafe(JSON.stringify(payload));
  const signInput = b64Header + "." + b64Payload;

  const privateKey = FIREBASE_PRIVATE_KEY.replace(/\\n/g, "\n");
  const signature = Utilities.base64EncodeWebSafe(
    Utilities.computeRsaSha256Signature(signInput, privateKey)
  );

  const jwt = signInput + "." + signature;

  const tokenResponse = UrlFetchApp.fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    payload: "grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=" + jwt,
    muteHttpExceptions: true,
  });

  const tokenData = JSON.parse(tokenResponse.getContentText());
  if (!tokenData.access_token) {
    throw new Error("Failed to get Firestore token: " + tokenResponse.getContentText());
  }

  return tokenData.access_token;
}

// ─── DEBUG FUNCTION — run this first to test connection ───────────────────────
function testFirestoreConnection() {
  Logger.log("Testing Firestore connection...");
  Logger.log("Project: " + FIREBASE_PROJECT_ID);
  Logger.log("UID: " + FIREBASE_USER_UID);

  const testData = {
    id: "test_" + Date.now(),
    type: "account",
    amount: 1.0,
    merchant: "Test Transaction",
    date: new Date().toISOString().split("T")[0],
    source: "salary",
    suggestedCategory: "Food",
    rawNote: "Test from Apps Script",
    status: "pending",
    importedAt: new Date().toISOString(),
  };

  try {
    writeToFirestore(testData);
    Logger.log("✅ SUCCESS — Check your app's Salary page inbox!");
    Logger.log("Test document ID: " + testData.id);
  } catch (e) {
    Logger.log("❌ FAILED: " + e.toString());
  }
}

// ─── CHECK GMAIL LABELS ───────────────────────────────────────────────────────
function checkGmailSetup() {
  const label = GmailApp.getUserLabelByName(GMAIL_LABEL);
  if (!label) {
    Logger.log("❌ Label '" + GMAIL_LABEL + "' NOT found. Create it in Gmail first.");
    return;
  }
  const threads = label.getThreads();
  Logger.log("✅ Label found: " + GMAIL_LABEL);
  Logger.log("📧 Threads with this label: " + threads.length);
  if (threads.length > 0) {
    const firstMsg = threads[0].getMessages()[0];
    Logger.log("First email from: " + firstMsg.getFrom());
    Logger.log("Subject: " + firstMsg.getSubject());
  }
}

// ─── ONE-TIME RECOVERY: REPROCESS BANK EMAILS FROM 4 OCT 2026 ──────────────────
function reprocessBankEmailsFromOct4() {
  const start = new Date("2026-10-04T00:00:00");
  const query = 'after:2026/10/03 {from:axis.bank.in from:sbicard.com from:icici.bank.in from:icicibank.com from:hdfcbank.bank.in from:indusind.com from:billdesk.in}';
  const threads = GmailApp.search(query);

  let matched = 0;
  let processed = 0;
  let payments = 0;
  let skipped = 0;
  let failed = 0;

  Logger.log("Recovery: found " + threads.length + " candidate Gmail threads from 4 Oct 2026 onward.");

  for (const thread of threads) {
    for (const message of thread.getMessages()) {
      const date = message.getDate();
      if (date < start) continue;

      const msgId = message.getId();
      const from = message.getFrom() || "";
      const fromLower = from.toLowerCase();
      const subject = message.getSubject() || "";
      const subjectLower = subject.toLowerCase();

      const isKnownSender =
        fromLower.includes("alerts@axis.bank.in") ||
        fromLower.includes("onlinesbicard@sbicard.com") ||
        fromLower.includes("icicibank.com") ||
        fromLower.includes("icici.bank.in") ||
        fromLower.includes("hdfcbank.bank.in") ||
        fromLower.includes("transactionalert@indusind.com") ||
        fromLower.includes("estatements@indusind.com") ||
        fromLower.includes("emailstatements.cards@hdfcbank") ||
        fromLower.includes("cardnet@billdesk.in");

      if (!isKnownSender) continue;
      matched++;

      let body = message.getPlainBody();
      if (!body || body.trim().length < 50) {
        body = stripHtml(message.getBody());
      }
      if (!body || typeof body !== "string" || !body.trim()) {
        Logger.log("Recovery skipped empty body: " + subject);
        skipped++;
        continue;
      }

      const bodyLower = body.toLowerCase();
      const isPaymentEmail = [
        "payment of inr", "payment received", "payment confirmation",
        "thank you for your payment", "bill paid", "bill payment",
        "auto-debit", "autopay", "card bill payment was successful"
      ].some((kw) => bodyLower.includes(kw) || subjectLower.includes(kw));

      try {
        if (isPaymentEmail) {
          const payment = parsePaymentEmail(body, date, from);
          if (!payment) {
            Logger.log("Recovery: payment email could not be parsed: " + subject);
            skipped++;
            continue;
          }

          if (fromLower.includes("cardnet@billdesk.in")) {
            payment.bank = "amex";
            payment.id = "pay_amex_" + payment.amount + "_" + payment.date;
          }

          writePaymentToFirestore(payment);
          payments++;
          Logger.log("Recovery: payment saved — " + payment.bank + " — " + payment.date);
          continue;
        }

        const isSkippable = [
          "statement generated", "bill generated", "amount due",
          "minimum amount due", "bill due", "due date", "total due",
          "credit card statement", "estatement", "e-statement",
          "switch to digital", "go digital", "converted to emi",
          "emi has been created", "refund", "cashback credited",
          "reward points", "fuel surcharge", "reversal", "was credited"
        ].some((kw) => bodyLower.includes(kw) || subjectLower.includes(kw));

        if (isSkippable) {
          skipped++;
          continue;
        }

        let parsed = null;
        if (fromLower.includes("alerts@axis.bank.in") &&
            (bodyLower.includes("axis bank credit card") ||
             bodyLower.includes("credit card no") ||
             subjectLower.includes("credit card") ||
             subjectLower.includes("spent on credit card"))) {
          parsed = parseCreditCardEmail(body, date, msgId);
        } else if (fromLower.includes("onlinesbicard@sbicard.com") ||
                   fromLower.includes("sbicard") ||
                   subjectLower.includes("sbi card")) {
          parsed = parseSBICardEmail(body, date, msgId);
        } else if (fromLower.includes("icicibank.com") ||
                   fromLower.includes("icici.bank.in") ||
                   subjectLower.includes("icici bank credit card") ||
                   subjectLower.includes("icici bank debit card")) {
          parsed = parseICICICardEmail(body, date, msgId);
        } else if (fromLower.includes("hdfcbank.bank.in") ||
                   subjectLower.includes("hdfc")) {
          parsed = parseHDFCEmail(body, date, msgId);
        } else if (fromLower.includes("transactionalert@indusind.com") ||
                   subjectLower.includes("indusind")) {
          parsed = parseIndusIndEmail(body, date, msgId);
        } else if (fromLower.includes("alerts@axis.bank.in") &&
                   (bodyLower.includes("debited from your a/c") ||
                    bodyLower.includes("was debited") ||
                    subjectLower.includes("was debited") ||
                    subjectLower.includes("debited from"))) {
          parsed = parseAccountDebitEmail(body, date, msgId);
        }

        if (!parsed) {
          Logger.log("Recovery: no transaction parsed: " + subject + " | " + from);
          skipped++;
          continue;
        }

        writeToFirestore(parsed);
        processed++;
        Logger.log("Recovery: transaction saved — " + parsed.merchant + " — " + parsed.date);
      } catch (e) {
        failed++;
        Logger.log("Recovery failed for \"" + subject + "\": " + e.toString());
      }
    }
  }

  Logger.log("Recovery complete. Matching messages: " + matched +
             " | Transactions written: " + processed +
             " | Payments written: " + payments +
             " | Skipped: " + skipped +
             " | Failed: " + failed);
}