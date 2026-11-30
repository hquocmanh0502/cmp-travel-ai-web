// Khach san / huong dan vien dang duoc dung thi khong cho tat hoac xoa.
const Tour = require('../models/Tour');
const Booking = require('../models/Booking');

const upcoming = () => ({ status: { $in: ['pending', 'confirmed'] }, checkoutDate: { $gte: new Date() } });

const message = (tours, bookings) => {
  const parts = [];
  if (tours.length) parts.push(`tour(s): ${tours.slice(0, 5).map(t => t.name).join(', ')}${tours.length > 5 ? '...' : ''}`);
  if (bookings) parts.push(`${bookings} upcoming booking(s)`);
  return parts.length ? `Still used by ${parts.join(' and ')}. Replace it there first.` : null;
};

/** @returns {Promise<string|null>} ly do dang duoc dung, null = duoc tat / xoa */
async function hotelInUse(id) {
  const [tours, bookings] = await Promise.all([
    Tour.find({ $or: [{ selectedHotels: id }, { 'hotelTiers.hotelId': id }, { 'itinerary.accommodation': id }] }, { name: 1 }).lean(),
    Booking.countDocuments({ hotelId: id, ...upcoming() })
  ]);
  return message(tours, bookings);
}

async function guideInUse(id) {
  const [tours, bookings] = await Promise.all([
    Tour.find({ $or: [
      { assignedGuide: id },
      { availability: { $elemMatch: { guideId: id, endDate: { $gte: new Date() } } } }
    ] }, { name: 1 }).lean(),
    Booking.countDocuments({ selectedGuide: id, ...upcoming() })
  ]);
  return message(tours, bookings);
}

module.exports = { hotelInUse, guideInUse };
