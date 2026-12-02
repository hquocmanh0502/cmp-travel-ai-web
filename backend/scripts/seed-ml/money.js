// Gia, vi va hang VIP cho du lieu mo phong (ham thuan).
// Gia tinh bang pricingService that (gia theo ngay khoi hanh, giam nhom) roi
// tru giam gia VIP theo hang cua khach TAI THOI DIEM DAT - giong luong dat tour that.

const { calculateBookingPrice } = require('../../services/pricingService');
const { calculateVIPLevel, applyVIPDiscount } = require('../../services/vipService');

/** Phong du suc chua: deluxe 3 nguoi, family 4 nguoi (Booking.validateRoomCapacity). */
function roomsFor(guests) {
  if (guests <= 3) return { deluxe: 1 };
  if (guests <= 4) return { family: 1 };
  return { family: 1, deluxe: Math.ceil((guests - 4) / 3) };
}

/**
 * @param plan      ket qua planBookings (da sap theo bookingDate)
 * @param toursById Map(String(tourId) -> tour)
 * @returns plan[] + { rooms, tourBaseCost, subtotal, totalAmount, vipLevelAtBooking, vipDiscount, season }
 */
function priceBookings(plan, toursById) {
  const spent = new Map(); // customerIdx -> tong da tra truoc booking hien tai
  return plan.slice().sort((a, b) => a.bookingDate - b.bookingDate).map(b => {
    const tour = toursById.get(String(b.tourId));
    const price = calculateBookingPrice(tour, { adults: b.adults, children: b.children, departureDate: b.departureDate });
    const before = spent.get(b.customerIdx) || 0;
    const level = calculateVIPLevel(before);
    const vip = applyVIPDiscount(price.subtotal, level);
    const totalAmount = Math.round(vip.finalPrice);
    if (b.paymentStatus === 'paid') spent.set(b.customerIdx, before + totalAmount);
    return {
      ...b,
      rooms: roomsFor(b.adults + b.children),
      tourBaseCost: price.tourBaseCost,
      subtotal: price.subtotal,
      totalAmount,
      vipLevelAtBooking: level,
      vipDiscount: vip.discount,
      season: price.season
    };
  });
}

const HOUR = 3600000;
const roundUp500 = n => Math.ceil(n / 500) * 500;

/**
 * Giao dich vi cua mot khach: nap (topup) truoc moi lan tra, tra (payment),
 * hoan (refund) khi huy. Booking pending chua tra nen khong co giao dich.
 * @returns { transactions, balance, totalSpent, membershipLevel, vipSince }
 */
function walletFor(customerBookings) {
  const sorted = customerBookings.slice().sort((a, b) => a.bookingDate - b.bookingDate);
  const tx = [];
  let balance = 0;
  for (const b of sorted) {
    if (b.paymentStatus === 'unpaid') continue;
    const need = b.totalAmount - balance;
    if (need > 0) {
      const amount = roundUp500(need);
      tx.push({ type: 'topup', amount, description: 'Top up CMP Wallet', status: 'completed', date: new Date(b.bookingDate.getTime() - HOUR) });
      balance += amount;
    }
    tx.push({ type: 'payment', amount: b.totalAmount, description: `Payment for booking`, status: 'completed', date: b.bookingDate, bookingRef: b });
    balance -= b.totalAmount;
  }
  for (const b of sorted) {
    if (b.status !== 'cancelled') continue;
    tx.push({ type: 'refund', amount: b.totalAmount, description: 'Refund for cancelled booking', status: 'completed', date: b.cancelledAt || b.bookingDate, bookingRef: b });
    balance += b.totalAmount;
  }
  tx.sort((a, b) => a.date - b.date);
  for (const t of tx) { t.timestamp = t.date; t.completedAt = t.date; }

  // Hang VIP chi tinh booking da tra va khong bi hoan
  let total = 0;
  let vipSince = null;
  let level = 'bronze';
  for (const b of sorted) {
    if (b.paymentStatus !== 'paid') continue;
    total += b.totalAmount;
    const next = calculateVIPLevel(total);
    if (next !== level) { level = next; vipSince = b.bookingDate; }
  }
  return { transactions: tx.map(({ bookingRef, ...t }) => t), balance, totalSpent: total, membershipLevel: level, vipSince: level === 'bronze' ? null : vipSince };
}

module.exports = { priceBookings, walletFor, roomsFor };
