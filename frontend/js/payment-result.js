/**
 * Trang ket qua nap vi PayOS (PAYOS_RETURN_URL -> payment-result.html).
 *
 * Truoc day trang nay doc resultCode cua MoMo, nen nguoi nap PayOS thanh cong
 * van thay "That bai". PayOS tra ve ?code=00&id=..&cancel=false&status=PAID&orderCode=..
 * Trang hoi server (check-payos) de doi chieu; ket qua server luon thang tham so URL.
 */
(function (root) {
  'use strict';

  /**
   * @param {object} params  tham so URL PayOS
   * @param {string} [verified]  trang thai giao dich server tra ve: completed | pending | failed | cancelled
   * @returns {'paid'|'pending'|'cancelled'|'unknown'}
   */
  function payosOutcome(params, verified) {
    const p = params || {};
    const cancelled = String(p.cancel) === 'true' || p.status === 'CANCELLED';
    if (verified === 'completed') return 'paid';
    if (verified === 'failed' || verified === 'cancelled') return 'cancelled';
    if (verified === 'pending') return cancelled ? 'cancelled' : 'pending';
    if (cancelled) return 'cancelled';
    if (p.status === 'PAID' && p.code === '00') return 'paid';
    if (p.status === 'PENDING' || p.status === 'PROCESSING' || p.orderCode) return 'pending';
    return 'unknown';
  }

  const VIEW = {
    paid: ['success', '✓', 'Nạp tiền thành công!', 'Giao dịch đã được xác nhận. Số dư ví đã được cập nhật.', 'Thành công'],
    pending: ['pending', '…', 'Đang chờ xác nhận', 'Ngân hàng chưa báo về. Số dư sẽ tự cập nhật khi giao dịch hoàn tất — bạn có thể xem lại trong ví.', 'Đang xử lý'],
    cancelled: ['failed', '✕', 'Giao dịch đã hủy', 'Bạn đã hủy thanh toán hoặc giao dịch không thành công. Ví không bị trừ tiền.', 'Đã hủy'],
    unknown: ['failed', '?', 'Không tìm thấy giao dịch', 'Liên kết không có mã giao dịch. Vui lòng kiểm tra lịch sử ví.', 'Không rõ']
  };

  async function verify(orderCode) {
    const userId = localStorage.getItem('userId');
    if (!orderCode || !userId) return undefined;
    try {
      const r = await fetch(`http://localhost:3000/api/wallet/${userId}/topup/check-payos/${encodeURIComponent(orderCode)}`);
      const data = await r.json();
      return data && data.status;
    } catch {
      return undefined;
    }
  }

  async function render() {
    const params = Object.fromEntries(new URLSearchParams(window.location.search));
    const outcome = payosOutcome(params, await verify(params.orderCode));
    const [cls, mark, title, message, status] = VIEW[outcome];
    document.getElementById('loading').style.display = 'none';
    document.getElementById('result').style.display = 'block';
    const icon = document.getElementById('resultIcon');
    icon.classList.add(cls);
    icon.textContent = mark;
    document.getElementById('resultTitle').textContent = title;
    document.getElementById('resultMessage').textContent = message;
    document.getElementById('status').textContent = status;
    document.getElementById('orderId').textContent = params.orderCode || 'N/A';
    document.getElementById('amount').textContent = 'Xem trong lịch sử ví';
    document.getElementById('time').textContent = new Date().toLocaleString('vi-VN');
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { payosOutcome };
  else window.addEventListener('DOMContentLoaded', render);
})(this);
