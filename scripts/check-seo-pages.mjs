import fs from 'node:fs';
import path from 'node:path';
const DIST = path.resolve('deploy/dist');
let bad = 0;
for (const slug of ['mandi-restaurants-mangalore', 'mandi-delivery-mangalore', 'best-mandi-mangalore', 'index']) {
  const html = fs.readFileSync(path.join(DIST, slug + '.html'), 'utf8');
  const count = (re) => (html.match(re) || []).length;
  const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  let ok = true;
  for (const [, body] of ld) {
    try { JSON.parse(body); } catch (e) { ok = false; console.log(`  BAD JSON-LD in ${slug}: ${e.message}`); bad++; }
  }
  console.log(`${slug}: title=${count(/<title>/g)} canonical=${count(/rel="canonical"/g)} main=${count(/<main>/g)} ldjson=${ld.length} valid=${ok} robots=${count(/name="robots"/g)}`);
  for (const needle of ['mandi-restaurants-mangalore.html">Mandi restaurants', 'mandi-delivery-mangalore.html">Mandi delivery']) {
    if (!html.includes(needle)) { console.log(`  MISSING footer link in ${slug}: ${needle}`); bad++; }
  }
}
const a = fs.readFileSync(path.join(DIST, 'mandi-restaurants-mangalore.html'), 'utf8');
console.log('page A h1:', (a.match(/<h1>[\s\S]*?<\/h1>/) || [''])[0].replace(/\s+/g, ' '));
console.log('page A tables:', (a.match(/class="bm-table/g) || []).length, 'faqs:', (a.match(/<details class="faq"/g) || []).length);
const b = fs.readFileSync(path.join(DIST, 'mandi-delivery-mangalore.html'), 'utf8');
console.log('page B h1:', (b.match(/<h1>[\s\S]*?<\/h1>/) || [''])[0].replace(/\s+/g, ' '));
console.log('page B tables:', (b.match(/class="bm-table/g) || []).length, 'faqs:', (b.match(/<details class="faq"/g) || []).length);
process.exitCode = bad ? 1 : 0;
console.log(bad ? `FAILURES: ${bad}` : 'all pages OK');
