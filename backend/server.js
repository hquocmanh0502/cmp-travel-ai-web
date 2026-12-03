require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const connectDB = require('./config/db');

// Import middleware
const replyProcessingMiddleware = require('./middleware/replyProcessingMiddleware');

// Import routes
const bookingsRoutes = require('./routes/bookings');
const authRoutes = require('./routes/auth');
const commentsRoutes = require('./routes/comments');
const profileRoutes = require('./routes/profile');
const walletRoutes = require('./routes/wallet');
const adminRoutes = require('./routes/admin');
const adminHotelsRoutes = require('./routes/admin-hotels');
const adminSpamRoutes = require('./routes/admin-spam-replies');
const adminBanRoutes = require('./routes/adminBan');
const spamCheckRoutes = require('./routes/spam-check');
const uploadRoutes = require('./routes/upload');
const hotelsRoutes = require('./routes/hotels');
const contactRoutes = require('./routes/contacts');
const usersRoutes = require('./routes/users');
const newsletterRoutes = require('./routes/newsletter');
const indexRoutes = require('./routes/index'); // Add this line
const tourGuidesRoutes = require('./routes/tour-guides');
const chatbotRoutes = require('./routes/chatbot');
const { requireAuth, requireAdmin } = require('./middleware/auth');

console.log('📧 Contact routes loaded:', typeof contactRoutes);

const app = express();

// Connect Database
connectDB();

// Middleware
app.use(cors());
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
// Nen gzip + website khach hang, anh duoc trinh duyet nho 7 ngay (config/staticSite.js)
require('./config/staticSite').mountFrontend(app);
// Anh tai len (UPLOAD_DIR + anh co san trong repo) va dashboard quan tri o /admin (config/staticSite.js)
require('./config/staticSite').mountStatic(app);

// =============================================
// Mount API Routes
// =============================================
app.use('/api/bookings', bookingsRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/comments', commentsRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/wallet', walletRoutes);

// Chốt chặn quản trị: mọi thứ dưới /api/admin và /api/admin-ban đều phải là admin.
//
// Đặt ở đây thay vì chỉ dựa vào middleware bên trong từng file route, vì một số
// file (admin-hotels, admin-reviews-new, revenue, adminBan) trước đây không có
// lớp bảo vệ nào. Các route bên trong vẫn giữ isAdmin riêng - phòng thủ nhiều lớp,
// nếu sau này ai đó mount lại ở chỗ khác thì vẫn an toàn.
app.use('/api/admin', requireAdmin);
app.use('/api/admin-ban', requireAdmin);

// Register specific admin routes BEFORE generic /api/admin
app.use('/api/admin/reviews', require('./routes/admin-reviews-new'));
app.use('/api/admin/hotels', adminHotelsRoutes);
app.use('/api/admin/spam-replies', adminSpamRoutes);
app.use('/api/admin/revenue', require('./routes/revenue'));
app.use('/api/admin/ml', require('./routes/admin-ml'));
app.use('/api/admin', tourGuidesRoutes); // Tour Guides routes

// Generic admin routes (must be AFTER specific ones)
app.use('/api/admin', adminRoutes);
app.use('/api/admin-ban', adminBanRoutes);
app.use('/api/preferences', require('./routes/preferences'));
app.use('/api/admin', require('./routes/admin-reply-moderation'));
app.use('/api/spam-check', spamCheckRoutes);
app.use('/api/upload', requireAuth, uploadRoutes);
app.use('/api/hotels', hotelsRoutes);
// Thông tin hướng dẫn viên cho khách hàng (chỉ đọc, chỉ field công khai).
app.use('/api/tour-guides', require('./routes/public-tour-guides'));
app.use('/api/contacts', contactRoutes);
app.use('/api/users', usersRoutes);
app.use('/api/newsletter', newsletterRoutes);
app.use('/api/chatbot', chatbotRoutes);
app.use('/api/smart-tour', require('./routes/smart-tour'));
// Gallery, tim kiem, goi y o tim kiem, bo loc, dem luot xem
app.use('/api', require('./routes/catalog'));
app.use('/api', indexRoutes); // Mount index routes (includes /blogs, /tours, etc.)
console.log('📧 Contact routes mounted at /api/contacts');
console.log('👤 Users routes mounted at /api/users');

// Serve frontend files
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

// Error handling middleware
app.use((err, req, res, next) => {
  console.error('Error:', err);
  res.status(500).json({ error: 'Something went wrong!', message: err.message });
});

// Handle frontend routes (SPA routing) - Must be LAST
app.use((req, res) => {
  // If it's an API route that wasn't matched, return 404
  if (req.path.startsWith('/api')) {
    return res.status(404).json({ error: 'API route not found' });
  }
  
  // Otherwise serve frontend files
  const filePath = path.join(__dirname, '../frontend', req.path);
  const fs = require('fs');
  
  if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
    return res.sendFile(filePath);
  }
  
  // Fallback to index.html for SPA routing
  res.sendFile(path.join(__dirname, '../frontend/index.html'));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
  // Tra ghe cua booking chua thanh toan qua han (services/bookingExpiryService)
  // BOOKING_EXPIRY=off: tat (vd khi chup anh / demo tren DB dung chung)
  if (process.env.BOOKING_EXPIRY !== 'off') {
    require('mongoose').connection.asPromise()
      .then(() => require('./services/bookingExpiryService').startBookingExpiry());
  }
  
  // Temporarily disabled background processing for testing
  // setTimeout(() => {
  //   replyProcessingMiddleware.startBackgroundProcessing();
  // }, 5000); // Wait 5 seconds for DB to be ready
});

// Graceful shutdown
process.on('SIGINT', () => {
  console.log('Shutting down server...');
  process.exit(0);
});