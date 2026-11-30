/**
 * Generates the two Mangalore SEO landing pages from the shell of
 * `deploy/dist/best-mandi-mangalore.html`:
 *
 *   /mandi-restaurants-mangalore  — the list of every mandi restaurant in and
 *                                   around Mangalore, grouped by area, which is
 *                                   the page that answers brand-name searches
 *                                   ("Manha's Mandi", "Ridan Mandi", "Kuzhi Mandi"…)
 *                                   and "mandi restaurants in Mangalore" lists.
 *   /mandi-delivery-mangalore     — mandi home delivery: how to order, where we
 *                                   deliver, minimum order and timing.
 *
 * The site has no build step: this script exists only so the two pages keep the
 * same header, footer and inline CSS as the rest of the site instead of a
 * copy that drifts. Output is committed; re-run after editing this file:
 *
 *   node scripts/gen-mandi-pages.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const DIST = path.join(ROOT, 'deploy', 'dist');
const ORIGIN = 'https://www.zevamandiandgrills.in';
const BASE = path.join(DIST, 'best-mandi-mangalore.html');

const shell = fs.readFileSync(BASE, 'utf8');

const metaStart = shell.indexOf('<meta name="robots"');
const metaEnd = shell.indexOf('<link rel="icon"');
if (metaStart < 0 || metaEnd < metaStart) throw new Error('head anchors not found in ' + BASE);

const esc = (s) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function build({ slug, head, schemas, body }) {
  let html = shell.slice(0, metaStart) + head + shell.slice(metaEnd);
  html = html.replace(/\s*<script type="application\/ld\+json">[\s\S]*?<\/script>/g, '');
  html = html.replace(/<main>[\s\S]*<\/main>/, '<main>\n' + body + '\n</main>');
  html = html.replace(
    '</head>',
    schemas
      .map((s) => '<script type="application/ld+json">\n' + JSON.stringify(s, null, 2) + '\n</script>')
      .join('\n') + '\n</head>'
  );
  const mains = (html.match(/<main>/g) || []).length;
  const ends = (html.match(/<\/main>/g) || []).length;
  if (mains !== 1 || ends !== 1) throw new Error(`${slug}: main tags ${mains}/${ends}`);
  fs.writeFileSync(path.join(DIST, slug + '.html'), html);
  return `deploy/dist/${slug}.html (${(html.length / 1024).toFixed(1)} KB)`;
}

const RESTAURANT_ID = ORIGIN + '/#restaurant';

function breadcrumb(slug, name) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Home', item: ORIGIN + '/' },
      { '@type': 'ListItem', position: 2, name, item: `${ORIGIN}/${slug}` }
    ]
  };
}

function faqSchema(faqs) {
  return {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: faqs.map((f) => ({
      '@type': 'Question',
      name: f.q,
      acceptedAnswer: { '@type': 'Answer', text: f.a }
    }))
  };
}

function faqHtml(faqs) {
  return `<div class="faq-list reveal">
${faqs
  .map(
    (f, i) => `    <details class="faq"${i === 0 ? ' open' : ''}>
      <summary>${f.q}</summary>
      <div class="ans">${f.aHtml || f.a}</div>
    </details>`
  )
  .join('\n')}
    <div class="faq-cta">
      <a class="btn btn-maroon" href="menu.html">See the menu</a>
      <a class="btn btn-outline" href="tel:+917022771888">Call 070227 71888</a>
    </div>
  </div>`;
}

function table(caption, head, rows) {
  return `<table class="bm-table reveal">
    <caption>${caption}</caption>
    <thead><tr>${head.map((h) => `<th>${h}</th>`).join('')}</tr></thead>
    <tbody>
${rows.map((r) => '      <tr>' + r.map((c) => `<td${/^[₹\d]/.test(c) ? ' class="num"' : ''}>${c}</td>`).join('') + '</tr>').join('\n')}
    </tbody>
  </table>`;
}

/* ------------------------------------------------------------------ *
 * Page 1 — every mandi restaurant in and around Mangalore
 * ------------------------------------------------------------------ */

