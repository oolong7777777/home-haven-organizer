function counts(items, expiry) {
  return items.reduce((result, item) => {
    if (item.quantity === 0) result.empty++;
    const tone = expiry(item.expires_on).expiryTone;
    if (tone === 'soon') result.soon++;
    if (tone === 'expired') result.expired++;
    return result;
  }, { empty: 0, soon: 0, expired: 0 });
}
function matchesAlert(item, filter) {
  if (filter === 'empty') return item.quantity === 0;
  if (filter === 'soon' || filter === 'expired') return item.expiryTone === filter;
  return true;
}
function placement(items, sourceId, targetId) {
  const source = items.findIndex(i => i.id === sourceId);
  const target = items.findIndex(i => i.id === targetId);
  if (source < 0 || target < 0 || source === target) return null;
  return source < target ? { after_id: targetId } : { before_id: targetId };
}
function nearest(rects, point) {
  let best = -1, distance = Infinity;
  rects.forEach((rect, index) => {
    const squared = Math.pow(point.x - rect.left - rect.width / 2, 2) + Math.pow(point.y - rect.top - rect.height / 2, 2);
    if (squared < distance) { best = index; distance = squared; }
  });
  return best;
}
module.exports = { counts, matchesAlert, placement, nearest };
