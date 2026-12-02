const express = require('express');
const router = express.Router();
const User = require('../models/User');
const { requireSelfOrAdmin, requireAdmin } = require('../middleware/auth');

/**
 * CMP WALLET ROUTES
 * =================
 * Xem vi, lich su giao dich, nap tien qua PayOS (cong duy nhat giao dien dung).
 * Thanh toan booking bang vi nam o routes/bookings.js (pay-with-wallet).
 */

// Bảo vệ mọi route có :userId (số dư, nạp tiền, thanh toán, lịch sử giao dịch):
// chỉ chủ ví hoặc admin mới truy cập được.
//
// Endpoint webhook của cổng thanh toán (/webhook/payos) không khai báo
// :userId nên không bị chặn -
// đúng như mong muốn, vì chúng do phía đối tác gọi vào chứ không phải người dùng.
router.param('userId', requireSelfOrAdmin('userId'));

// =============================================
// GET WALLET BALANCE
// =============================================
router.get('/:userId', async (req, res) => {
  try {
    const { userId } = req.params;
    
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }
    
    // Initialize wallet if not exists
    if (!user.wallet) {
      user.wallet = {
        balance: 0,
        currency: 'USD',
        transactions: []
      };
      await user.save();
    }
    
    res.json({
      success: true,
      wallet: {
        balance: user.wallet.balance || 0,
        currency: user.wallet.currency || 'USD',
        transactionCount: user.wallet.transactions?.length || 0
      }
    });
    
  } catch (error) {
    console.error('Get wallet error:', error);
    res.status(500).json({
      success: false,
      error: 'Error fetching wallet'
    });
  }
});

// =============================================
// GET TRANSACTION HISTORY
// =============================================
router.get('/:userId/transactions', async (req, res) => {
  try {
    const { userId } = req.params;
    const { limit = 50, type } = req.query;
    
    const Booking = require('../models/Booking');
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }
    
    // Get wallet transactions
    let walletTransactions = (user.wallet?.transactions || []).map(t => ({
      _id: t._id,
      type: t.type,
      amount: t.amount,
      description: t.description,
      reference: t.reference,
      status: t.status,
      createdAt: t.createdAt || t.timestamp,
      source: 'wallet'
    }));
    
    // Get paid bookings as transactions
    const paidBookings = await Booking.find({ 
      userId: userId,
      paymentStatus: 'paid'
    })
    .populate('tourId', 'name')
    .select('tourId tourName totalAmount paymentDetails bookingDate createdAt vipDiscount')
    .sort({ createdAt: -1 });
    
    const bookingTransactions = paidBookings.map(booking => ({
      _id: booking._id,
      type: 'payment',
      amount: booking.totalAmount,
      description: `Booking: ${booking.tourName || booking.tourId?.name || 'Tour'}`,
      reference: booking._id.toString(),
      status: 'completed',
      createdAt: booking.paymentDetails?.paidAt || booking.bookingDate || booking.createdAt,
      source: 'booking',
      bookingDetails: {
        tourName: booking.tourName || booking.tourId?.name,
        vipDiscount: booking.vipDiscount
      }
    }));
    
    // Combine all transactions
    let allTransactions = [...walletTransactions, ...bookingTransactions];
    
    // Filter by type if specified
    if (type) {
      allTransactions = allTransactions.filter(t => t.type === type);
    }
    
    // Sort by date (newest first) and limit
    allTransactions = allTransactions
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
      .slice(0, parseInt(limit));
    
    res.json({
      success: true,
      transactions: allTransactions,
      total: allTransactions.length,
      breakdown: {
        wallet: walletTransactions.length,
        bookings: bookingTransactions.length
      }
    });
    
  } catch (error) {
    console.error('Get transactions error:', error);
    res.status(500).json({
      success: false,
      error: 'Error fetching transaction history'
    });
  }
});

// =============================================
// CHECK IF USER CAN PAY WITH WALLET
// =============================================
router.post('/:userId/check-payment', async (req, res) => {
  try {
    const { userId } = req.params;
    const { amount } = req.body;
    
    const user = await User.findById(userId);
    
    if (!user || !user.wallet) {
      return res.json({
        success: true,
        canPay: false,
        reason: 'No wallet yet',
        balance: 0,
        required: amount,
        shortage: amount
      });
    }
    
    const balance = user.wallet.balance || 0;
    const canPay = balance >= amount;
    
    res.json({
      success: true,
      canPay,
      balance,
      required: amount,
      shortage: canPay ? 0 : (amount - balance)
    });
    
  } catch (error) {
    console.error('Check payment error:', error);
    res.status(500).json({
      success: false,
      error: 'Lỗi khi kiểm tra khả năng thanh toán'
    });
  }
});