const places = [
  ['Zeva Mandi &amp; Grills', 'Bolar, Morgans Gate Rd', 'PAGE', 'Charcoal-grilled chicken, mutton, prawn and fish mandi, unlimited rice for dine-in, 4.7★ · 134 reviews.'],
  ["Manha's Mandi", 'Kallapu / Thokottu', 'Out of our zone', 'Mandi trays, chicken and mutton.'],
  ['Ridan Mandi', 'Kallapu', 'Out of our zone', 'Mandi restaurant.'],
  ['Maraheb Restaurant', 'Kallapu', 'Out of our zone', 'Mandi and Arabic dishes.'],
  ['Kuzhi Mandi Restaurant', 'Kankanady / Falnir', 'Short ride', 'Mandi restaurant; a second branch serves Deralakatte.'],
  ['Kuzhi Mandi Restaurant (Deralakatte)', 'Deralakatte', 'Out of our zone', 'Mandi restaurant.'],
  ['Mandi Stories', 'Hampankatta / Attavar', 'Short ride', 'Mandi restaurant on the city side.'],
  ['Rimaal Mandi &amp; Grills', 'Attavar', 'Short ride', 'Mandi and grills.'],
  ['Afghani Mandi', 'Kadri', 'Across town', 'Afghani-style mandi.'],
  ['Bait Al Mandi', 'Surathkal', 'Out of our zone', 'Mandi restaurant in the north of the city.'],
  ['Royal Mandi House', 'Hampankatta', 'Short ride', 'Mandi restaurant.'],
  ['Danish Daawat Mandi', 'Jeppinamogaru', 'Across town', 'Mandi restaurant.'],
  ['Gulf Mandi &amp; Grills', 'Deralakatte', 'Out of our zone', 'Mandi and grills.'],
  ["Rahmath's Mandi Family Restaurant", 'Kankanady', 'Short ride', 'Mandi with family seating.'],
  ['Ridan Mandi Family Restaurant', 'Bantwal outskirts', 'Out of our zone', 'Mandi with family seating.'],
  ['Bamboo Restaurant', 'Kankanady', 'Short ride', 'Multi-cuisine restaurant that also serves mandi.'],
  ['Danish Bamboo House', 'Falnir', 'Short ride', 'Multi-cuisine restaurant that also serves mandi.'],
  ['Royal Gazebo Restaurant', 'Hampankatta', 'Short ride', 'Multi-cuisine restaurant that also serves mandi.'],
  ['Taj Rasoi', 'Bendoor', 'Walking distance', 'Multi-cuisine restaurant with mandi on the menu.'],
  ['Malabar Bites', 'Attavar', 'Short ride', 'Multi-cuisine with mandi.'],
  ['Knight Out Cafe', 'Pandeshwar', 'Short ride', 'Cafe that also serves mandi.'],
  ['Savoury Restaurant', 'City Centre Mall', 'Short ride', 'Multi-cuisine restaurant in the mall.'],
  ['Samak Dine', 'Balmatta', 'Walking distance', 'Multi-cuisine restaurant with mandi.'],
  ['Hub Afghani Majlis', 'Deralakatte', 'Out of our zone', 'Mandi restaurant.'],
  ["Chef's Food &amp; Kerala Cuisine", 'Maroli', 'Across town', 'Kerala and multi-cuisine food with mandi.'],
  ['Baraka Restaurant', 'Mangalore', 'Across town', 'Mandi and Arabic dishes.']
];

const listRows = places.map(([name, area, , note]) => {
  const isZeva = note.startsWith('Charcoal');
  return [
    isZeva ? `<a href="index.html"><strong>${name}</strong></a>` : name,
    area,
    isZeva ? `<strong>${note}</strong>` : note
  ];
});

const areaRows = [
  ['Bolar · Jeppu · Morgans Gate Rd', 'Zeva Mandi &amp; Grills', 'Our own dining room — 0 km.'],
  ['Bendoor · Balmatta · Attavar · Hampankatta', 'Taj Rasoi, Samak Dine, Mandi Stories, Rimaal Mandi &amp; Grills, Malabar Bites, Royal Mandi House, Royal Gazebo, Savoury (City Centre Mall)', 'Walking distance to a short ride — inside our free delivery zone.'],
  ['Kankanady · Falnir · Pandeshwar · Maroli · Kudroli', 'Kuzhi Mandi, Rahmath\'s Mandi, Bamboo, Danish Bamboo House, Knight Out Cafe, Chef\'s Food', 'Short ride — the near edge of our delivery zone.'],
  ['Kadri · Jeppinamogaru', 'Afghani Mandi, Danish Daawat Mandi', 'Across town — call before ordering delivery.'],
  ['Deralakatte', 'Kuzhi Mandi (Deralakatte), Gulf Mandi &amp; Grills, Hub Afghani Majlis', 'Roughly 11 km out — collection or dine-in at their place, or call us to agree a delivery charge.'],
  ['Kallapu · Thokottu', "Manha's Mandi, Ridan Mandi, Maraheb", 'Roughly 10 km out — outside our free delivery zone.'],
  ['Surathkal (north)', 'Bait Al Mandi', 'Roughly 16 km out — outside our free delivery zone.'],
  ['Bantwal outskirts', 'Ridan Mandi Family Restaurant', 'Roughly 25 km out — outside our delivery zone.']
];

