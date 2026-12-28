/**
 * DMS Billing — Google Sheet backend (Muthu Maligai style)
 *
 * Bound to a Google Sheet named "DMS Billing" in Leo's own Drive.
 * Tabs: Bills, Items, Payments, Settings (created automatically).
 *
 * Security:
 * - The Sheet itself stays private in Leo's Drive. Never share it.
 * - The web app is deployed "Execute as: Me, Access: Anyone" so the
 *   website can call it, but every data action requires the owner
 *   password OR a valid remembered-device session token. Only a
 *   salted SHA-256 hash of the password is stored in the Settings
 *   tab — never the plain password. Session tokens are also stored
 *   only as SHA-256 hashes with an expiry (365 days, auto-renewed
 *   when used near expiry); each device (phone/laptop/tab) gets its
 *   own token, and Lock/logout revokes that device's token.
 * - No bill data is returned without the correct password or a
 *   valid unexpired session token.
 */

var SHEET_NAME = "DMS Billing";

/* Remember-login: one long-lived token per device. */
var SESSION_DAYS = 365;
var SESSION_RENEW_WITHIN_DAYS = 30;
var SESSION_MAX_TOKENS = 20;

var HEADERS = {
  Bills: ["Bill ID", "Bill Number", "Customer", "Phone", "Date", "Discount",
    "Notes", "Subtotal", "Total", "Paid", "Balance", "Status",
    "Created At", "Updated At"],
  Items: ["Bill ID", "Bill Number", "Service", "Qty", "Amount", "Line Total"],
  Payments: ["Payment ID", "Bill ID", "Bill Number", "Date", "Amount", "Mode"],
  Settings: ["Key", "Value"]
};

/* ---------------- entry points ---------------- */

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || "status";
    if (action === "status" || action === "setup") {
      ensureAllSheets_();
      return json_({ ok: true, sheet: SHEET_NAME, passwordSet: !!getSetting_("passwordHash") });
    }
    return json_({ ok: false, error: "Unknown action. Use POST for data actions." });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function doPost(e) {
  try {
    var body = {};
    if (e && e.postData && e.postData.contents) {
      body = JSON.parse(e.postData.contents);
    }
    var action = body.action || "";

    if (action === "setup" || action === "status") {
      ensureAllSheets_();
      return json_({ ok: true, sheet: SHEET_NAME, passwordSet: !!getSetting_("passwordHash") });
    }
    if (action === "setPassword") {
      return json_(withLock_(function () { return setPassword_(body.password); }));
    }
    if (action === "login") {
      return json_(withLock_(function () { return login_(body.password); }));
    }
    if (action === "logout") {
      return json_(withLock_(function () { return logout_(body.sessionToken); }));
    }

    /* Every data action requires the correct owner password OR a valid
       remembered-device session token. Auth + action run under one lock
       so token renewal/revocation cannot race a data write. */
    return json_(withLock_(function () {
      var auth = checkAuth_(body);
      if (!auth.ok) return auth;
      var result;
      if (action === "list") result = { ok: true, bills: listBills_() };
      else if (action === "saveBill") result = saveBill_(body.bill);
      else if (action === "deleteBill") result = deleteBill_(body.billId);
      else if (action === "collectPayment") result = collectPayment_(body.billId, body.payment);
      else return { ok: false, error: "Unknown action: " + action };
      if (auth.sessionExpiresAt) result.sessionExpiresAt = auth.sessionExpiresAt;
      return result;
    }));
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message || err) });
  }
}

function json_(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}

function withLock_(fn) {
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

/* ---------------- password ---------------- */

function hashPassword_(salt, password) {
  var bytes = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256, salt + ":" + String(password || ""));
  return bytes.map(function (b) {
    var v = b < 0 ? b + 256 : b;
    return ("0" + v.toString(16)).slice(-2);
  }).join("");
}

function setPassword_(password) {
  ensureAllSheets_();
  if (getSetting_("passwordHash")) {
    return { ok: false, error: "Owner password is already set. Use login." };
  }
  if (!password || String(password).length < 6) {
    return { ok: false, error: "Password must be at least 6 characters." };
  }
  var salt = Utilities.getUuid();
  setSetting_("passwordSalt", salt);
  setSetting_("passwordHash", hashPassword_(salt, password));
  var session = issueSessionToken_();
  return { ok: true, passwordSet: true,
    sessionToken: session.sessionToken, sessionExpiresAt: session.sessionExpiresAt };
}

