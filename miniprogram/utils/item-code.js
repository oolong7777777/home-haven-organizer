function decode(value) {
  let result = typeof value === 'string' || typeof value === 'number' ? String(value) : '';
  for (let i = 0; i < 2; i++) {
    try { const next = decodeURIComponent(result); if (next === result) break; result = next; } catch { return ''; }
  }
  return result;
}
function itemId(value) {
  const text = decode(value);
  if (/^[1-9][0-9]*$/.test(text) && Number.isSafeInteger(Number(text))) return text;
  const match = /^(?:id|item)=([1-9][0-9]*)$/.exec(text);
  return match && Number.isSafeInteger(Number(match[1])) ? match[1] : null;
}
function fromQuery(query) {
  if (!query || typeof query !== 'object') return null;
  return itemId(query.id || query.item || query.scene);
}
function fromScan(result, origins) {
  const path = (result.path || '').replace(/^\/+/, '');
  const mark = path.indexOf('?');
  if (mark >= 0 && ['pages/edit/index', 'pages/scan/index'].includes(path.slice(0, mark))) {
    const query = {};
    path.slice(mark + 1).split('&').forEach(part => {
      const separator = part.indexOf('=');
      if (separator > 0) query[decode(part.slice(0, separator))] = part.slice(separator + 1);
    });
    const id = fromQuery(query); if (id) return id;
  }
  const raw = result.result || '';
  for (const origin of origins.filter(Boolean)) {
    const prefix = origin.replace(/\/$/, '') + '/items/';
    if (!raw.startsWith(prefix)) continue;
    const match = /^([1-9][0-9]*)(?:[?#].*)?$/.exec(raw.slice(prefix.length));
    if (match) return itemId(match[1]);
  }
  return null;
}
function currentVersion(platform) {
  try {
    const version = platform.getAccountInfoSync().miniProgram.envVersion;
    if (['develop', 'trial', 'release'].includes(version)) return version;
  } catch {}
  return 'develop';
}
module.exports = { itemId, fromQuery, fromScan, currentVersion };