const faqsA = [
  {
    q: 'How many mandi restaurants are there in Mangalore?',
    a: 'This page counts twenty-six places serving mandi in and around Mangaluru: fourteen dedicated mandi restaurants and twelve multi-cuisine restaurants that also serve mandi, from Bolar and Hampankatta out to Deralakatte, Surathkal and Bantwal. The list is compiled from public listings and changes as restaurants open and close, so check with the restaurant before travelling.'
  },
  {
    q: 'Which mandi restaurant is closest to Hampankatta, Balmatta or Attavar?',
    a: 'Mandi Stories (Hampankatta / Attavar), Rimaal Mandi & Grills (Attavar), Malabar Bites (Attavar), Royal Mandi House and Royal Gazebo (Hampankatta), Samak Dine (Balmatta) and Savoury at City Centre Mall are all within a couple of kilometres of Zeva Mandi & Grills in Bolar, and all of them are inside Zeva\'s free 3.5 km delivery zone.'
  },
  {
    q: 'Which mandi restaurants in Mangalore deliver?',
    a: 'Several do, usually through the delivery apps or their own phone line. Zeva Mandi & Grill delivers from Bolar itself: free inside 3.5 km (6 km for Zeva Gold members), minimum order ₹480, daily 12 PM to 11 PM, ordered on the menu page, in the app or by calling 070227 71888.'
  },
  {
    q: 'Which mandi in Mangalore is best for a family?',
    a: 'Look for a menu that says what each tray feeds and room for children. At Zeva, QTR feeds one, HALF two, 3/4 three and FULL four, there is family seating, dine-in mandi comes with unlimited rice refilled at the table, and groups of six or more are asked to call ahead so the table is ready.'
  },
  {
    q: 'Is mandi in Mangalore halal?',
    a: 'The dedicated mandi restaurants in Mangalore are halal by default, and multi-cuisine places vary — confirm with the restaurant, and ask whether halal covers the whole menu or only the mandi. Every item at Zeva Mandi & Grills, starters to desserts, is 100% halal.'
  },
  {
    q: 'Which mandi restaurant is open late in Mangalore?',
    a: 'Zeva Mandi & Grills serves daily from 12 PM to 11 PM with no weekly closing day. Hours change between restaurants and around Ramadan, so call ahead for any of the places on this list.'
  },
  {
    q: 'Why is Zeva first on this list?',
    a: 'Because this is the Zeva Mandi & Grills website. The other twenty-five names are here because people search for them and because they are the honest answer to "where else can I get mandi in Mangalore" — each entry says only its area and the kind of food it serves, nothing more.'
  }
];

