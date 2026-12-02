// backend/routes/catalog.js
//
// Cac API phu cho trang danh sach / chi tiet tour (truoc day viet thang trong
// server.js): gallery, travel types, tim kiem, goi y o tim kiem, bo loc, dem luot xem.
// Mount tai /api.

const express = require('express');
const Tour = require('../models/Tour');
const User = require('../models/User');
const recommendationService = require('../services/recommendationService');

const router = express.Router();

/** Tim tour theo id chuoi, id so hoac ObjectId. */
async function findTour(id, extra = {}) {
  let tour = await Tour.findOne({ id, ...extra });
  if (!tour && !isNaN(id)) tour = await Tour.findOne({ id: parseInt(id, 10), ...extra });
  if (!tour && /^[0-9a-fA-F]{24}$/.test(id)) tour = await Tour.findOne({ _id: id, ...extra });
  return tour;
}

// Anh gallery cua mot tour
router.get('/tours/:id/gallery', async (req, res) => {
  try {
    const tour = await findTour(req.params.id, { status: 'active' });
    if (!tour) return res.status(404).json({ error: 'Tour not found' });

    let gallery = [];
    if (Array.isArray(tour.gallery) && tour.gallery.length > 0) {
      gallery = tour.gallery;
    } else if (tour.img) {
      gallery = [{ url: tour.img, category: 'all', caption: tour.name }];
    }
    res.json({ success: true, gallery });
  } catch (err) {
    console.error('Error fetching tour gallery:', err);
    res.status(500).json({ error: 'Error fetching tour gallery' });
  }
});

router.get('/tours/:id/travel-types', async (req, res) => {
  try {
    const tour = await findTour(req.params.id);
    if (!tour) return res.status(404).json({ error: 'Tour not found' });
    res.json({ travelTypes: tour.activity || ['standard'] });
  } catch (err) {
    res.status(500).json({ error: 'Error fetching travel types' });
  }
});

// Dem luot xem tour (va luu lich su xem neu co userId)
router.post('/track/view', async (req, res) => {
  try {
    const { userId, tourId, duration } = req.body;
    if (!tourId) return res.status(400).json({ error: 'tourId is required' });

    if (userId) {
      try {
        await User.findByIdAndUpdate(userId, {
          $push: { viewHistory: { tour: tourId, viewedAt: new Date(), duration: duration || 0 } }
        });
      } catch (_) { /* bo qua loi tracking */ }
    }

    try {
      await Tour.findOneAndUpdate(
        { $or: [{ id: tourId }, { _id: tourId }] },
        { $inc: { viewCount: 1 } }
      );
    } catch (_) { /* bo qua loi tracking */ }

    res.json({ message: 'View tracked successfully' });
  } catch (err) {
    res.status(500).json({ error: 'Error tracking view' });
  }
});

router.get('/search/smart', async (req, res) => {
  try {
    const { q, userId } = req.query;
    if (!q || q.trim().length === 0) {
      return res.json({ tours: [], searchIntent: {}, totalResults: 0 });
    }

    let searchIntent;
    try {
      searchIntent = await recommendationService.analyzeSearchIntent(q);
    } catch (_) {
      searchIntent = { suggestedStyles: [], suggestedActivities: [], budgetHint: null };
    }

    // Escape ky tu dac biet truoc khi dua vao regex
    const safe = new RegExp(q.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    const tours = await Tour.find({
      status: 'active',
      $or: [{ name: safe }, { country: safe }, { description: safe }, { activity: { $in: [safe] } }]
    });

    if (userId) {
      try {
        await User.findByIdAndUpdate(userId, {
          $push: { searchHistory: { query: q, searchedAt: new Date() } }
        });
      } catch (_) { /* bo qua loi tracking */ }
    }

    res.json({ tours, searchIntent, totalResults: tours.length });
  } catch (err) {
    res.status(500).json({ error: 'Error in smart search' });
  }
});

const TRAVEL_TYPES = ['Adventure', 'Cultural', 'Relaxation', 'Luxury', 'Budget'];
router.get('/filters/travel-types', (req, res) => res.json(TRAVEL_TYPES));

const DURATIONS = ['3-5', '6-10', '11-15', '15+'];
router.get('/filters/durations', (req, res) => res.json(DURATIONS));

// Goi y cho o tim kiem, xep theo do lien quan roi moi toi A-Z:
//   1. Ten tour bat dau bang tu khoa             "par" -> Paris
//   2. Ten quoc gia bat dau bang tu khoa         "fra" -> France
//   3. Mot tu trong ten tour bat dau bang tu khoa "bay" -> Ha Long Bay
//   4. Ten tour chua tu khoa o giua tu
//   5. Quoc gia chua tu khoa
//   6. Chi khop o phan mo ta
router.get('/search/suggestions', async (req, res) => {
  try {
    const raw = (req.query.q || '').trim();
    if (raw.length < 2) return res.json([]);

    const safe = raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const contains = new RegExp(safe, 'i');
    const startsWith = new RegExp('^' + safe, 'i');
    const wordStart = new RegExp('\\b' + safe, 'i');

    // Lay du roi moi xep hang va cat, de Mongo khong cat mat ket qua tot
    const tours = await Tour.find({
      status: 'active',
      $or: [{ name: contains }, { country: contains }, { description: contains }]
    })
      .limit(50)
      .select('name country id estimatedCost rating _id');

    const rankOf = (tour) => {
      const name = tour.name || '';
      const country = tour.country || '';
      if (startsWith.test(name)) return 1;
      if (startsWith.test(country)) return 2;
      if (wordStart.test(name)) return 3;
      if (contains.test(name)) return 4;
      if (contains.test(country)) return 5;
      return 6;
    };

    const suggestions = tours
      .map(tour => ({ tour, rank: rankOf(tour) }))
      .sort((a, b) => a.rank - b.rank || a.tour.name.localeCompare(b.tour.name, 'vi'))
      .slice(0, 8)
      .map(({ tour, rank }) => ({
        id: tour.id || tour._id,
        name: tour.name,
        country: tour.country,
        estimatedCost: tour.estimatedCost,
        rating: tour.rating,
        matchIn: rank === 2 || rank === 5 ? 'country' : rank === 6 ? 'description' : 'name'
      }));

    res.json(suggestions);
  } catch (err) {
    console.error('Error fetching suggestions:', err);
    res.status(500).json({ error: 'Error fetching suggestions' });
  }
});

module.exports = router;