function checkPassword_(password) {
  var hash = getSetting_("passwordHash");
  if (!hash || !password) return false;
  return hashPassword_(getSetting_("passwordSalt") || "", password) === hash;
}

function login_(password) {
  ensureAllSheets_();
  if (!getSetting_("passwordHash")) {
    return { ok: false, error: "Owner password is not set yet.", passwordSet: false };
  }
  if (!checkPassword_(password)) return { ok: false, error: "Wrong password." };
  var session = issueSessionToken_();
  return { ok: true, passwordSet: true,
    sessionToken: session.sessionToken, sessionExpiresAt: session.sessionExpiresAt };
}

/* ---------------- remembered-device session tokens ----------------
   Settings key "sessionTokens" holds a JSON list, one entry per device:
   [{h: "<sha256 of token>", exp: <expiry epoch ms>, created: <epoch ms>}]
   The plain token is returned to that device once and never stored. */

function hashToken_(token) {
  return hashPassword_("session", String(token || ""));
}

function readSessionTokens_() {
  var raw = getSetting_("sessionTokens");
  if (!raw) return [];
  try {
    var parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch (e) {
    return [];
  }
}

function writeSessionTokens_(tokens) {
  setSetting_("sessionTokens", JSON.stringify(tokens));
}

function pruneSessionTokens_(tokens, nowMs) {
  return tokens.filter(function (t) {
    return t && t.h && Number(t.exp) > nowMs;
  });
}

function issueSessionToken_() {
  var nowMs = Date.now();
  var tokens = pruneSessionTokens_(readSessionTokens_(), nowMs);
  var token = Utilities.getUuid() + "." + Utilities.getUuid();
  var expiresMs = nowMs + SESSION_DAYS * 24 * 60 * 60 * 1000;
  tokens.push({ h: hashToken_(token), exp: expiresMs, created: nowMs });
  /* keep the newest devices if the list ever grows too long */
  if (tokens.length > SESSION_MAX_TOKENS) {
    tokens = tokens.slice(tokens.length - SESSION_MAX_TOKENS);
  }
  writeSessionTokens_(tokens);
  return { sessionToken: token, sessionExpiresAt: new Date(expiresMs).toISOString() };
}

/* Returns {ok:true, sessionExpiresAt} for a valid token (auto-renewing
   it when it is within SESSION_RENEW_WITHIN_DAYS of expiry), else
   {ok:false}. Expired tokens are pruned from Settings. */
function checkSessionToken_(token) {
  if (!token) return { ok: false };
  var nowMs = Date.now();
  var tokens = readSessionTokens_();
  var hash = hashToken_(token);
  var found = null;
  tokens.forEach(function (t) { if (t && t.h === hash) found = t; });
  var pruned = pruneSessionTokens_(tokens, nowMs);
  if (!found || Number(found.exp) <= nowMs) {
    if (pruned.length !== tokens.length) writeSessionTokens_(pruned);
    return { ok: false };
  }
  var renewWithinMs = SESSION_RENEW_WITHIN_DAYS * 24 * 60 * 60 * 1000;
  if (Number(found.exp) - nowMs < renewWithinMs) {
    found.exp = nowMs + SESSION_DAYS * 24 * 60 * 60 * 1000;
    writeSessionTokens_(pruned);
  } else if (pruned.length !== tokens.length) {
    writeSessionTokens_(pruned);
  }
  return { ok: true, sessionExpiresAt: new Date(Number(found.exp)).toISOString() };
}

function checkAuth_(body) {
  if (body && body.sessionToken) {
    var session = checkSessionToken_(body.sessionToken);
    if (session.ok) return session;
    /* a remembered device whose token expired/was revoked must login again;
       a correct password in the same request still works */
    if (body.password && checkPassword_(body.password)) return { ok: true };
    return { ok: false, authFailed: true,
      error: "Session expired. Login again with your owner password." };
  }
  if (body && checkPassword_(body.password)) return { ok: true };
  return { ok: false, authFailed: true, error: "Wrong password." };
}

function logout_(token) {
  ensureAllSheets_();
  if (token) {
    var hash = hashToken_(token);
    var tokens = pruneSessionTokens_(readSessionTokens_(), Date.now())
      .filter(function (t) { return t.h !== hash; });
    writeSessionTokens_(tokens);
  }
  return { ok: true, loggedOut: true };
}

/* ---------------- sheets ---------------- */

function ss_() {
  return SpreadsheetApp.getActiveSpreadsheet();
}

function ensureSheet_(name) {
  var ss = ss_();
  var sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  var headers = HEADERS[name];
  sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  return sheet;
}

function ensureAllSheets_() {
  ["Bills", "Items", "Payments", "Settings"].forEach(function (name) {
    ensureSheet_(name);
  });
}

function readRows_(name) {
  var sheet = ensureSheet_(name);
  var values = sheet.getDataRange().getValues();
  var headers = HEADERS[name];
  var rows = [];
  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    if (row.join("") === "") continue;
    var obj = { _row: r + 1 };
    headers.forEach(function (h, i) { obj[h] = row[i]; });
    rows.push(obj);
  }
  return rows;
}

