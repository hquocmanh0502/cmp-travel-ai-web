/**
 * Ma hoa noi dung nguoi dung truoc khi ghep vao HTML (innerHTML / template string).
 * Dung cho review, reply, ten hien thi... de "<script>" hien ra nguyen van thay vi chay.
 */
(function (root) {
  'use strict';
  const MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, c => MAP[c]);
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { escapeHtml };
  else root.escapeHtml = escapeHtml;
})(this);
