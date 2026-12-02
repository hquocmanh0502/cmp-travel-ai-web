/**
 * Mo hinh B: phan nhom khach theo RFM + K-Means (huan luyen: ml/segments/train.py).
 * Dac trung tinh o day (mot noi duy nhat); scripts/export-segment-features.js xuat cho Python.
 */
const fs = require('node:fs');
const path = require('node:path');

const DAY = 86400000;
const FEATURES = ['recencyDays', 'frequency', 'monetary', 'avgSpend', 'cancelRate'];
const NO_BOOKING = { name: 'Chưa đặt tour', action: 'Gửi email chào mừng kèm mã giảm giá cho chuyến đầu tiên.' };
const defaultPath = path.resolve(__dirname, '../ml/segments/model.json');
let model;

/** bookings cua mot khach -> dac trung, null khi khach chua co booking da tra tien. */
function customerFeatures(bookings, now = new Date()) {
  const paid = (bookings || []).filter(b => b.paymentStatus === 'paid');
  if (!paid.length) return null;
  const latest = Math.max(...paid.map(b => new Date(b.bookingDate).getTime()));
  const monetary = paid.reduce((s, b) => s + (Number(b.totalAmount) || 0), 0);
  return {
    recencyDays: Math.max(0, Math.floor((new Date(now).getTime() - latest) / DAY)),
    frequency: paid.length,
    monetary,
    avgSpend: monetary / paid.length,
    cancelRate: bookings.filter(b => b.status === 'cancelled').length / bookings.length,
  };
}

const finite = (v, n) => Array.isArray(v) && v.length === n && v.every(Number.isFinite);

function valid(m) {
  const k = m?.centroids?.length;
  return m?.version === 1 && JSON.stringify(m.features) === JSON.stringify(FEATURES) && m.transform === 'log1p' &&
    Number.isInteger(m.logFeatures) && finite(m.scaler?.mean, FEATURES.length) && finite(m.scaler?.scale, FEATURES.length) &&
    m.scaler.scale.every(s => s > 0) && k >= 1 && m.centroids.every(c => finite(c, FEATURES.length)) &&
    Array.isArray(m.names) && m.names.length === k && Array.isArray(m.actions) && m.actions.length === k;
}

function loadModel(file = defaultPath) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    model = valid(data) ? data : null;
  } catch {
    model = null;
  }
  return Boolean(model);
}

function getModel() {
  if (model === undefined) loadModel();
  return model;
}

/** Vector da bien doi log1p + z-score (dung cho bieu do phan tan). */
function transform(features) {
  const m = getModel();
  if (!m || !features) return null;
  return FEATURES.map((f, i) => {
    const x = Number(features[f]) || 0;
    return ((i < m.logFeatures ? Math.log1p(Math.max(0, x)) : x) - m.scaler.mean[i]) / m.scaler.scale[i];
  });
}

/** Tam cum gan nhat -> { cluster, name, action } | null (khong co mo hinh / khong co dac trung). */
function assign(features) {
  const z = transform(features);
  if (!z) return null;
  let best = 0, bestDist = Infinity;
  model.centroids.forEach((c, k) => {
    const d = c.reduce((s, v, i) => s + (v - z[i]) ** 2, 0);
    if (d < bestDist) { best = k; bestDist = d; }
  });
  return { cluster: best, name: model.names[best], action: model.actions[best] };
}

module.exports = { FEATURES, NO_BOOKING, customerFeatures, loadModel, getModel, transform, assign };
