/* ============================================================
   Zeva Mandi & Grills — the counter's print agent

   Keeps the two things printing needs alive on the counter computer:
   the print bridge on :8080 and the Cloudflare tunnel the site posts
   through. Either one dying is restarted here, and the tunnel's new
   address is announced to the site, so a reboot needs nobody at the
   keyboard.

   WHY THE ANNOUNCE
     A free quick tunnel gets a different hostname every time
     cloudflared starts (https://<random>.trycloudflare.com), which is
     why PRINT_BRIDGE_URL in Sites used to have to be re-pasted after
     every restart. Now this agent reads the address out of
     cloudflared's own output and POSTs it to /api/bridge/announce,
     authenticated with the same print token every print carries. The
     Worker stores it in D1 and prints to it; the Sites secret is only
     the fallback when no announcement has ever arrived.

   RUN
     node print-agent.js                # foreground, logs to the console
     wscript print-agent.vbs            # no window (what the task runs)

   INSTALL (starts at logon, restarts if it stops)
     powershell -NoProfile -ExecutionPolicy Bypass -File scripts/install-print-agent.ps1

   FILES
     .print-token        the shared secret (gitignored) - the site's copy is
                         the PRINT_BRIDGE_TOKEN secret
     .print-agent.log    what happened, newest last (gitignored)
   ============================================================ */

"use strict";

const { spawn } = require("child_process");
const fs = require("fs");
const path = require("path");

const HERE = __dirname;
const TOKEN_FILE = path.join(HERE, ".print-token");
const LOG_FILE = path.join(HERE, ".print-agent.log");
// Touching this file asks for a clean stop: the agent puts its children down
// and exits 0, which is what tells print-agent.vbs not to start it again.
const STOP_FILE = path.join(HERE, ".print-agent.stop");
const SITE = String(process.env.ZEVA_SITE || "https://www.zevamandiandgrills.in").replace(/\/+$/, "");
const PORT = Number(process.env.BRIDGE_PORT || 8080);
const CLOUDFLARED = process.env.CLOUDFLARED || "C:\\Program Files (x86)\\cloudflared\\cloudflared.exe";
// A named tunnel (deploy/cloudflared.yml) has one permanent hostname, so there
// is nothing to read out of cloudflared's output and nothing to re-paste. A
// quick tunnel is still supported: with no file here the agent keeps using one
// and announcing its random address.
const NAMED_CONFIG = path.join(HERE, "cloudflared.yml");
const KITCHEN = process.env.PRINT_KITCHEN_PRINTER || "KOT";
const RESTART_MS = 5000;
const ANNOUNCE_RETRY_MS = 15000;
const ANNOUNCE_RETRY_MAX = 120; // ~30 minutes of trying, then the next restart asks again
// Re-announce often: a quick tunnel changes hostname on every start, and the
// site prints to whatever it heard last, so five minutes is the longest a
// restart may go before the counter and the site agree again.
const ANNOUNCE_HEARTBEAT_MS = 5 * 60 * 1000;

function log(message) {
  const line = new Date().toISOString() + " " + message;
  console.log(line);
  try {
    // One rollover only: this runs for months, and the log must never grow
    // until the disk complains.
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 2 * 1024 * 1024) {
      fs.renameSync(LOG_FILE, LOG_FILE + ".1");
    }
    fs.appendFileSync(LOG_FILE, line + "\n");
  } catch (error) {
    /* a log that cannot be written must not stop the printers */
  }
}

function readToken() {
  if (process.env.PRINT_BRIDGE_TOKEN) return String(process.env.PRINT_BRIDGE_TOKEN).trim();
  try {
    const value = fs.readFileSync(TOKEN_FILE, "utf8").trim();
    if (value) return value;
  } catch (error) {
    /* reported below */
  }
  log("no .print-token and no PRINT_BRIDGE_TOKEN: the site cannot authenticate, stopping");
  process.exit(1);
}

const TOKEN = readToken();

let bridge = null;
let tunnel = null;
let tunnelUrl = "";
let stopped = false;

/* ------------------------------------------------------------
   The bridge (port 8080, prints and bills)
   ------------------------------------------------------------ */