function deleteRowsWhere_(name, predicate) {
  var sheet = ensureSheet_(name);
  var rows = readRows_(name);
  /* delete bottom-up so row numbers stay valid */
  for (var i = rows.length - 1; i >= 0; i--) {
    if (predicate(rows[i])) sheet.deleteRow(rows[i]._row);
  }
}

function getSetting_(key) {
  var rows = readRows_("Settings");
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i]["Key"]) === key) return String(rows[i]["Value"] || "");
  }
  return "";
}

function setSetting_(key, value) {
  var sheet = ensureSheet_("Settings");
  var rows = readRows_("Settings");
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i]["Key"]) === key) {
      sheet.getRange(rows[i]._row, 1, 1, 2).setValues([[key, value]]);
      return;
    }
  }
  sheet.appendRow([key, value]);
}

/* ---------------- helpers ---------------- */

function round2_(n) { return Math.round((Number(n) || 0) * 100) / 100; }

function dateStr_(v) {
  if (v instanceof Date) {
    return Utilities.formatDate(v, Session.getScriptTimeZone(), "yyyy-MM-dd");
  }
  return String(v || "").slice(0, 10);
}

function nowStr_() {
  return Utilities.formatDate(new Date(), Session.getScriptTimeZone(), "yyyy-MM-dd HH:mm:ss");
}

function totals_(bill) {
  var subtotal = round2_((bill.items || []).reduce(function (s, it) {
    return s + (Number(it.qty) || 0) * (Number(it.amount) || 0);
  }, 0));
  var discount = Math.min(round2_(bill.discount), subtotal);
  if (discount < 0) discount = 0;
  var total = round2_(subtotal - discount);
  var paid = round2_((bill.payments || []).reduce(function (s, p) {
    return s + (Number(p.amount) || 0);
  }, 0));
  var balance = round2_(Math.max(0, total - paid));
  return {
    subtotal: subtotal, discount: discount, total: total, paid: paid,
    balance: balance, status: balance <= 0 ? "paid" : "pending"
  };
}

/* ---------------- data actions ---------------- */

function listBills_() {
  var billRows = readRows_("Bills");
  var itemRows = readRows_("Items");
  var paymentRows = readRows_("Payments");

  var bills = billRows.map(function (r) {
    return {
      id: String(r["Bill ID"]),
      number: String(r["Bill Number"] || ""),
      customer: String(r["Customer"] || ""),
      phone: String(r["Phone"] || ""),
      date: dateStr_(r["Date"]),
      discount: round2_(r["Discount"]),
      notes: String(r["Notes"] || ""),
      items: [],
      payments: []
    };
  });
  var byId = {};
  bills.forEach(function (b) { byId[b.id] = b; });

  itemRows.forEach(function (r) {
    var b = byId[String(r["Bill ID"])];
    if (b) {
      b.items.push({
        service: String(r["Service"] || ""),
        qty: Math.max(1, parseInt(r["Qty"], 10) || 1),
        amount: round2_(r["Amount"])
      });
    }
  });
  paymentRows.forEach(function (r) {
    var b = byId[String(r["Bill ID"])];
    if (b && round2_(r["Amount"]) > 0) {
      b.payments.push({
        id: String(r["Payment ID"] || ""),
        date: dateStr_(r["Date"]),
        amount: round2_(r["Amount"]),
        mode: String(r["Mode"] || "Cash")
      });
    }
  });
  return bills;
}

