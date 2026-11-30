// Admin sua trang thai thanh toan. Hoan tien vao vi CHI di qua refundService.
const Booking = require('../models/Booking');
const { recordSpend } = require('./vipService');
const { paidByWallet } = require('./refundService');

/** Ly do khong cho doi, null = duoc. */
function paymentChangeError(booking, next, amount, byWallet) {
  const now = booking.paymentStatus;
  if (next === now && next !== 'partial') return null;
  if (now === 'refunded') return 'This booking has already been refunded';
  if (byWallet) return 'Paid by CMP Wallet. Cancel the booking instead: the money goes back to the customer wallet';
  if (next === 'refunded') {
    return booking.status === 'cancelled' && now === 'paid'
      ? null
      : 'Cancel the booking first, then mark the offline payment as refunded';
  }
  if (booking.status === 'cancelled') return 'A cancelled booking cannot be paid';
  if (next === 'partial' && !(amount > 0 && amount < booking.totalAmount)) {
    return 'Partial payment must be more than 0 and less than the total';
  }
  return null;
}

/** @returns {Promise<Booking|null>} null neu khong co booking; nem loi co .status neu khong hop le */
async function setPaymentStatus(id, { paymentStatus, paidAmount, paymentReference, paymentNote }) {
  const fail = (status, msg) => { throw Object.assign(new Error(msg), { status }); };
  const current = await Booking.findById(id);
  if (!current) return null;

  const amount = Number(paidAmount);
  const error = paymentChangeError(current, paymentStatus, amount, await paidByWallet(current));
  if (error) fail(400, error);

  const was = current.paymentStatus;
  const set = {};
  if (paymentReference) set['paymentDetails.paymentReference'] = paymentReference;
  if (paymentNote) set['paymentDetails.paymentNote'] = paymentNote;
  if (paymentStatus !== was || paymentStatus === 'partial') {
    set.paymentStatus = paymentStatus;
    if (paymentStatus === 'paid') {
      set['paymentDetails.paidAmount'] = current.totalAmount;
      set['paymentDetails.paidAt'] = new Date();
      if (current.status === 'pending') set.status = 'confirmed'; // giong khach tra bang vi
    } else if (paymentStatus === 'partial') {
      set['paymentDetails.paidAmount'] = amount;
      set['paymentDetails.paidAt'] = new Date();
    } else if (paymentStatus === 'unpaid') {
      set['paymentDetails.paidAmount'] = 0;
    }
    if (was === 'paid' && paymentStatus !== 'refunded' && current.status === 'confirmed') set.status = 'pending';
  }

  // Dieu kien trang thai cu: bam 2 lan / khach vua tra vi -> khong cong chi tieu 2 lan.
  // findOneAndUpdate thay save(): hook kiem tra so phong chan booking cu.
  const booking = await Booking.findOneAndUpdate(
    { _id: id, status: current.status, paymentStatus: was }, { $set: set }, { new: true });
  if (!booking) fail(409, 'This booking was just changed. Please reload');

  if (was !== 'paid' && paymentStatus === 'paid') await recordSpend(booking.userId, booking.totalAmount, 1);
  if (was === 'paid' && paymentStatus !== 'paid') await recordSpend(booking.userId, -booking.totalAmount, -1);
  return booking;
}

module.exports = { setPaymentStatus, paymentChangeError };
