// Ngu canh trang khach dang xem (khung chat gui kem moi tin nhan).
// Du lieu tu TRINH DUYET -> chi giu dung dinh dang, bo moi thu khac.

const PAGE_RX = /^[a-z0-9-]{1,40}\.html$/;
const DAY_RX = /^\d{4}-\d{2}-\d{2}$/;
const ID_RX = /^[0-9a-f]{24}$/i;
const int = (v, min, max) => {
  const n = parseInt(v, 10);
  return Number.isInteger(n) && n >= min && n <= max ? n : undefined;
};

/** @returns {{page, tourId?, departure?, adults?, children?} | null} */
function sanitizePage(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const page = String(raw.page || '').toLowerCase();
  if (!PAGE_RX.test(page)) return null;
  const out = { page };
  if (ID_RX.test(String(raw.tourId || ''))) out.tourId = String(raw.tourId);
  if (DAY_RX.test(String(raw.departure || ''))) out.departure = String(raw.departure);
  const adults = int(raw.adults, 1, 20);
  const children = int(raw.children, 0, 20);
  if (adults !== undefined) out.adults = adults;
  if (children !== undefined) out.children = children;
  return out;
}

module.exports = { sanitizePage };