const bodyA = `<section class="page-hero">
  <div class="wrap">
    <span class="kicker">Mandi map · Mangaluru 2026</span>
    <h1>Mandi restaurants in <span class="accent">Mangalore</span></h1>
    <p>Every mandi restaurant and mandi-serving kitchen in and around Mangaluru — twenty-six of them, grouped by area, from Bolar and Hampankatta out to Deralakatte, Surathkal and Bantwal.</p>
    <div class="hero-cta">
      <a class="btn btn-gold" href="tel:+917022771888">Call 070227 71888</a>
      <a class="btn btn-outline" href="menu.html">Mandi menu &amp; prices</a>
    </div>
  </div>
</section>

<div class="wrap faq-wrap bm-body">
  <div class="bm-answer reveal">
    <p><strong>Short answer:</strong> Mandi has spread right across Mangalore. The dedicated mandi restaurants cluster in Kallapu and Thokottu (Manha's Mandi, Ridan Mandi, Maraheb), in Kankanady and Falnir (Kuzhi Mandi, Rahmath's, Bamboo, Danish Bamboo House), in Hampankatta and Attavar (Mandi Stories, Rimaal, Royal Mandi House, Royal Gazebo, Malabar Bites), and further out in Deralakatte, Kadri, Surathkal and Bantwal. In the centre of town, <a href="index.html">Zeva Mandi &amp; Grills</a> on Morgans Gate Road, Bolar, is one of the highest-rated, at 4.7 out of 5 from 134 Google reviews.</p>
    <p><strong>Disclosure:</strong> this is Zeva's own website, so Zeva is listed first. Every other entry carries only what a public listing says — the name, the area and whether it is a mandi restaurant or a multi-cuisine kitchen that serves mandi. No rating, price or opening time is claimed for anyone else, because those change and we cannot verify them.</p>
  </div>

  <h2 class="reveal">The mandi restaurants of <span class="accent">Mangalore</span>, area by area</h2>
  ${table('Mandi restaurants in and around Mangaluru, with the area each one is in. Check opening hours with the restaurant.', ['Restaurant', 'Where', 'What you get'], listRows)}
  <p class="reveal">Twenty-five other kitchens, one website — if you are searching for a specific name, it is in that table: Manha's Mandi, Ridan Mandi (Kallapu and Bantwal), Maraheb, Kuzhi Mandi (Kankanady and Deralakatte), Mandi Stories, Rimaal Mandi &amp; Grills, Afghani Mandi, Bait Al Mandi, Royal Mandi House, Danish Daawat, Gulf Mandi &amp; Grills, Rahmath's Mandi, Bamboo, Danish Bamboo House, Royal Gazebo, Taj Rasoi, Malabar Bites, Knight Out Cafe, Savoury, Samak Dine, Hub Afghani Majlis, Chef's Food, Baraka.</p>

  <h2 class="reveal">Mandi in each part of <span class="accent">Mangalore</span></h2>
  ${table('Where the mandi is, area by area — and how far that is from Zeva in Bolar.', ['Area', 'Mandi restaurants there', 'Distance from Bolar'], areaRows)}
  <p class="reveal">The distance column is the one that matters for delivery. Our own delivery is free inside 3.5 km of Morgans Gate Road and 6 km for Zeva Gold members; beyond that the counter agrees a charge on the phone before the order is fired. <a href="mandi-delivery-mangalore.html"><strong>How mandi delivery in Mangalore works →</strong></a></p>

  <h2 class="reveal">How to choose between them</h2>
  <p>Almost every mandi menu in Mangalore reads the same on paper — chicken, mutton, alfaham, a tray of rice. These five things are what actually separate one from another:</p>
  <ul class="bm-list reveal">
    <li><b>Is the meat grilled over charcoal?</b> Alfaham that comes out of an oven tastes different from alfaham that sat over coals. The smoke in the rice comes from the grill, not from a spice mix.</li>
    <li><b>How is the rice cooked?</b> Basmati cooked in the meat's own stock, then smoked, is the traditional method. Rice that is coloured and reheated is the shortcut.</li>
    <li><b>Does the menu say what a portion feeds?</b> QTR / HALF / 3/4 / FULL with a number of people beside each one is how a family table gets planned without guessing.</li>
    <li><b>What happens after the first serving?</b> Dine-in mandi with unlimited rice refills is a different meal from a single packed tray.</li>
    <li><b>How consistent is it?</b> Read the review count next to the stars. Four-point-something across a hundred-plus reviews describes a kitchen that turns out the same plate on a quiet Tuesday.</li>
  </ul>

  <h2 class="reveal">Where Zeva sits on this <span class="accent">list</span></h2>
  <ul class="bm-grid reveal">
    <li><b>4.7&#9733; · 134 reviews</b><span>One of the highest Google ratings of any mandi restaurant in Mangalore.</span></li>
    <li><b>Live charcoal grills</b><span>Chicken and mutton go over real coals, then the smoke is folded into the rice.</span></li>
    <li><b>Mandi from ₹250</b><span>QTR ₹250, HALF ₹520, 3/4 ₹740, FULL ₹980 for chicken; mutton ₹420 to ₹1,850.</span></li>
    <li><b>Unlimited rice, dine-in</b><span>Every dine-in tray comes with rice refilled free at the table.</span></li>
    <li><b>100% halal</b><span>Starters, grills, mandi and desserts — the whole menu.</span></li>
    <li><b>Open 12 PM – 11 PM</b><span>Seven days a week, in Bolar, near Zudio on Morgans Gate Road.</span></li>
  </ul>
  <p class="reveal">Read the full case: <a href="best-mandi-mangalore.html"><strong>why guests rate Zeva the best mandi in Mangalore →</strong></a> · <a href="unlimited-mandi-mangalore.html"><strong>unlimited mandi rice →</strong></a> · <a href="menu.html"><strong>the menu with prices →</strong></a></p>

  <h2 class="reveal">Questions people ask about mandi in <span class="accent">Mangalore</span></h2>
  ${faqHtml(faqsA)}

  <div class="note reveal">
    <div class="ico" aria-hidden="true">🗺️</div>
    <ul>
      <li>Zeva Mandi &amp; Grills — Shop no G03 Jeppu, Arfa Mirage tower, Morgans Gate Rd, Bolar, Mangaluru 575001. <a href="visit.html">Directions and map</a>.</li>
      <li>Open daily 12 PM – 11 PM · <a href="tel:+917022771888">070227 71888</a></li>
      <li>Delivery free inside 3.5 km, minimum order ₹480 — <a href="mandi-delivery-mangalore.html">mandi delivery in Mangalore</a>.</li>
      <li>Prices exclude GST (2.5% CGST + 2.5% SGST on food).</li>
    </ul>
  </div>
</div>`;

