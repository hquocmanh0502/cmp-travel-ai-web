/**
 * Mot dinh nghia "tien thuc thu" cho dashboard, bao cao va ho so khach.
 *
 * - paid      -> totalAmount
 * - refunded  -> totalAmount - refundAmount (phan cong ty giu lai khi hoan mot phan)
 *                Booking cu khong luu refundAmount = coi nhu hoan het (0), nhu truoc.
 * - con lai   -> 0
 *
 * Truoc day moi noi chi cong booking "paid", nen hoan 50% lam mat ca booking khoi
 * doanh thu trong khi diem VIP van tinh phan khong hoan.
 */

/** Dieu kien $match: booking co tien thuc thu > 0. */
const REVENUE_MATCH = {
  $or: [
    { paymentStatus: 'paid' },
    { paymentStatus: 'refunded', refundAmount: { $ne: null }, $expr: { $lt: ['$refundAmount', '$totalAmount'] } }
  ]
};

/** Bieu thuc aggregation: tien thuc thu cua mot booking. */
const NET_REVENUE = {
  $cond: [
    { $eq: ['$paymentStatus', 'refunded'] },
    { $max: [0, { $subtract: [{ $ifNull: ['$totalAmount', 0] }, { $ifNull: ['$refundAmount', { $ifNull: ['$totalAmount', 0] }] }] }] },
    { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, { $ifNull: ['$totalAmount', 0] }, 0] }
  ]
};

/** Ban JS cua NET_REVENUE. */
function netRevenue(b) {
  const total = Number(b?.totalAmount) || 0;
  if (b?.paymentStatus === 'paid') return total;
  if (b?.paymentStatus === 'refunded') return Math.max(0, total - (b.refundAmount == null ? total : Number(b.refundAmount) || 0));
  return 0;
}

module.exports = { REVENUE_MATCH, NET_REVENUE, netRevenue };
