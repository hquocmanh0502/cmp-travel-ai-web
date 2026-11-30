/**
 * Ngu canh trang (chat/shared/page.js): chi giu du lieu dung dinh dang tu trinh duyet.
 *   node tests/chat/page.test.js      (hoac: npm run test:chat)
 */
const assert = require('assert');
const { sanitizePage } = require('../../chat/shared/page');

const id = '6a4f6660ced0f74000a34067';
assert.deepStrictEqual(
  sanitizePage({ page: 'detail.html', tourId: id, departure: '2026-12-26', adults: '2', children: 1 }),
  { page: 'detail.html', tourId: id, departure: '2026-12-26', adults: 2, children: 1 });
assert.deepStrictEqual(sanitizePage({ page: 'Gallery.html' }), { page: 'gallery.html' });
// Gia tri xau bi bo tung truong, khong lam hong ca ngu canh
assert.deepStrictEqual(
  sanitizePage({ page: 'detail.html', tourId: '{"$ne":null}', departure: '26/12', adults: 999, children: -1 }),
  { page: 'detail.html' });
for (const bad of [null, 'detail.html', {}, { page: '../../etc/passwd' }, { page: 'x.html<script>' }, { page: 'a'.repeat(50) + '.html' }]) {
  assert.strictEqual(sanitizePage(bad), null, JSON.stringify(bad));
}
console.log('page: all passed');