// =============================================
// ADMIN: CONFIRM BANK TRANSFER (Manual approval)
// =============================================
router.post('/admin/confirm-transfer', requireAdmin, async (req, res) => {
  try {
    const { userId, orderId, amount, transactionId } = req.body;
    
    // Da duoc bao ve boi requireAdmin o tren: endpoint nay nam duoi /api/wallet
    
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }
    
    // Initialize wallet if not exists
    if (!user.wallet) {
      user.wallet = {
        balance: 0,
        currency: 'VND',
        transactions: []
      };
    }
    
    // Add amount to wallet
    user.wallet.balance += amount;
    
    // Record transaction
    user.wallet.transactions.push({
      type: 'topup',
      amount: amount,
      description: `Nạp tiền qua chuyển khoản ngân hàng (${transactionId})`,
      orderId: orderId,
      status: 'completed',
      timestamp: new Date()
    });
    
    await user.save();
    
    console.log(`✅ Admin confirmed transfer: ${amount} VND for user ${userId}`);
    
    res.json({
      success: true,
      message: 'Xác nhận chuyển khoản thành công',
      newBalance: user.wallet.balance
    });
    
  } catch (error) {
    console.error('Confirm transfer error:', error);
    res.status(500).json({
      success: false,
      error: 'Lỗi khi xác nhận giao dịch'
    });
  }
});

// =============================================
// PAYOS PAYMENT GATEWAY - CREATE PAYMENT LINK
// =============================================
const payosService = require('../services/payosService');

router.post('/:userId/topup/payos', async (req, res) => {
  try {
    // Thieu khoa PayOS la loi CAU HINH, khong phai loi he thong. Tra 503 kem thong
    // bao ro rang de giao dien hien duoc dung van de thay vi 'Internal Server Error'.
    if (!payosService.isConfigured) {
      return res.status(503).json({
        success: false,
        error: 'Payment gateway is not configured',
        detail: 'Missing PAYOS_CLIENT_ID, PAYOS_API_KEY and PAYOS_CHECKSUM_KEY in backend/.env',
        code: 'PAYMENT_NOT_CONFIGURED'
      });
    }

    const { userId } = req.params;
    const { amount } = req.body;
    
    // Validate amount
    if (!amount || amount <= 0) {
      return res.status(400).json({
        success: false,
        error: 'Invalid amount'
      });
    }
    
    // Find user
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }
    
    console.log(`💰 Creating PayOS payment link for user ${userId}: ${amount} VND`);
    
    // Create payment link via PayOS
    const paymentResult = await payosService.createPaymentLink(userId, amount);
    
    if (!paymentResult.success) {
      return res.status(400).json({
        success: false,
        error: paymentResult.error || 'Failed to create payment link'
      });
    }
    
    // Save pending transaction to user wallet
    const transaction = {
      type: 'topup',
      amount: paymentResult.data.amountWallet,
      amountVND: amount,
      status: 'pending',
      orderCode: paymentResult.data.orderCode,
      paymentLinkId: paymentResult.data.paymentLinkId,
      description: 'Wallet Top-up via Bank Transfer',
      payosDescription: paymentResult.data.description, // Keep PayOS description for reference
      date: new Date()
    };
    
    user.wallet.transactions.push(transaction);
    await user.save();
    
    console.log(`✅ Payment link created: ${paymentResult.data.checkoutUrl}`);
    
    res.json({
      success: true,
      data: {
        checkoutUrl: paymentResult.data.checkoutUrl,
        qrCode: paymentResult.data.qrCode,
        orderCode: paymentResult.data.orderCode,
        amount: amount,
        amountWallet: paymentResult.data.amountWallet,
        description: paymentResult.data.description,
        instructions: [
          '1. Scan QR code with your banking app',
          '2. Confirm the payment',
          '3. Wait for confirmation (usually within 30 seconds)',
          '4. Your wallet will be automatically updated'
        ]
      }
    });
    
  } catch (error) {
    console.error('❌ PayOS topup error:', error);
    res.status(500).json({
      success: false,
      error: error.message || 'Failed to create payment link'
    });
  }
});