const schemasA = [
  {
    '@context': 'https://schema.org',
    '@type': 'ItemList',
    name: 'Mandi restaurants in Mangalore',
    description:
      'Mandi restaurants and mandi-serving multi-cuisine restaurants in and around Mangaluru, grouped by area. Compiled from public listings; check each restaurant before travelling.',
    numberOfItems: places.length,
    itemListOrder: 'https://schema.org/ItemListOrderAscending',
    itemListElement: places.map(([name, area, , note], i) => ({
      '@type': 'ListItem',
      position: i + 1,
      item: {
        '@type': 'Restaurant',
        name: note.startsWith('Charcoal') ? 'Zeva Mandi & Grills' : name.replace(/&amp;/g, '&'),
        servesCuisine: 'Mandi',
        address: {
          '@type': 'PostalAddress',
          addressLocality: area.replace(/&amp;/g, '&').split(',')[0].trim(),
          addressRegion: 'Karnataka',
          addressCountry: 'IN'
        },
        ...(note.startsWith('Charcoal') ? { '@id': RESTAURANT_ID, url: ORIGIN + '/' } : {})
      }
    }))
  },
  {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    '@id': RESTAURANT_ID,
    name: 'Zeva Mandi & Grills',
    url: ORIGIN + '/',
    telephone: '+91 70227 71888',
    priceRange: '₹30–1850',
    servesCuisine: ['Mandi', 'Arabic', 'Turkish', 'Grills'],
    hasMenu: ORIGIN + '/menu',
    acceptsReservations: true,
    address: {
      '@type': 'PostalAddress',
      streetAddress: 'Shop no G03 Jeppu, Arfa Mirage tower, Morgans Gate Rd, Bolar',
      addressLocality: 'Mangaluru',
      addressRegion: 'Karnataka',
      postalCode: '575001',
      addressCountry: 'IN'
    },
    areaServed: [
      'Bolar', 'Jeppu', 'Morgans Gate Road', 'Balmatta', 'Hampankatta', 'Bendoor',
      'Attavar', 'Kudroli', 'Kankanady', 'Falnir', 'Pandeshwar', 'Maroli',
      'Mangaluru', 'Mangalore'
    ].map((n) => ({ '@type': 'Place', name: `mandi near ${n}, Mangalore` }))
  },
  faqSchema(faqsA),
  breadcrumb('mandi-restaurants-mangalore', 'Mandi restaurants in Mangalore')
];

/* ------------------------------------------------------------------ *
 * Page 2 — mandi home delivery
 * ------------------------------------------------------------------ */

const deliveryRows = [
  ['Bolar · Jeppu · Morgans Gate Rd', '0 – 1 km', 'Free'],
  ['Balmatta · Bendoor · Attavar · Hampankatta · Kudroli', '1 – 2.5 km', 'Free'],
  ['Kankanady · Falnir · Pandeshwar · Maroli', '2.5 – 3.5 km', 'Free'],
  ['Kadri · Jeppinamogaru · City Centre', '3.5 – 6 km', 'Free for Zeva Gold members; otherwise agreed on the phone'],
  ['Deralakatte · Kallapu · Thokottu · Surathkal', '10 km and beyond', 'Not in the free zone — call and we will confirm before the order is fired']
];

const priceRows = [
  ['Classic Chicken Mandi', '₹250', '₹520', '₹740', '₹980'],
  ['Alfaham Chicken Mandi (charcoal)', '₹250', '₹520', '₹740', '₹980'],
  ['Masala Grill / Peri Peri Alfaham Mandi', '₹260', '₹540', '₹780', '₹1,040'],
  ['Grill Mutton Mandi', '₹420', '₹860', '₹1,300', '₹1,800'],
  ['Peri Peri Mutton Mandi', '₹460', '₹920', '₹1,450', '₹1,850'],
  ['Prawns Mandi', '—', '₹750', '—', '₹1,490'],
  ['Fish Mandi', '—', '—', '—', '₹1,500']
];

