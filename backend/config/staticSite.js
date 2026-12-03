// Phuc vu file tinh khi chay tren web that (Render): anh tai len va dashboard quan tri.
//
// UPLOAD_DIR: noi luu anh tai len. Tren Render tro toi o dia ben vung (vd /var/data/uploads)
//   de anh khong mat khi deploy lai; mac dinh van la backend/uploads nhu khi chay local.
//   Anh co san trong repo (backend/uploads) van duoc phuc vu song song.
// DASHBOARD_DIST: ban build cua dashboard (mac dinh travelie_dashboard/dist), phuc vu o /admin
//   cung origin voi API nen dashboard goi /api/... khong can proxy.
const fs = require('fs');
const path = require('path');
const express = require('express');

const SHIPPED_UPLOADS = path.join(__dirname, '../uploads');
const UPLOAD_DIR = process.env.UPLOAD_DIR ? path.resolve(process.env.UPLOAD_DIR) : SHIPPED_UPLOADS;
fs.mkdirSync(UPLOAD_DIR, { recursive: true });

function mountStatic(app) {
  app.use('/uploads', express.static(UPLOAD_DIR));
  if (UPLOAD_DIR !== SHIPPED_UPLOADS) app.use('/uploads', express.static(SHIPPED_UPLOADS));

  const dist = process.env.DASHBOARD_DIST || path.join(__dirname, '../../travelie_dashboard/dist');
  const index = path.join(dist, 'index.html');
  if (!fs.existsSync(index)) return false;
  app.use((req, res, next) => (req.path === '/admin' ? res.redirect(301, '/admin/') : next()));
  app.use('/admin', express.static(dist));
  // Asset thieu phai la 404 (khong tra index.html kem status 200)
  app.use('/admin/assets', (req, res) => res.status(404).end());
  app.use('/admin', (req, res, next) => (req.method === 'GET' ? res.sendFile(index) : next()));
  return true;
}

module.exports = { UPLOAD_DIR, mountStatic };
