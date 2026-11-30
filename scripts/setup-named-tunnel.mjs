#!/usr/bin/env node
// Puts the counter's printing on a permanent Cloudflare hostname.
//
//   node scripts/setup-named-tunnel.mjs
//
// Prerequisite, once per account: `cloudflared tunnel login` (a browser picks
// the zone) — it writes ~/.cloudflared/cert.pem. `zevamandiandgrills.in` must
// already be a zone in that account; its nameservers only have to be switched
// at Hostinger before the hostname answers, not before this script runs.
//
// What it does, and why each step is here:
//   tunnel create   one named tunnel (`zeva-print`) instead of a random
//                   trycloudflare hostname per start
//   cloudflared.yml its ingress config: the permanent hostname -> the local
//                   bridge on :8080, everything else 404. print-agent.js picks
//                   this file up on its own, so no code change is needed.
//   tunnel route dns the proxied CNAME print.<domain> -> <uuid>.cfargotunnel.com.
//                   Cloudflare only proxies a tunnel for records in the same
//                   account, which is why a plain CNAME from Hostinger can
//                   never work here.
//
// It never prints or writes a credential: cloudflared keeps those in
// ~/.cloudflared/<uuid>.json and the config only points at the path.

import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEPLOY = path.join(ROOT, "deploy");
const CLOUDFLARED = process.env.CLOUDFLARED || "C:\\Program Files (x86)\\cloudflared\\cloudflared.exe";
const HOME = os.homedir();
const CERT = path.join(HOME, ".cloudflared", "cert.pem");
const TUNNEL = process.env.PRINT_TUNNEL_NAME || "zeva-print";
const HOST = process.env.PRINT_PUBLIC_HOST || "print.zevamandiandgrills.in";
const CONFIG = path.join(DEPLOY, "cloudflared.yml");

function run(args, options = {}) {
  return execFileSync(CLOUDFLARED, args, { encoding: "utf8", stdio: options.quiet ? "pipe" : "inherit" });
}

function fail(message) {
  console.error("\n" + message);
  process.exit(1);
}

if (!fs.existsSync(CERT)) {
  fail(
    "No Cloudflare login on this machine: " + CERT + " is missing.\n" +
      "Run this once in a terminal and pick the zone in the browser:\n\n" +
      '  "' + CLOUDFLARED + '" tunnel login\n'
  );
}
if (!fs.existsSync(CLOUDFLARED)) fail("cloudflared is not at " + CLOUDFLARED + " (set CLOUDFLARED)");

// Is the zone actually in this account? `tunnel route dns` would fail later
// with a less obvious message.
try {
  const zones = run(["tunnel", "list"], { quiet: true });
  if (!zones.includes("ID") && !zones.trim()) throw new Error("empty");
} catch (error) {
  fail("cloudflared could not list tunnels: " + (error.stderr || error.message));
}

let tunnelId = "";
const existing = (() => {
  try {
    return run(["tunnel", "list", "--output", "json"], { quiet: true });
  } catch (error) {
    return "[]";
  }
})();
try {
  const rows = JSON.parse(existing);
  const match = rows.find((row) => row.name === TUNNEL);
  if (match) tunnelId = match.id;
} catch (error) {
  /* not JSON: fall through to create */
}

if (tunnelId) {
  console.log("Tunnel '" + TUNNEL + "' already exists: " + tunnelId);
} else {
  console.log("Creating tunnel '" + TUNNEL + "' ...");
  const output = run(["tunnel", "create", TUNNEL], { quiet: true });
  process.stdout.write(output);
  const match = output.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
  if (!match) fail("could not read the new tunnel id from cloudflared's output");
  tunnelId = match[0];
}

const credentials = path.join(HOME, ".cloudflared", tunnelId + ".json");
if (!fs.existsSync(credentials)) fail("cloudflared did not write " + credentials);

const config = [
  "# Zeva print bridge — permanent Cloudflare tunnel (scripts/setup-named-tunnel.mjs).",
  "# print-agent.js runs `cloudflared tunnel --config this run` while this file exists,",
  "# so the counter serves one fixed hostname instead of a random trycloudflare one.",
  "tunnel: " + tunnelId,
  "credentials-file: " + credentials,
  "",
  "ingress:",
  "  - hostname: " + HOST,
  "    service: http://localhost:8080",
  "  - service: http_status:404",
  ""
].join("\n");
fs.writeFileSync(CONFIG, config);
console.log("Wrote " + CONFIG);

console.log("Routing " + HOST + " to the tunnel ...");
try {
  run(["tunnel", "route", "dns", TUNNEL, HOST]);
} catch (error) {
  console.error(
    "\nCould not create the DNS record. The zone has to be in the same Cloudflare\n" +
      "account as this login, and it has to be active. Add it at dash.cloudflare.com\n" +
      "(Add a site), then run this script again."
  );
  process.exit(1);
}

console.log(
  "\nDone. " + HOST + " now points at tunnel " + tunnelId + ".\n\n" +
    "Next:\n" +
    "  1. Restart the agent so it stops using the quick tunnel:\n" +
    "       echo stop > deploy/.print-agent.stop   (waits ~5s, then exits)\n" +
    "       wscript deploy/print-agent.vbs\n" +
    "  2. Set PRINT_BRIDGE_URL in Sites -> Secrets (Production) to\n" +
    "       https://" + HOST + "/print\n" +
    "  3. Check it: https://www.zevamandiandgrills.in/api/print\n"
);
