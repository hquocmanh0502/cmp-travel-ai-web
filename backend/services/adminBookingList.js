/** Phi HDV khong co cot rieng trong Booking: phan con lai cua gia goc truoc giam VIP. */
function guideCostOf(b) {
  const gross = b.vipDiscount?.originalAmount || 0;
  return gross ? Math.max(0, gross - (b.tourBaseCost || 0) - (b.accommodationCost || 0) - (b.servicesCost || 0)) : 0;
}

/** Tien tour ca doan. Booking cu (khong co originalAmount) luu tourBaseCost = gia MOT nguoi. */
function tourCostOf(b) {
  return b.vipDiscount?.originalAmount
    ? b.tourBaseCost
    : b.totalAmount - (b.accommodationCost || 0) - (b.servicesCost || 0);
}

/**
 * Gom booking da sap xep thanh nhom (chuyen SmartTour = 1 nhom, theo tripOrder),
 * roi chia trang theo NHOM de mot chuyen khong bi tach sang hai trang.
 */
function pageByTrip(sorted, page, limit) {
  const groups = new Map();
  for (const b of sorted) {
    const key = b.tripId || String(b._id);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(b);
  }
  const list = [...groups.values()].map(g => g.sort((a, b) => (a.tripOrder || 0) - (b.tripOrder || 0)));
  return { totalPages: Math.ceil(list.length / limit), rows: list.slice((page - 1) * limit, page * limit).flat() };
}

/** Tom tat ca chuyen (gom ca tour bi bo loc an di). */
function tripSummary(bookings) {
  const all = [...bookings].sort((a, b) => a.tripOrder - b.tripOrder);
  const live = all.filter(b => b.status !== 'cancelled');
  return {
    route: all.map(b => b.tourName).join(' → '),
    total: live.reduce((s, b) => s + b.totalAmount, 0),
    paid: live.filter(b => b.paymentStatus === 'paid').length,
    active: live.length,
    stops: all.map(b => ({
      _id: b._id, order: b.tripOrder, tourName: b.tourName, departureDate: b.departureDate,
      totalAmount: b.totalAmount, status: b.status, paymentStatus: b.paymentStatus
    }))
  };
}

module.exports = { guideCostOf, tourCostOf, pageByTrip, tripSummary };