const faqsB = [
  {
    q: 'Does Zeva Mandi & Grills deliver in Mangalore?',
    a: 'Yes. Our own delivery runs from Bolar across central Mangaluru, free inside 3.5 km of the restaurant (6 km for Zeva Gold members), with a minimum order of ₹480, every day from 12 PM to 11 PM. There is no delivery app in between: the order goes to the counter and the counter sends it.'
  },
  {
    q: 'How do I order mandi delivery from Zeva?',
    a: 'Three ways. Build the order on the menu page and send it to the counter on WhatsApp; order in the Zeva app for Android, where you pay by UPI in the app; or call 070227 71888 and tell the counter what you want. The bill is printed at the counter when the order is accepted.'
  },
  {
    q: 'What is the minimum order for mandi delivery?',
    a: '₹480. A HALF chicken mandi (₹520) clears it on its own; two QTR trays (₹250 each) do too.'
  },
  {
    q: 'Is mandi rice unlimited when I order delivery?',
    a: 'No. Unlimited rice is a dine-in offer — the tray is refilled at your table. Takeaway and delivery trays are packed once, and extra rice portions are listed on the menu if you want more.'
  },
  {
    q: 'How long does mandi delivery take?',
    a: 'Inside the free zone most orders reach within 30 to 45 minutes of the counter accepting them. Mandi is cooked to order, so a full mutton tray takes longer than a quarter chicken. The counter confirms the time on WhatsApp when the order is accepted.'
  },
  {
    q: 'Can I get mandi delivered to Deralakatte, Surathkal or Thokottu?',
    a: 'Those are 10 km or more from Bolar, outside our free zone. Call 070227 71888 before ordering and the counter will tell you whether a delivery can be arranged and what it costs — it is better to ask than to assume.'
  },
  {
    q: 'How do I pay for a delivered order?',
    a: 'Cash on delivery, or UPI to the restaurant\'s own VPA (Vyapar.175694251103@hdfcbank) — the app shows the exact amount as a UPI request and the counter confirms the money on the dashboard. Zeva Money in your wallet can be spent on the order at checkout.'
  }
];

const bodyB = `<section class="page-hero">
  <div class="wrap">
    <span class="kicker">Delivery · central Mangaluru</span>
    <h1>Mandi delivery in <span class="accent">Mangalore</span></h1>
    <p>Charcoal-grilled chicken, mutton, prawn and fish mandi sent from Bolar to your door — free inside 3.5 km, minimum order ₹480, every day 12 PM to 11 PM.</p>
    <div class="hero-cta">
      <a class="btn btn-gold" href="menu.html">Order from the menu</a>
      <a class="btn btn-outline" href="tel:+917022771888">Call 070227 71888</a>
    </div>
  </div>
</section>

<div class="wrap faq-wrap bm-body">
  <div class="bm-answer reveal">
    <p><strong>Short answer:</strong> Zeva Mandi &amp; Grills delivers mandi across central Mangaluru from its kitchen on Morgans Gate Road, Bolar. Delivery is free inside 3.5 km (6 km for Zeva Gold members), the minimum order is ₹480, and the kitchen runs daily from 12 PM to 11 PM. Order on the <a href="menu.html">menu page</a>, in the <a href="app.html">Zeva app</a>, or by calling <a href="tel:+917022771888">070227 71888</a>.</p>
    <p>There is no aggregator in between. The order lands on the counter's own screen, the kitchen fires it, and the counter's printer produces the bill — which is why a Zeva delivery can be told what is happening with it by the person cooking it.</p>
  </div>

  <h2 class="reveal">How to order mandi <span class="accent">for delivery</span></h2>
  <ul class="bm-grid reveal">
    <li><b>On the website</b><span>Open the <a href="menu.html">menu</a>, add trays to the cart, and send the order to the counter on WhatsApp. Delivery fee, Zeva Money and UPI are shown before you send.</span></li>
    <li><b>In the app</b><span>The <a href="app.html">Zeva Android app</a> places the order directly — no WhatsApp step — and takes UPI payment inside the app. Track the status on the order screen.</span></li>
    <li><b>On the phone</b><span>Call or WhatsApp <a href="tel:+917022771888">070227 71888</a>, daily 12 PM to 11 PM. Groups of six or more should call ahead so the kitchen has the trays ready.</span></li>
  </ul>

  <h2 class="reveal">Where we deliver — and what it <span class="accent">costs</span></h2>
  ${table('Delivery from Zeva Mandi &amp; Grills, Bolar. Distances are by road from Morgans Gate Road.', ['Area', 'Distance', 'Delivery'], deliveryRows)}
  <p class="reveal">Our own riders cover the free zone; nothing is handed to a third party. If you are outside it, call before ordering — a mandi tray is a large meal and we would rather quote the charge than surprise you with it.</p>

  <h2 class="reveal">Mandi delivery <span class="accent">prices</span></h2>
  ${table('Mandi trays for delivery, in rupees, exclusive of GST. QTR feeds 1, HALF 2, 3/4 3, FULL 4.', ['Mandi', 'QTR', 'HALF', '3/4', 'FULL'], priceRows)}
  <p class="reveal">Minimum order ₹480. Extra mandi rice is listed on the <a href="menu.html">menu</a> for takeaway — the free refills are dine-in only. Soups, charcoal starters, breads, mojitos and desserts travel too: rotti from ₹30, fresh juices from ₹50, mojitos from ₹100.</p>

  <h2 class="reveal">What arrives, and how it <span class="accent">travels</span></h2>
  <ul class="bm-list reveal">
    <li><b>The mandi is packed in the tray.</b> Meat and rice together, sealed, so the smoke stays in the rice on the way.</li>
    <li><b>Rice is packed once.</b> Unlimited refills are a dine-in offer; delivery gets the portion in the tray plus any extra rice you ordered.</li>
    <li><b>Grills travel separately.</b> Alfaham, tikka and ribs are boxed apart from the rice so nothing steams soft.</li>
    <li><b>The bill comes with it.</b> Printed at the counter when the order is accepted, showing UPI paid or cash and any Zeva Money spent.</li>
    <li><b>Zeva Gold is checked server-side.</b> Free delivery inside 6 km and ₹10 cashback into Zeva Money when the order is delivered, added automatically once the counter marks it done.</li>
  </ul>

  <h2 class="reveal">Mandi delivery questions</h2>
  ${faqHtml(faqsB)}

  <div class="note reveal">
    <div class="ico" aria-hidden="true">🛵</div>
    <ul>
      <li>Free delivery inside 3.5 km · 6 km for <a href="member.html">Zeva Gold</a> members · minimum ₹480.</li>
      <li>Daily 12 PM – 11 PM · <a href="tel:+917022771888">070227 71888</a></li>
      <li>Dining in instead? <a href="unlimited-mandi-mangalore.html">Rice is unlimited at the table</a>.</li>
      <li>Booking a table for a group? <a href="reserve.html">Reserve it online</a>.</li>
    </ul>
  </div>
</div>`;

