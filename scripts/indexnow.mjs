#!/usr/bin/env node
// Tell IndexNow about a page the moment it ships.
//
// IndexNow is a ping, not a crawler: the site hosts a key file named after the
// key (deploy/dist/<key>.txt, whose only content is the key), and a POST names
// the key, where to find it and the URLs that changed. One request reaches
// every participating engine — Bing (and so Copilot), Yandex, Seznam and Naver
// — at https://api.indexnow.org/indexnow, which fans it out. Google does not
// take part and learns from sitemap.xml instead.
//
// The key file is public on purpose: it is the proof that whoever submits owns
// the host, so the key is committed with the page, not kept as a secret.
//
// Usage, from the project root:
//   node scripts/indexnow.mjs                                   # every URL in sitemap.xml
//   node scripts/indexnow.mjs best-restaurants-mangalore halal-restaurants-mangalore
//   node scripts/indexnow.mjs --dry best-restaurants-mangalore   # check, submit nothing
//
// A run first reads the key file over HTTPS from the live site, because an
// engine rejects the submission when the key does not match what it fetches.
// So deploy first, then submit.
//
// Answers: 200 the URLs were accepted; 202 accepted while the key is still
// being verified (normal on a host's first submission, and it stays queued);
// 400 malformed body; 403 the key does not match the file served; 422 the URLs
// do not belong to the host; 429 too many requests.

import fs from "node:fs";
import path from "node:path";

const DIST = path.resolve("deploy", "dist");
const SITE = "https://www.zevamandiandgrills.in";
const HOST = new URL(SITE).host;
const ENDPOINT = "https://api.indexnow.org/indexnow";

const args = process.argv.slice(2);
const dry = args.includes("--dry");
const wanted = args.filter((a) => !a.startsWith("--"));

function fail(message) {
  console.error(message);
  process.exit(1);
}

// Exactly one 32-hex .txt at the site root, named after its own content.
function readKey() {
  const files = fs.existsSync(DIST)
    ? fs.readdirSync(DIST).filter((f) => /^[0-9a-f]{32}\.txt$/.test(f))
    : [];
  if (files.length !== 1) {
    fail(
      `Expected one IndexNow key file (deploy/dist/<32 hex>.txt), found ${files.length}.\n` +
        'Create one with: node -e "process.stdout.write(require(\'node:crypto\').randomBytes(16).toString(\'hex\'))"'
    );
  }
  const file = files[0];
  const key = fs.readFileSync(path.join(DIST, file), "utf8").trim();
  if (key !== file.replace(/\.txt$/, "")) {
    fail(`${file} must contain exactly the key it is named after (found ${key.length} chars).`);
  }
  return { file, key };
}

// Every <loc> in the sitemap, or the slugs given on the command line.
function pickUrls() {
  if (wanted.length) {
    return wanted.map((slug) => {
      if (/^https?:\/\//.test(slug)) return slug;
      return `${SITE}/${slug.replace(/^\/+/, "")}`;
    });
  }
  const sitemap = path.join(DIST, "sitemap.xml");
  if (!fs.existsSync(sitemap)) fail("No deploy/dist/sitemap.xml to read URLs from.");
  const urls = [...fs.readFileSync(sitemap, "utf8").matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim());
  if (!urls.length) fail("sitemap.xml has no <loc> entries.");
  return urls;
}

const { file, key } = readKey();
const keyLocation = `${SITE}/${file}`;
const urls = pickUrls();
const foreign = urls.filter((u) => {
  try { return new URL(u).host !== HOST; } catch { return true; }
});
if (foreign.length) fail(`These URLs are not on ${HOST}:\n  ${foreign.join("\n  ")}`);

console.log(`key      ${key}  (${file})`);
console.log(`key URL  ${keyLocation}`);
console.log(`urls     ${urls.length}`);
for (const u of urls) console.log(`  ${u}`);
if (dry) {
  console.log("\n--dry: nothing submitted.");
  process.exit(0);
}

// The engine will fetch this URL; a key the live site does not answer makes
// the whole submission a 403, so check it here where the error is readable.
let served;
try {
  const res = await fetch(`${keyLocation}?cb=${Date.now()}`, { headers: { "cache-control": "no-cache" } });
  served = res.ok ? (await res.text()).trim() : null;
  console.log(`\nlive key ${res.status} ${res.ok ? "ok" : "not ok"}`);
} catch (e) {
  fail(`Could not read ${keyLocation}: ${e.message}`);
}
if (served !== key) {
  fail(
    `The live key file does not match the local one (got ${served === null ? "no body" : JSON.stringify(served.slice(0, 60))}).\n` +
      "Deploy the site first, then run this again."
  );
}

const body = {
  host: HOST,
  key,
  keyLocation,
  urlList: urls
};
const res = await fetch(ENDPOINT, {
  method: "POST",
  headers: { "content-type": "application/json; charset=utf-8" },
  body: JSON.stringify(body)
});
const text = (await res.text()).trim();
console.log(`\nPOST ${ENDPOINT} -> ${res.status} ${res.statusText}`);
if (text) console.log(text.slice(0, 500));

const meaning = {
  200: "URLs accepted.",
  202: "Accepted; the key is still being verified (normal on the first submission).",
  400: "Malformed request.",
  403: "Key does not match the file the site serves.",
  422: "The URLs do not belong to this host, or the key file was not found.",
  429: "Too many submissions; wait before retrying."
};
console.log(meaning[res.status] || "Unexpected answer — read the body above.");
process.exit(res.status === 200 || res.status === 202 ? 0 : 1);
