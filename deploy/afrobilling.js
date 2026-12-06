/* ============================================================
   Zeva Mandi & Grills — Afrobilling bills

   When the counter accepts a website order, the same order has to
   exist in Afrobilling so the staff settle it on their own screen
   and the day's sales are in one place.

   Afrobilling runs on the counter computer (http://localhost:3100),
   which the deployed Worker can never reach, so this module is used
   by printer-bridge.js — the one program that already sits next to
   the till — and the Worker only says "create the bill" over the
   bridge it already uses for printing.

   Afrobilling speaks MCP: JSON-RPC over POST, answers streamed as
   text/event-stream, tools called with { name, arguments }.

   ENV / FILE
     AFROBILLING_URL     default http://127.0.0.1:3100/api/v1/mcp
     AFROBILLING_KEY     staff API key; falls back to .afrobilling-key
     AFROBILLING_BRANCH  location (branch) id; default the first one
     AFROBILLING=off     switch the whole thing off without unsetting keys
   ============================================================ */

"use strict";

const fs = require("fs");
const path = require("path");

const KEY_FILE = path.join(__dirname, ".afrobilling-key");
const LEDGER_FILE = path.join(__dirname, ".afrobilling-bills.json");
const LEDGER_KEEP = 400;

function config() {
  const url = String(process.env.AFROBILLING_URL || "http://127.0.0.1:3100/api/v1/mcp").trim();
  let key = String(process.env.AFROBILLING_KEY || "").trim();
  if (!key) {
    try { key = fs.readFileSync(KEY_FILE, "utf8").trim(); } catch (error) { key = ""; }
  }
  const branch = String(process.env.AFROBILLING_BRANCH || "").trim();
  const off = /^(0|off|no|false)$/i.test(String(process.env.AFROBILLING || "").trim());
  return { url: url, key: key, branch: branch, off: off };
}

/* ---------- MCP transport ---------- */

function parseAnswer(text) {
  const body = String(text || "");
  // Streamable HTTP answers as SSE; plain JSON is accepted too.
  if (body.indexOf("data:") !== -1) {
    return body
      .split(/\r?\n/)
      .filter(function (line) { return line.indexOf("data:") === 0; })
      .map(function (line) { return line.slice(5).trim(); })
      .filter(Boolean)
      .map(function (chunk) { try { return JSON.parse(chunk); } catch (error) { return null; } })
      .filter(Boolean)
      .pop() || null;
  }
  try { return JSON.parse(body); } catch (error) { return null; }
}

async function rpc(cfg, method, params) {
  const response = await fetch(cfg.url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      authorization: "Bearer " + cfg.key
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: Date.now() % 100000, method: method, params: params || {} })
  });
  const text = await response.text();
  if (response.status === 401) throw new Error("Afrobilling refused the key (401)");
  if (!response.ok) throw new Error("Afrobilling answered " + response.status + (text ? ": " + text.slice(0, 160) : ""));
  const answer = parseAnswer(text);
  if (!answer) throw new Error("Afrobilling sent an answer that is not JSON");
  if (answer.error) throw new Error(answer.error.message || "Afrobilling error");
  return answer.result;
}

// Calls one MCP tool. Tools answer their payload as text, which is JSON for the
// ones this module uses; a tool-level failure arrives as isError.
async function tool(cfg, name, args) {
  const result = await rpc(cfg, "tools/call", { name: name, arguments: args || {} });
  const part = (result && Array.isArray(result.content) ? result.content : []).find(function (c) {
    return c && c.type === "text";
  });
  const text = part ? String(part.text || "") : "";
  if (result && result.isError) throw new Error(text.replace(/^Error:\s*/i, "") || name + " failed");
  if (!text) return null;
  try { return JSON.parse(text); } catch (error) { return text; }
}

/* ---------- matching a Zeva line to an Afrobilling menu item ---------- */

// The menu page names a portion QTR / HALF / ¾ / FULL, and a variant of a shared
// dish VEG / CKN / MTN. Afrobilling writes those words out in the item's name.
const VARIANT_WORDS = {
  qtr: "quarter",
  quarter: "quarter",
  "1/4": "quarter",
  half: "half",
  "1/2": "half",
  "¾": "three quarter",
  "3/4": "three quarter",
  "three quarter": "three quarter",
  "three-quarter": "three quarter",
  tq: "three quarter",
  full: "full",
  veg: "veg",
  vegetarian: "veg",
  ckn: "chicken",
  chicken: "chicken",
  mtn: "mutton",
  mutton: "mutton",
  sl: ""
};

