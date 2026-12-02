/**
 * Het han giu cho cho booking chua tra tien.
 *
 * Booking tao ra la giu ghe ngay (reserveSeats), nhung truoc day khong co gi tra
 * ghe neu khach bo ngang -> ghe bi treo mai (kiem toan 03/12: 19 booking, 36 ghe).
 * Gio booking "pending + unpaid" qua HOLD_MS ke tu luc dat, hoac da toi ngay
 * khoi hanh, bi huy va tra ghe qua cancelAndRefund (cung duong voi khach tu huy).
 */
const Booking = require('../models/Booking');
const { cancelAndRefund } = require('./refundService');

const HOLD_MS = 72 * 3600 * 1000;
const PAYMENT_LOCK_MS = 2 * 60 * 1000;
const EVERY_MS = 3600 * 1000;

/** Dieu kien "het han, khong ai dang tra" - dung ca khi tim va khi huy (nguyen tu). */
function expiredFilter(now) {
  return {
    status: 'pending',
    paymentStatus: 'unpaid',
    $and: [
      { $or: [{ bookingDate: { $lt: new Date(now - HOLD_MS) } }, { departureDate: { $lte: new Date(now) } }] },
      { $or: [{ paymentLockedAt: null }, { paymentLockedAt: { $lt: new Date(now - PAYMENT_LOCK_MS) } }] }
    ]
  };
}

/** Huy cac booking het han giu cho. Tra ve so booking da huy. */
async function expireUnpaidBookings(now = Date.now()) {
  const filter = expiredFilter(now);
  const ids = await Booking.find(filter).distinct('_id');
  let n = 0;
  for (const id of ids) {
    const r = await cancelAndRefund(id, { reason: 'Payment hold expired', onlyIf: filter });
    if (r) n++;
  }
  return n;
}

/** Chay ngay khi server len, roi moi gio. */
function startBookingExpiry() {
  const run = () => expireUnpaidBookings()
    .then(n => n && console.log(`⏱️  Released ${n} unpaid booking hold(s)`))
    .catch(e => console.error('Booking expiry error:', e.message));
  run();
  setInterval(run, EVERY_MS).unref();
}

module.exports = { HOLD_MS, PAYMENT_LOCK_MS, expireUnpaidBookings, startBookingExpiry };