// =============================================
// PAYOS WEBHOOK - Auto receive payment notification
// =============================================
router.post('/webhook/payos', async (req, res) => {
  try {
    const webhookData = req.body;
    
    console.log('🔔 PayOS Webhook received:', JSON.stringify(webhookData, null, 2));
    
    // PayOS webhook structure
    // Xac minh chu ky TRUOC khi dung bat ky du lieu nao trong request.
    //
    // Truoc day handler nay khong kiem tra gi ca va cong tien theo amount lay thang
    // tu body, nen bat ky ai cung co the tu goi webhook de nap tien cho minh.
    // Ham verify da ton tai san trong payosService nhung khong ai goi.
    const verified = await payosService.verifyWebhookSignature(webhookData);
    if (!verified) {
      console.error('Webhook PayOS co chu ky khong hop le - tu choi');
      return res.status(401).json({ success: false, error: 'Invalid signature' });
    }

    // Chi dung du lieu DA duoc PayOS xac thuc, khong dung req.body nua.
    const paymentData = verified;
    const { orderCode, amount, description, transactionDateTime, reference, code } = paymentData;
    
    // Check payment status
    if (code !== '00') {
      console.log('⚠️ Payment not successful, code:', code);
      return res.json({ success: true, message: 'Payment not successful' });
    }
    
    console.log(`💰 Payment successful: Order ${orderCode}, Amount: ${amount} VND`);
    
    // Find user with this pending transaction by orderCode
    const user = await User.findOne({
      'wallet.transactions': {
        $elemMatch: {
          orderCode: Number(orderCode),
          status: 'pending'
        }
      }
    });
    
    if (!user) {
      console.error('❌ No pending transaction found for order:', orderCode);
      return res.json({ success: true, message: 'Transaction already processed or not found' });
    }
    
    // Find the transaction
    const transaction = user.wallet.transactions.find(
      t => Number(t.orderCode) === Number(orderCode) && t.status === 'pending'
    );
    
    if (!transaction) {
      console.error('❌ Transaction not found or already completed');
      return res.json({ success: true, message: 'Transaction already completed' });
    }
    
    // Cong tien bang mot cau lenh nguyen tu, kem dieu kien giao dich van dang
    // pending. Nho the vua tranh mat cap nhat khi co nhieu request dong thoi,
    // vua dam bao webhook goi lai nhieu lan cung khong cong tien hai lan.
    const walletAmount = payosService.convertToWalletCurrency(amount);

    const result = await User.updateOne(
      {
        _id: user._id,
        'wallet.transactions': {
          $elemMatch: { orderCode: Number(orderCode), status: 'pending' }
        }
      },
      {
        $inc: { 'wallet.balance': walletAmount },
        $set: {
          'wallet.transactions.$.status': 'completed',
          'wallet.transactions.$.completedAt': transactionDateTime ? new Date(transactionDateTime) : new Date(),
          'wallet.transactions.$.reference': reference || String(orderCode)
        }
      }
    );

    if (result.modifiedCount === 0) {
      console.log('Giao dich da duoc xu ly truoc do, bo qua');
      return res.json({ success: true, message: 'Transaction already processed' });
    }
    
    console.log(`✅ Wallet updated for user ${user._id}: +$${walletAmount} (${amount} VND)`);
    // (khong log so du tu bien trong bo nho vi no da cu sau khi dung $inc)
    
    res.json({
      success: true,
      message: 'Payment processed successfully'
    });
    
  } catch (error) {
    console.error('❌ PayOS webhook error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

// =============================================
// CHECK PAYOS PAYMENT STATUS (Polling endpoint)
// =============================================
router.get('/:userId/topup/check-payos/:orderCode', async (req, res) => {
  try {
    const { userId, orderCode } = req.params;
    
    console.log(`🔍 Checking PayOS payment status: ${orderCode}`);
    
    // Find user
    const user = await User.findById(userId);
    if (!user) {
      return res.status(404).json({
        success: false,
        error: 'User not found'
      });
    }
    
    // Find transaction
    const transaction = user.wallet.transactions.find(
      t => t.orderCode == orderCode
    );
    
    if (!transaction) {
      return res.status(404).json({
        success: false,
        error: 'Transaction not found'
      });
    }
    
    // If already completed, return success
    if (transaction.status === 'completed') {
      return res.json({
        success: true,
        status: 'completed',
        message: 'Payment successful!',
        data: {
          amount: transaction.amountVND || transaction.amount,
          balance: user.wallet.balance,
          completedAt: transaction.completedAt
        }
      });
    }
    
    // Check with PayOS API if still pending
    if (transaction.status === 'pending') {
      const paymentInfo = await payosService.getPaymentInfo(orderCode);
      
      if (paymentInfo.success && paymentInfo.status === 'PAID') {
        // Update wallet
        // Cong tien nguyen tu, dieu kien giao dich con pending de polling va webhook
        // chay song song cung khong cong hai lan.
        const upd = await User.updateOne(
          {
            _id: user._id,
            'wallet.transactions': { $elemMatch: { orderCode: Number(orderCode), status: 'pending' } }
          },
          {
            $inc: { 'wallet.balance': transaction.amount },
            $set: {
              'wallet.transactions.$.status': 'completed',
              'wallet.transactions.$.completedAt': new Date(),
              'wallet.transactions.$.reference': paymentInfo.reference
            }
          }
        );

        if (upd.modifiedCount === 0) {
          return res.json({ success: true, status: 'completed', message: 'Payment already processed' });
        }

        const fresh = await User.findById(user._id, 'wallet.balance').lean();
        user.wallet.balance = fresh.wallet.balance;
        transaction.status = 'completed';
        transaction.completedAt = new Date();
        
        console.log(`✅ Payment confirmed via polling: +$${transaction.amount}`);
        
        return res.json({
          success: true,
          status: 'completed',
          message: 'Payment successful!',
          data: {
            amount: transaction.amountVND || transaction.amount,
            balance: user.wallet.balance,
            completedAt: transaction.completedAt
          }
        });
      }
      
      // Still pending
      return res.json({
        success: true,
        status: 'pending',
        message: 'Payment is being processed'
      });
    }
    
    // Failed or cancelled
    res.json({
      success: false,
      status: transaction.status,
      message: 'Payment failed or cancelled'
    });
    
  } catch (error) {
    console.error('❌ Check PayOS status error:', error);
    res.status(500).json({
      success: false,
      error: error.message
    });
  }
});

module.exports = router;