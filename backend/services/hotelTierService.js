/**
 * Dong bo hotelTiers (phu phi) khi admin doi danh sach khach san cua tour.
 * Khach san giu lai: phu phi cu. Khach san moi: (gia dem - gia dem cua khach san
 * re nhat dang giu) x so dem. Muc re nhat luon $0 vi gia tour da gom hang tieu chuan.
 */
function syncHotelTiers(oldTiers, hotels, durationDays) {
  if (!hotels.length) return [];
  const nights = Math.max(1, (durationDays || 1) - 1);
  const price = (h) => h.details?.priceRange?.min || 0;
  const old = new Map((oldTiers || []).map(t => [String(t.hotelId), t]));
  const extra = (h) => old.get(String(h._id))?.surcharge || 0;
  const kept = hotels.filter(h => old.has(String(h._id))).sort((a, b) => extra(a) - extra(b));
  const anchorPrice = kept.length ? price(kept[0]) : Math.min(...hotels.map(price));
  const anchorExtra = kept.length ? extra(kept[0]) : 0;

  const tiers = hotels.map(h => {
    const t = old.get(String(h._id));
    return {
      level: t?.level ?? Math.min(5, Math.max(3, Math.round(h.details?.starRating || 3))),
      hotelId: h._id,
      hotelName: h.name,
      surcharge: t ? extra(h) : Math.max(0, anchorExtra + Math.round((price(h) - anchorPrice) * nights / 10) * 10)
    };
  });
  const min = Math.min(...tiers.map(t => t.surcharge));
  return tiers.map(t => ({ ...t, surcharge: t.surcharge - min })).sort((a, b) => a.surcharge - b.surcharge);
}

module.exports = { syncHotelTiers };
