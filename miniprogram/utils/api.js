const { apiOrigin } = require('../config');
function request(path, method = 'GET', data, room) {
  if (method === 'PATCH') {
    if (path === '/auth/profile') path = '/mini/profile';
    else if (/^\/rooms\/[^/]+$/.test(path) || /^\/items\/\d+\/(quantity|order)$/.test(path)) path = '/mini' + path;
    else return Promise.reject(new Error('暂不支持的请求'));
    method = 'POST';
  }
  return new Promise((resolve, reject) => {
    wx.request({
      url: apiOrigin + '/api' + path, method, data, timeout: 60000,
      header: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + wx.getStorageSync('haven_token'), 'X-Room-Id': room || wx.getStorageSync('haven_room') || '' },
      success(res) {
        if (res.statusCode >= 200 && res.statusCode < 300) return resolve(res.data);
        if (res.statusCode === 401 && !path.startsWith('/mini/auth/')) {
          getApp().clear();
          wx.reLaunch({ url: '/pages/login/index' });
        }
        if (res.data && res.data.code === 'ROOM_UNAVAILABLE') {
          wx.removeStorageSync('haven_room'); getApp().globalData.account = null;
        }
        const error = new Error(res.data && res.data.error || '请求失败，请重试');
        error.status = res.statusCode; error.code = res.data && res.data.code;
        reject(error);
      },
      fail() { reject(new Error('连接失败，请检查网络或稍后重试')); }
    });
  });
}
function guard() {
  if (wx.getStorageSync('haven_token')) return true;
  wx.reLaunch({ url: '/pages/login/index' }); return false;
}
async function refresh() { const account = await request('/auth/me'); getApp().accept(account); return account; }
function error(err) { wx.showToast({ title: err.message || '操作失败', icon: 'none', duration: 3000 }); }
function wechatCode() { return new Promise((resolve,reject) => wx.login({ success: r => r.code ? resolve(r.code) : reject(new Error('无法获取微信登录凭证')), fail: () => reject(new Error('微信登录失败，请重试')) })); }
function locationPaths(rows) {
  const map = new Map(rows.map(r => [String(r.id), r]));
  return rows.map(row => {
    const parts = [row.name], seen = new Set([String(row.id)]); let parent = row.parent_id;
    while (parent && map.has(String(parent)) && !seen.has(String(parent))) {
      seen.add(String(parent)); const next = map.get(String(parent)); parts.unshift(next.name); parent = next.parent_id;
    }
    return { ...row, label: parts.join(' › ') };
  });
}
function expiry(date) {
  if (!date) return { expiryText: '永久有效', expiryTone: 'permanent' };
  const now = new Date(Date.now() + 8 * 3600000).toISOString().slice(0,10);
  const days = (Date.parse(date + 'T00:00:00Z') - Date.parse(now + 'T00:00:00Z')) / 86400000;
  return { expiryText: (days < 0 ? '已过期 ' : days <= 30 ? '临期 ' : '有效期至 ') + date, expiryTone: days < 0 ? 'expired' : days <= 30 ? 'soon' : 'valid' };
}
function photo(path) {
  return new Promise(resolve => {
    wx.request({ url: apiOrigin + path, responseType: 'arraybuffer', timeout: 60000,
      header: { Authorization: 'Bearer ' + wx.getStorageSync('haven_token') },
      success: r => resolve(r.statusCode === 200 ? 'data:image/jpeg;base64,' + wx.arrayBufferToBase64(r.data) : ''),
      fail: () => resolve('')
    });
  });
}
module.exports = { request, guard, refresh, error, wechatCode, locationPaths, expiry, photo };