const schemasB = [
  {
    '@context': 'https://schema.org',
    '@type': 'Restaurant',
    '@id': RESTAURANT_ID,
    name: 'Zeva Mandi & Grills',
    url: ORIGIN + '/',
    telephone: '+91 70227 71888',
    priceRange: '₹30–1850',
    servesCuisine: ['Mandi', 'Arabic', 'Turkish', 'Grills'],
    hasMenu: ORIGIN + '/menu',
    acceptsReservations: true,
    address: {
      '@type': 'PostalAddress',
      streetAddress: 'Shop no G03 Jeppu, Arfa Mirage tower, Morgans Gate Rd, Bolar',
      addressLocality: 'Mangaluru',
      addressRegion: 'Karnataka',
      postalCode: '575001',
      addressCountry: 'IN'
    },
    hasDeliveryMethod: 'http://purl.org/goodrelations/v1#DeliveryModeOwnFleet',
    areaServed: [
      'Bolar', 'Jeppu', 'Balmatta', 'Hampankatta', 'Bendoor', 'Attavar',
      'Kudroli', 'Kankanady', 'Falnir', 'Pandeshwar', 'Maroli', 'Kadri',
      'Jeppinamogaru', 'Mangaluru'
    ].map((n) => ({ '@type': 'Place', name: n })),
    makesOffer: {
      '@type': 'Offer',
      name: 'Mandi delivery in Mangalore',
      description:
        'Charcoal-grilled chicken, mutton, prawn and fish mandi delivered from Bolar across central Mangaluru. Free inside 3.5 km (6 km for Zeva Gold members), minimum order ₹480, daily 12 PM to 11 PM.',
      priceCurrency: 'INR',
      price: '480',
      availability: 'https://schema.org/InStock',
      url: ORIGIN + '/mandi-delivery-mangalore'
    }
  },
  faqSchema(faqsB),
  breadcrumb('mandi-delivery-mangalore', 'Mandi delivery in Mangalore')
];

/* ------------------------------------------------------------------ *
 * head blocks
 * ------------------------------------------------------------------ */

function headBlock({ slug, title, description, keywords, ogDescription, twitterDescription }) {
  const url = `${ORIGIN}/${slug}`;
  return `<meta name="robots" content="index, follow, max-image-preview:large">
<meta name="googlebot" content="index, follow, max-image-preview:large">
<title>${title}</title>
<meta name="description" content="${description}">
<meta name="keywords" content="${keywords}">
<link rel="canonical" href="${url}">
<meta name="theme-color" content="#813d20">
<meta property="og:type" content="article">
<meta property="og:title" content="${title}">
<meta property="og:description" content="${ogDescription}">
<meta property="og:url" content="${url}">
<meta property="og:locale" content="en_IN">
<meta property="og:image" content="${ORIGIN}/assets/img/og-cover.jpg">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:type" content="image/jpeg">
<meta property="og:image:alt" content="Zeva Mandi &amp; Grills — mandi, charcoal grills and Arabic dishes in Bolar, Mangaluru">
<meta property="og:site_name" content="Zeva Mandi &amp; Grills">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${title}">
<meta name="twitter:description" content="${twitterDescription}">
`;
}