function variantWord(variant) {
  const raw = String(variant || "").trim().toLowerCase();
  if (!raw) return "";
  return Object.prototype.hasOwnProperty.call(VARIANT_WORDS, raw) ? VARIANT_WORDS[raw] : raw;
}

function normalise(text) {
  return String(text || "")
    .replace(/\u20b9/g, " ")
    .replace(/&[a-z]+;/gi, " ")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokens(text) {
  return normalise(text).split(" ").filter(Boolean);
}

/* A page name the till spells differently. The menu calls the ₹30 dip "Extra";
   Afrobilling still calls it "DIP", and without this the word match would land
   on "Extra Mandi Rice - Quarter" and bill the wrong dish. */
const LINE_ALIASES = { extra: "dip" };

// How the order line may be spelled in Afrobilling, best guess first.
function nameCandidates(line) {
  const name = String((line && line.name) || "").trim();
  const word = variantWord(line && line.variant);
  const out = [name];
  const alias = LINE_ALIASES[normalise(name)];
  if (alias) out.unshift(alias);
  if (word) {
    out.push(name + " " + word);
    out.push(name + " - " + word);
    out.push(name + " (" + word + ")");
  }
  return out.map(normalise).filter(Boolean);
}

// Picks the Afrobilling item for one order line: an exact spelling first, then
// the item whose name contains every word of the line (and the fewest extras),
// and a matching price settles a tie.
function matchLine(line, items) {
  const candidates = nameCandidates(line);
  const price = Number((line && line.price) || 0);
  const byExact = [];
  const byWords = [];
  const lineTokens = tokens(line && line.name);
  const word = variantWord(line && line.variant);
  const wanted = word ? lineTokens.concat(tokens(word)) : lineTokens;

  items.forEach(function (item) {
    const itemName = normalise(item.name);
    if (candidates.indexOf(itemName) >= 0) {
      byExact.push({ item: item, rank: candidates.indexOf(itemName) });
      return;
    }
    const itemTokens = tokens(item.name);
    const hasAll = wanted.length && wanted.every(function (t) { return itemTokens.indexOf(t) >= 0; });
    if (hasAll) {
      // Extra words are a weaker match: "Water" should beat "Watermelon Mojito".
      byWords.push({ item: item, extra: itemTokens.length - wanted.length });
    }
  });

  const priceFits = function (candidate) {
    return Math.abs(Number(candidate.item.price || 0) - price) < 0.5;
  };

  if (byExact.length) {
    byExact.sort(function (a, b) {
      const pa = priceFits(a) ? 0 : 1;
      const pb = priceFits(b) ? 0 : 1;
      return pa - pb || a.rank - b.rank;
    });
    return byExact[0].item;
  }
  if (byWords.length) {
    byWords.sort(function (a, b) {
      const pa = priceFits(a) ? 0 : 1;
      const pb = priceFits(b) ? 0 : 1;
      return pa - pb || a.extra - b.extra;
    });
    return byWords[0].item;
  }
  return null;
}

// Every line of an order against the location's menu. Unmatched lines are
// reported, never guessed: a bill missing a dish is worse than no bill.
function mapItems(order, items) {
  const lines = [];
  const missing = [];
  (Array.isArray(order && order.items) ? order.items : []).forEach(function (line) {
    const match = matchLine(line, items);
    const qty = Math.max(Number(line && line.qty) || 1, 1);
    if (!match) {
      missing.push(String((line && line.name) || "item") + (line && line.variant ? " (" + line.variant + ")" : ""));
      return;
    }
    const entry = { menuItemId: match.id, quantity: qty };
    // The kitchen reads Afrobilling's own item name, so only a line-level note
    // (the customer's wording for this dish) goes on the line.
    if (line && line.note) entry.kitchenNote = String(line.note).slice(0, 120);
    lines.push(entry);
  });
  return { items: lines, missing: missing };
}

/* ---------- the bill ---------- */

// One bill per website order, decided by this file rather than by the caller:
// a repeated accept, a bridge restart or a retry must not bill the customer
// twice. `inFlight` collapses two requests that arrive together.
const inFlight = new Map();

function readLedger() {
  try {
    const raw = JSON.parse(fs.readFileSync(LEDGER_FILE, "utf8"));
    return raw && typeof raw === "object" ? raw : {};
  } catch (error) {
    return {};
  }
}

function writeLedger(ledger) {
  try {
    const keys = Object.keys(ledger);
    if (keys.length > LEDGER_KEEP) {
      keys
        .sort(function (a, b) { return (ledger[a].at || 0) - (ledger[b].at || 0); })
        .slice(0, keys.length - LEDGER_KEEP)
        .forEach(function (key) { delete ledger[key]; });
    }
    const tmp = LEDGER_FILE + ".tmp";
    fs.writeFileSync(tmp, JSON.stringify(ledger, null, 1));
    fs.renameSync(tmp, LEDGER_FILE);
  } catch (error) {
    console.error("[afrobilling] could not save the bill ledger:", error.message);
  }
}

function noteFor(order) {
  const bits = ["Zeva web order #" + (order.id || "?")];
  // The number is what a member's Zeva Money is matched on, so the till's own
  // bill carries it even for a pickup.
  if (order.phone) bits.push("Phone " + String(order.phone).slice(0, 20));
  if (order.payment === "upi") bits.push(order.upi_status === "paid" ? "UPI paid" : "UPI not confirmed");
  else bits.push("Cash");
  if (Number(order.wallet_redeemed || 0) > 0) {
    bits.push("Zeva Money Rs." + Number(order.wallet_redeemed).toFixed(2) + " already taken online");
  }
  if (order.note) bits.push("Note: " + String(order.note).slice(0, 140));
  return bits.join(" | ").slice(0, 240);
}

async function branchId(cfg) {
  if (cfg.branch) return cfg.branch;
  const locations = await tool(cfg, "list_locations", {});
  const list = Array.isArray(locations) ? locations : [];
  if (!list.length) throw new Error("Afrobilling has no active location");
  return String(list[0].id);
}

let menuCache = { at: 0, branch: "", items: [] };

async function menu(cfg, branch) {
  const fresh = Date.now() - menuCache.at < 10 * 60 * 1000;
  if (fresh && menuCache.branch === branch && menuCache.items.length) return menuCache.items;
  const list = await tool(cfg, "list_menu_items", { branchId: branch });
  const items = (Array.isArray(list) ? list : []).filter(function (item) { return item && item.id; });
  menuCache = { at: Date.now(), branch: branch, items: items };
  return items;
}

// The Afrobilling order id, whatever key the tool used to name it.
function idOf(answer) {
  if (!answer) return "";
  if (typeof answer === "string") return "";
  const keys = ["id", "orderId", "orderNo", "orderNumber", "billNo", "billNumber", "number", "reference"];
  for (const key of keys) {
    if (answer[key] != null && String(answer[key]).trim()) return String(answer[key]);
  }
  if (answer.order && typeof answer.order === "object") return idOf(answer.order);
  return "";
}

// What the till reports back: its own bill number, and what it charged. The
// total is tax-inclusive there, so `net` is the item value the two menus can be
// compared on.
function billFacts(answer) {
  if (!answer || typeof answer !== "object") return {};
  const order = answer.order && typeof answer.order === "object" ? answer.order : answer;
  const total = Number(order.totalAmount != null ? order.totalAmount : order.total);
  const tax = Number(order.taxAmount || 0);
  return {
    id: idOf(order),
    number: String(order.orderNumber || order.billNumber || ""),
    total: isFinite(total) ? Math.round(total * 100) / 100 : null,
    net: isFinite(total) ? Math.round((total - (isFinite(tax) ? tax : 0)) * 100) / 100 : null
  };
}

// How much of a bill is already paid, whatever shape the till reports payments
// in. Used only to cap a redemption, so an unknown shape reads as nothing paid
// rather than as an error.
function paidOf(answer) {
  const order = answer && answer.order && typeof answer.order === "object" ? answer.order : answer || {};
  const direct = Number(order.paidAmount != null ? order.paidAmount : order.amountPaid);
  if (isFinite(direct)) return Math.round(direct * 100) / 100;
  const payments = Array.isArray(order.payments) ? order.payments : [];
  const sum = payments.reduce(function (total, payment) {
    const value = Number(payment && (payment.amount != null ? payment.amount : payment.payingAmount));
    return total + (isFinite(value) ? value : 0);
  }, 0);
  return Math.round(sum * 100) / 100;
}

// One bill on the till, by the number the counter reads out. The MCP surface has
// no "find one order" call, so the open orders are listed and the number is
// matched against what the till calls it. A bill that is not OPEN is not found
// here — which is what staff want to hear before taking money off it.
async function findBill(number) {
  const cfg = config();
  const wanted = String(number || "").trim().toUpperCase();
  if (!wanted) return { ok: false, found: false, error: "which bill number?" };
  if (cfg.off) return { ok: false, found: false, error: "afrobilling is switched off" };
  if (!cfg.key) return { ok: false, found: false, error: "no Afrobilling key on this computer (.afrobilling-key)" };

  const branch = await branchId(cfg);
  const list = await tool(cfg, "list_open_orders", { branchId: branch });
  const orders = Array.isArray(list) ? list : [];
  const hit = orders.find(function (order) {
    if (!order || typeof order !== "object") return false;
    return [order.orderNumber, order.billNumber, order.number, order.orderNo, order.id].some(function (value) {
      return value != null && String(value).trim().toUpperCase() === wanted;
    });
  });
  if (!hit) return { ok: true, found: false, bill: null };

  let full = hit;
  if (hit.id) {
    try {
      const answer = await tool(cfg, "get_order", { branchId: branch, orderId: hit.id });
      full = answer && answer.order && typeof answer.order === "object" ? answer.order : answer || hit;
    } catch (error) {
      // The list row already carries what is needed; detail is a bonus.
    }
  }
  const facts = billFacts({ order: full });
  const paid = paidOf(full);
  const due = facts.total == null ? null : Math.max(Math.round((facts.total - paid) * 100) / 100, 0);
  return {
    ok: true,
    found: true,
    bill: {
      id: facts.id || idOf(full) || String(hit.id || ""),
      number: facts.number || String(hit.orderNumber || hit.billNumber || hit.number || wanted),
      total: facts.total,
      paid: paid,
      due: due,
      status: String(full.status || hit.status || "")
    }
  };
}

async function createBillNow(cfg, order) {
  const store = readLedger();
  const known = store[order.id];
  if (known && known.billId) {
    return { ok: true, created: false, duplicate: true, bill: { id: known.billId, number: known.number || "", at: known.at } };
  }

  const branch = await branchId(cfg);
  const items = await menu(cfg, branch);
  const mapped = mapItems(order, items);
  if (mapped.missing.length) {
    return {
      ok: false,
      error:
        "not on the Afrobilling menu: " + mapped.missing.join(", ") +
        " - add it in Afrobilling, then accept the order again"
    };
  }
  if (!mapped.items.length) return { ok: false, error: "this order has no items" };

  const pickup = order.mode === "pickup";
  const args = {
    branchId: branch,
    type: pickup ? "TAKEAWAY" : "DELIVERY",
    guestName: String(order.name || "Website guest").slice(0, 80),
    notes: noteFor(order),
    items: mapped.items
  };
  if (!pickup) {
    args.delivery = {
      address: String(order.address || "").slice(0, 300),
      phone: String(order.phone || "").slice(0, 20)
    };
  }

  const answer = await tool(cfg, "create_order", args);
  const facts = billFacts(answer);
  const billId = facts.id || idOf(answer);
  store[order.id] = {
    billId: billId || "created",
    number: facts.number || "",
    at: Date.now(),
    total: facts.total != null ? facts.total : Number(order.total || 0),
    items: mapped.items.length
  };
  writeLedger(store);

  // The bill must charge what the customer was quoted. Afrobilling keeps its own
  // menu, and a price that drifted there is the counter's problem, not the
  // customer's, so it is said out loud instead of being silently different.
  let warning = null;
  const expected = Number(order.items_total || 0);
  if (facts.net != null && expected > 0 && Math.abs(facts.net - expected) > 0.5) {
    warning =
      "Afrobilling priced the items at Rs." + facts.net.toFixed(2) +
      " but the order is Rs." + expected.toFixed(2) + " - check that dish's price in Afrobilling.";
  }

  return {
    ok: true,
    created: true,
    bill: { id: billId, number: facts.number || "", total: facts.total, branch: branch },
    warning: warning
  };
}

// Creates the bill for one accepted order, at most once.
async function createBill(order) {
  const cfg = config();
  if (cfg.off) return { ok: true, skipped: "afrobilling is switched off" };
  if (!cfg.key) return { ok: false, error: "no Afrobilling key on this computer (.afrobilling-key)" };
  if (!order || !order.id) return { ok: false, error: "no order id" };

  const key = String(order.id);
  if (inFlight.has(key)) return inFlight.get(key);
  const job = (async function () {
    try {
      return await createBillNow(cfg, order);
    } catch (error) {
      return { ok: false, error: error.message };
    } finally {
      inFlight.delete(key);
    }
  })();
  inFlight.set(key, job);
  return job;
}

module.exports = {
  config,
  createBill,
  findBill,
  mapItems,
  matchLine,
  normalise,
  variantWord,
  noteFor,
  LEDGER_FILE
};
