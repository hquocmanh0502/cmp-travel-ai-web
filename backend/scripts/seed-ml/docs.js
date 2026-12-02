// Dung document booking mo phong giong luong that (routes/bookings.js tra bang vi,
// services/refundService.js huy + hoan). Nhan seed nam o truong noi bo `seedMl`
// (ghi tho, ngoai schema) - KHONG dung ghi chu cua khach (customerInfo.specialRequests).
const DAY = 86400000;
const SEED_TAG = 'SEED-ML';

function bookingDoc(p, customer, tour) {
  const days = tour.durationDays || 5;
  const paid = p.paymentStatus === 'paid' || p.paymentStatus === 'refunded';
  const doc = {
    userId: customer.userId,
    tourId: tour._id,
    tourName: tour.name,
    departureId: p.departureId || null,
    checkinDate: p.departureDate,
    checkoutDate: new Date(p.departureDate.getTime() + (days - 1) * DAY),
    departureDate: p.departureDate,
    bookingDate: p.bookingDate,
    adults: p.adults,
    children: p.children,
    rooms: p.rooms,
    customerInfo: { fullName: customer.name, email: customer.email, phone: '0900000000' },
    tourBaseCost: p.tourBaseCost,
    vipDiscount: { membershipLevel: p.vipLevelAtBooking, discountPercentage: p.vipDiscount, discountAmount: p.subtotal - p.totalAmount },
    totalAmount: p.totalAmount,
    status: p.status,
    paymentStatus: p.paymentStatus,
    paymentMethod: 'cmp_wallet',
    paymentDetails: { paidAmount: paid ? p.totalAmount : 0, ...(paid ? { paidAt: p.bookingDate } : {}) },
    createdAt: p.bookingDate,
    updatedAt: p.cancelledAt || p.bookingDate,
    _raw: { seedMl: { tag: SEED_TAG, seats: 0 } } // seats: takeSlots ghi sau khi tru ghe thanh cong
  };
  if (paid) {
    doc.cmpWalletPayment = { transactionDate: p.bookingDate, amountDeducted: p.totalAmount, paymentConfirmed: true };
  }
  if (p.status === 'cancelled') {
    // walletFor hoan 100% -> ghi nhan nhu admin huy (refundService: admin huy = hoan 100%)
    doc.cancellationDate = p.cancelledAt;
    doc.cancellationReason = 'Cancelled by admin';
    if (paid) doc.paymentDetails.paymentNote = `Refunded $${p.totalAmount} (100%)`;
  }
  return doc;
}

module.exports = { bookingDoc, SEED_TAG };