function startBridge() {
  if (stopped) return;
  log("starting the print bridge on :" + PORT);
  bridge = spawn(process.execPath, [path.join(HERE, "printer-bridge.js")], {
    cwd: HERE,
    env: Object.assign({}, process.env, {
      PRINT_BRIDGE_TOKEN: TOKEN,
      PRINT_KITCHEN_PRINTER: KITCHEN,
      BRIDGE_PORT: String(PORT)
    }),
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
  bridge.stdout.on("data", function (chunk) {
    const text = String(chunk).trim();
    if (text) log("bridge: " + text);
  });
  bridge.stderr.on("data", function (chunk) {
    const text = String(chunk).trim();
    if (text) log("bridge! " + text);
  });
  bridge.on("error", function (error) {
    log("bridge could not start: " + error.message);
  });
  bridge.on("exit", function (code, signal) {
    if (stopped) return;
    log("the bridge stopped (" + (signal || code) + "); restarting in " + RESTART_MS / 1000 + "s");
    bridge = null;
    setTimeout(startBridge, RESTART_MS);
  });
}

/* ------------------------------------------------------------
   The tunnel (and telling the site where it is)
   ------------------------------------------------------------ */
async function announce(url, attempt) {
  attempt = attempt || 1;
  if (stopped || url !== tunnelUrl) return;
  try {
    const response = await fetch(SITE + "/api/bridge/announce", {
      method: "POST",
      headers: { "content-type": "application/json", "x-print-token": TOKEN },
      body: JSON.stringify({ url: url })
    });
    const data = await response.json().catch(function () { return {}; });
    if (response.ok && data && data.ok) {
      log("the site now prints through " + (data.url || url));
      return;
    }
    log("announce refused (" + response.status + " " + ((data && data.error) || "") + "); will retry");
  } catch (error) {
    log("announce failed (" + error.message + "); will retry");
  }
  if (attempt < ANNOUNCE_RETRY_MAX && !stopped) {
    setTimeout(function () { announce(url, attempt + 1); }, ANNOUNCE_RETRY_MS);
  }
}

// The hostname a named tunnel serves, from PRINT_PUBLIC_HOST or the config's
// first `hostname:` line. Empty means "no named tunnel configured".
function namedHost() {
  const fromEnv = String(process.env.PRINT_PUBLIC_HOST || "").trim();
  if (fromEnv) return fromEnv.replace(/^https?:\/\//i, "").replace(/\/.*$/, "");
  try {
    const text = fs.readFileSync(NAMED_CONFIG, "utf8");
    const found = text.match(/^\s*-?\s*hostname:\s*([^\s#]+)/m);
    return found ? found[1] : "";
  } catch (error) {
    return "";
  }
}

function startTunnel() {
  if (stopped) return;
  const host = namedHost();
  if (host) {
    startNamedTunnel(host);
    return;
  }
  log("starting the tunnel to http://localhost:" + PORT);
  tunnel = spawn(CLOUDFLARED, ["tunnel", "--url", "http://localhost:" + PORT, "--no-autoupdate"], {
    cwd: HERE,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
  // The address is printed on stderr and can straddle two chunks, so scan the
  // tail of the output rather than one read at a time.
  let recent = "";
  function scan(chunk) {
    recent = (recent + String(chunk)).slice(-4000);
    const found = recent.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/i);
    if (found && found[0] !== tunnelUrl) {
      tunnelUrl = found[0];
      log("tunnel address is " + tunnelUrl);
      announce(tunnelUrl);
    }
  }
  tunnel.stdout.on("data", scan);
  tunnel.stderr.on("data", scan);
  tunnel.on("error", function (error) {
    log("cloudflared could not start (" + error.message + "); is it installed at " + CLOUDFLARED + "?");
  });
  tunnel.on("exit", function (code, signal) {
    if (stopped) return;
    log("the tunnel stopped (" + (signal || code) + "); restarting in " + RESTART_MS / 1000 + "s");
    tunnel = null;
    tunnelUrl = "";
    setTimeout(startTunnel, RESTART_MS);
  });
}

/* A named tunnel: one permanent hostname (deploy/cloudflared.yml), so nothing
   has to be read out or re-pasted. The address is announced once per start
   anyway, which repairs a fresh database without anybody noticing. */
function startNamedTunnel(host) {
  log("starting the named tunnel for https://" + host);
  tunnel = spawn(CLOUDFLARED, ["tunnel", "--config", NAMED_CONFIG, "--no-autoupdate", "run"], {
    cwd: HERE,
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
  function note(chunk) {
    const text = String(chunk).trim();
    if (!text) return;
    if (/error|failed|Registered tunnel connection|Connection .* registered/i.test(text)) {
      log("tunnel: " + text.slice(0, 300));
    }
  }
  tunnel.stdout.on("data", note);
  tunnel.stderr.on("data", note);
  tunnel.on("error", function (error) {
    log("cloudflared could not start (" + error.message + "); is it installed at " + CLOUDFLARED + "?");
  });
  tunnel.on("exit", function (code, signal) {
    if (stopped) return;
    log("the tunnel stopped (" + (signal || code) + "); restarting in " + RESTART_MS / 1000 + "s");
    tunnel = null;
    setTimeout(startTunnel, RESTART_MS);
  });
  announce("https://" + host);
}

function shutdown() {
  stopped = true;
  log("print agent stopping");
  for (const child of [bridge, tunnel]) {
    try {
      if (child && !child.killed) child.kill();
    } catch (error) {
      /* already gone */
    }
  }
  process.exit(0);
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

// A clean stop has to be possible from a script, and it must exit 0 so the
// launcher's restart loop ends instead of fighting the next run.
setInterval(function () {
  if (!fs.existsSync(STOP_FILE)) return;
  try {
    fs.unlinkSync(STOP_FILE);
  } catch (error) {
    /* gone already */
  }
  shutdown();
}, 3000);
process.on("unhandledRejection", function (error) {
  log("unhandled: " + ((error && error.message) || error));
});

// A stop request left over from the last run must not stop this one.
try {
  if (fs.existsSync(STOP_FILE)) fs.unlinkSync(STOP_FILE);
} catch (error) {
  /* nothing to clear */
}

log("print agent starting (bridge :" + PORT + ", kitchen queue " + KITCHEN + ", site " + SITE + ")");
startBridge();
startTunnel();

// The address rarely changes, but a Worker deploy or a restored database must
// not leave the site printing to yesterday's tunnel.
setInterval(function () {
  if (tunnelUrl) announce(tunnelUrl);
}, ANNOUNCE_HEARTBEAT_MS);