const written = [];

written.push(
  build({
    slug: 'mandi-restaurants-mangalore',
    head: headBlock({
      slug: 'mandi-restaurants-mangalore',
      title: 'Mandi Restaurants in Mangalore — All 26, Area by Area (2026)',
      description:
        'Every mandi restaurant in Mangalore, grouped by area: Manha\u2019s Mandi, Ridan, Maraheb, Kuzhi Mandi, Mandi Stories, Rimaal, Afghani Mandi, Bait Al Mandi and Zeva in Bolar.',
      keywords:
        'mandi restaurants in Mangalore, mandi restaurants Mangalore list, best mandi restaurants Mangalore, mandi places Mangalore, mandi restaurant near me Mangalore, Manha\u2019s Mandi, Ridan Mandi, Maraheb Restaurant, Kuzhi Mandi Restaurant, Mandi Stories, Rimaal Mandi and Grills, Afghani Mandi Kadri, Bait Al Mandi Surathkal, Royal Mandi House Hampankatta, Danish Daawat Mandi, Gulf Mandi and Grills Deralakatte, Rahmath\u2019s Mandi Family Restaurant, Bamboo Restaurant Kankanady, Danish Bamboo House Falnir, Royal Gazebo Restaurant, Taj Rasoi Bendoor, Malabar Bites Attavar, Knight Out Cafe Pandeshwar, Savoury Restaurant City Centre Mall, Samak Dine Balmatta, Hub Afghani Majlis, Chef\u2019s Food Maroli, Baraka Restaurant, mandi in Deralakatte, mandi in Surathkal, mandi in Hampankatta, mandi in Kankanady, mandi in Kadri, mandi in Attavar, mandi in Balmatta, mandi in Jeppinamogaru, mandi in Bantwal, mandi in Thokottu, mandi in Kallapu, Zeva Mandi and Grills Bolar',
      ogDescription:
        'Twenty-six mandi restaurants in and around Mangalore, area by area — from Manha\u2019s Mandi in Thokottu to Zeva Mandi & Grills in Bolar.',
      twitterDescription:
        'All 26 mandi restaurants in Mangalore, grouped by area, with how far each one is from Bolar.'
    }),
    schemas: schemasA,
    body: bodyA
  })
);

written.push(
  build({
    slug: 'mandi-delivery-mangalore',
    head: headBlock({
      slug: 'mandi-delivery-mangalore',
      title: 'Mandi Delivery in Mangalore — Free Inside 3.5 km | Zeva',
      description:
        'Mandi home delivery in Mangalore from Zeva Mandi & Grills, Bolar. Free inside 3.5 km, 6 km for Zeva Gold, minimum \u20b9480, daily 12\u201311 PM. Order on the menu, the app or 070227 71888.',
      keywords:
        'mandi delivery Mangalore, mandi home delivery Mangalore, mandi delivery near me, order mandi online Mangalore, mandi delivery Bolar, mandi delivery Hampankatta, mandi delivery Attavar, mandi delivery Balmatta, mandi delivery Kankanady, mandi delivery Kadri, mandi delivery Deralakatte, mandi delivered to your door Mangalore, mutton mandi delivery, chicken mandi delivery, mandi takeaway Mangalore, Zeva Mandi and Grills delivery',
      ogDescription:
        'Charcoal-grilled mandi delivered from Bolar: free inside 3.5 km, minimum \u20b9480, every day 12 PM to 11 PM.',
      twitterDescription:
        'Mandi delivery in Mangalore — free inside 3.5 km, minimum \u20b9480, daily 12\u201311 PM.'
    }),
    schemas: schemasB,
    body: bodyB
  })
);

// Every page in the site renders the same footer; keep the new pages in it.
const footers = fs.readdirSync(DIST).filter((f) => f.endsWith('.html'));
const anchor = '<li><a href="best-mandi-mangalore.html">Best mandi in Mangalore</a></li>';
const extra =
  '\n        <li><a href="mandi-restaurants-mangalore.html">Mandi restaurants in Mangalore</a></li>' +
  '\n        <li><a href="mandi-delivery-mangalore.html">Mandi delivery in Mangalore</a></li>';
let footerHits = 0;
for (const file of footers) {
  const p = path.join(DIST, file);
  const html = fs.readFileSync(p, 'utf8');
  if (!html.includes(anchor) || html.includes('mandi-restaurants-mangalore.html">Mandi restaurants in Mangalore')) continue;
  fs.writeFileSync(p, html.replace(anchor, anchor + extra));
  footerHits++;
}

console.log(written.join('\n'));
console.log(`footer links added on ${footerHits} pages`);