function saveBill_(bill) {
  if (!bill || !bill.id) return { ok: false, error: "Bill is missing its ID." };
  if (!bill.customer) return { ok: false, error: "Bill is missing the customer name." };
  bill.items = bill.items || [];
  bill.payments = bill.payments || [];
  var t = totals_(bill);
  if (t.total <= 0) return { ok: false, error: "Bill total must be more than 0." };
  if (t.paid > t.total) return { ok: false, error: "Paid amount is more than the bill total." };

  var billsSheet = ensureSheet_("Bills");
  var existing = readRows_("Bills").filter(function (r) {
    return String(r["Bill ID"]) === String(bill.id);
  })[0];

  var row = [
    String(bill.id), String(bill.number || ""), String(bill.customer),
    String(bill.phone || ""), dateStr_(bill.date), t.discount,
    String(bill.notes || ""), t.subtotal, t.total, t.paid, t.balance,
    t.status, existing ? String(existing["Created At"] || nowStr_()) : nowStr_(),
    nowStr_()
  ];
  if (existing) {
    billsSheet.getRange(existing._row, 1, 1, HEADERS.Bills.length).setValues([row]);
  } else {
    billsSheet.appendRow(row);
  }
  /* keep phone as text so a leading zero is not lost */
  var rowNum = existing ? existing._row : billsSheet.getLastRow();
  billsSheet.getRange(rowNum, 4).setNumberFormat("@");

  /* replace this bill's items and payments with the current ones */
  deleteRowsWhere_("Items", function (r) { return String(r["Bill ID"]) === String(bill.id); });
  deleteRowsWhere_("Payments", function (r) { return String(r["Bill ID"]) === String(bill.id); });

  var itemsSheet = ensureSheet_("Items");
  bill.items.forEach(function (it) {
    itemsSheet.appendRow([
      String(bill.id), String(bill.number || ""), String(it.service || ""),
      Math.max(1, parseInt(it.qty, 10) || 1), round2_(it.amount),
      round2_((Number(it.qty) || 0) * (Number(it.amount) || 0))
    ]);
  });
  var paymentsSheet = ensureSheet_("Payments");
  bill.payments.forEach(function (p) {
    if (round2_(p.amount) <= 0) return;
    paymentsSheet.appendRow([
      String(p.id || Utilities.getUuid()), String(bill.id),
      String(bill.number || ""), dateStr_(p.date), round2_(p.amount),
      String(p.mode || "Cash")
    ]);
  });

  return { ok: true, billId: String(bill.id), balance: t.balance, status: t.status };
}

function deleteBill_(billId) {
  if (!billId) return { ok: false, error: "Missing bill ID." };
  deleteRowsWhere_("Bills", function (r) { return String(r["Bill ID"]) === String(billId); });
  deleteRowsWhere_("Items", function (r) { return String(r["Bill ID"]) === String(billId); });
  deleteRowsWhere_("Payments", function (r) { return String(r["Bill ID"]) === String(billId); });
  return { ok: true, billId: String(billId) };
}

function collectPayment_(billId, payment) {
  if (!billId || !payment) return { ok: false, error: "Missing bill or payment." };
  var amount = round2_(payment.amount);
  if (amount <= 0) return { ok: false, error: "Payment amount must be more than 0." };

  var bills = listBills_();
  var bill = bills.filter(function (b) { return b.id === String(billId); })[0];
  if (!bill) return { ok: false, error: "Bill not found in the Sheet." };

  /* idempotent retry: same payment ID already saved */
  var already = bill.payments.some(function (p) { return p.id && p.id === String(payment.id || ""); });
  if (already) {
    var t0 = totals_(bill);
    return { ok: true, alreadySaved: true, balance: t0.balance, status: t0.status };
  }

  var before = totals_(bill);
  if (amount > before.balance) {
    return { ok: false, error: "Amount is more than the pending balance " + before.balance + "." };
  }

  bill.payments.push({
    id: String(payment.id || Utilities.getUuid()),
    date: dateStr_(payment.date),
    amount: amount,
    mode: String(payment.mode || "Cash")
  });
  return saveBill_(bill);
}
