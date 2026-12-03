const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const router = express.Router();
const { requireAdmin } = require('../middleware/auth');

// Duoi file lay tu LOAI anh da kiem tra, khong lay tu ten file client gui:
// truoc day "evil.html" khai la image/png van duoc luu thanh .html va phuc vu
// cung origin voi web -> XSS.
const EXT_BY_TYPE = { 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/png': '.png', 'image/gif': '.gif', 'image/webp': '.webp' };

// Thu muc luu anh: UPLOAD_DIR (o dia ben vung tren Render) hoac backend/uploads (config/staticSite.js)
const { UPLOAD_DIR: uploadsDir } = require('../config/staticSite');

// Configure multer for file upload
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadsDir);
  },
  filename: function (req, file, cb) {
    // Generate unique filename: timestamp + random + original extension
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    const extension = EXT_BY_TYPE[file.mimetype];
    cb(null, 'tour-' + uniqueSuffix + extension);
  }
});

// File filter for images only
const fileFilter = (req, file, cb) => {
  const allowedTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'];
  if (allowedTypes.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only image files are allowed (JPEG, PNG, GIF, WebP)'), false);
  }
};

const upload = multer({
  storage: storage,
  limits: {
    fileSize: 5 * 1024 * 1024, // 5MB limit
  },
  fileFilter: fileFilter
});

// Single image upload
router.post('/upload-single', upload.single('image'), (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const fileUrl = `/uploads/${req.file.filename}`;
    
    res.json({
      success: true,
      url: fileUrl, // duong dan tuong doi: dung duoc ca local lan tren web that
      originalName: req.file.originalname,
      size: req.file.size,
      filename: req.file.filename
    });
  } catch (error) {
    console.error('Upload error:', error);
    res.status(500).json({ error: 'Upload failed' });
  }
});

// Test endpoint to check if route is working
router.get('/test', (req, res) => {
  res.json({ message: 'Upload route is working', timestamp: new Date() });
});

// Multiple images upload
router.post('/upload-multiple', upload.array('images', 12), (req, res) => {
  try {
    if (!req.files || req.files.length === 0) {
      return res.status(400).json({ error: 'No files uploaded' });
    }

    const uploadedFiles = req.files.map(file => ({
      url: `/uploads/${file.filename}`,
      originalName: file.originalname,
      size: file.size,
      filename: file.filename
    }));

    res.json({
      success: true,
      files: uploadedFiles
    });
  } catch (error) {
    console.error('Upload error:', error);
    res.status(500).json({ error: 'Upload failed', details: error.message });
  }
});

// Delete uploaded file
// Chi admin (anh tour/blog dung chung). Ten file chi duoc la ten tran trong
// uploads/: truoc day "..%2Fserver.js" xoa duoc file bat ky tren may chu.
router.delete('/upload/:filename', requireAdmin, (req, res) => {
  try {
    const filename = req.params.filename;
    if (filename !== path.basename(filename) || filename.startsWith('.')) {
      return res.status(400).json({ error: 'Invalid file name' });
    }
    const filepath = path.join(uploadsDir, filename);
    
    if (fs.existsSync(filepath)) {
      fs.unlinkSync(filepath);
      res.json({ success: true, message: 'File deleted successfully' });
    } else {
      res.status(404).json({ error: 'File not found' });
    }
  } catch (error) {
    console.error('Delete error:', error);
    res.status(500).json({ error: 'Delete failed' });
  }
});

module.exports = router;