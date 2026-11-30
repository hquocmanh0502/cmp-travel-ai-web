/**
 * Cong cu chatbot khop voi trang web (doc DB that, khong goi OpenAI).
 *   node tests/chat/tools.test.js      (hoac: npm run test:chat)
 */
require('dotenv').config({ quiet: true });
require('../../config/db');
const mongoose = require('mongoose');
const assert = require('assert');
const Tour = require('../../models/Tour');
const { calculateBookingPrice } = require('../../services/pricingService');
const { TOOLS } = require('../../chat/shared/tools');

const T = Object.fromEntries(TOOLS.map(t => [t.name, t]));

const cases = [
  ['get_guide_options suggests only guides assigned to the tour (what the tour page lets you pick), all 36 tours', async () => {
    const tours = await Tour.find({ status: { $ne: 'inactive' } }, { name: 1, assignedGuide: 1 }).lean();
    for (const t of tours) {
      const r = await T.get_guide_options.run({ tour: String(t._id) });
      const assigned = new Set((t.assignedGuide || []).map(String));
      const suggested = (r.cards || []).length;
      assert(suggested <= assigned.size, `${t.name}: ${suggested} suggestions > ${assigned.size} assigned`);
      const { items } = await require('../../services/matchingService')
        .getSuggestedGuides(t._id, { limit: 10, onlyAssigned: true });
      assert(items.every(g => assigned.has(String(g._id))), `${t.name}: suggested a guide not assigned to the tour`);
    }
  }],

  ['with a departure date, the assigned guide LEADING that departure is always suggested and flagged (was filtered out as "busy")', async () => {
    const tours = await Tour.find({ status: { $ne: 'inactive' } }, { name: 1, availability: 1, assignedGuide: 1 }).lean();
    let checked = 0;
    for (const t of tours) {
      // Chuyen do nguoi thay the dan (scheduler mo rong khi ca 3 HDV cua tour ban) thi
      // khong co trong danh sach trang tour cho chon -> chatbot cung khong goi y.
      const assigned = new Set((t.assignedGuide || []).map(String));
      const dep = (t.availability || []).find(a => a.guideId && assigned.has(String(a.guideId)) && new Date(a.startDate) > new Date());
      if (!dep) continue;
      const day = new Date(dep.startDate).toISOString().slice(0, 10);
      const { items } = await require('../../services/matchingService')
        .getSuggestedGuides(t._id, { limit: 10, departureDate: day, onlyAssigned: true });
      const leader = items.find(g => String(g._id) === String(dep.guideId));
      assert(leader && leader.leadsThisDeparture, `${t.name} ${day}: leader missing or not flagged`);
      checked++;
    }
    assert(checked > 0);
  }],

  ['get_hotel_options extra cost = pricingService accommodation cost (what booking charges)', async () => {
    const t = await Tour.findOne({ name: 'Paris' }).lean();
    const r = await T.get_hotel_options.run({ tour: 'Paris', adults: 2, children: 1 });
    const tiers = [...t.hotelTiers].sort((a, b) => (a.surcharge || 0) - (b.surcharge || 0));
    r.options.forEach((o, i) => {
      const q = calculateBookingPrice(t, { adults: 2, children: 1, hotelId: tiers[i].hotelId });
      assert.strictEqual(o.extraForGroup, q.accommodationCost, `${o.name}`);
    });
  }],

  ['quote_price = booking price (age bands: 14y adult, 5y child, 1y infant)', async () => {
    const t = await Tour.findOne({ name: 'Paris' }).lean();
    const dep = t.availability.find(a => new Date(a.startDate) > new Date());
    const day = new Date(dep.startDate).toISOString().slice(0, 10);
    const r = await T.quote_price.run({ tour: 'Paris', departureDate: day, adults: 2, childAges: [14, 5, 1] });
    const web = calculateBookingPrice(t, { adults: 3, children: 1, infants: 1, departureDate: day });
    assert.strictEqual(r.total, web.subtotal);
  }],

  ['search_blog: article link when it exists, found 0 + existing titles when not', async () => {
    const yes = await T.search_blog.run({ query: 'Maldives' });
    assert(yes.found >= 1 && /^blog-detail\.html\?id=[0-9a-f]{24}$/.test(yes.articles[0].link));
    const no = await T.search_blog.run({ query: 'Tokyo' });
    assert.strictEqual(no.found, 0);
    assert(no.existingArticles.length >= 1);
  }],

  ['site_help: real contact details, wallet top-up page', async () => {
    const c = await T.site_help.run({ topic: 'contact phone' });
    assert(c.guides[0].steps.some(s => s.includes('+84 123 456 789')));
    const w = await T.site_help.run({ topic: 'how to add money to my wallet' });
    assert.strictEqual(w.guides[0].link, 'profile.html#wallet');
  }]
];

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  let failed = 0;
  for (const [name, fn] of cases) {
    try { await fn(); console.log(`  ok    ${name}`); } catch (e) { failed++; console.log(`  FAIL  ${name}\n        ${e.message}`); }
  }
  await mongoose.disconnect();
  console.log(failed ? `\n${failed} failed` : '\ntools: all passed');
  process.exit(failed ? 1 : 0);
})();
