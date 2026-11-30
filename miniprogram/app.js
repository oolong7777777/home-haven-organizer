App({
  globalData: { account: null, pendingItem: null },
  onLaunch(options) {
    const query = options.query || {};
    if (/^[1-9][0-9]*$/.test(query.item || query.scene || '')) this.globalData.pendingItem = query.item || query.scene;
  },
  accept(account) {
    if (account.token) wx.setStorageSync('haven_token', account.token);
    const old = wx.getStorageSync('haven_room');
    const room = account.rooms.find(r => r.id === old) || account.activeRoom || account.rooms[0];
    if (room) wx.setStorageSync('haven_room', room.id); else wx.removeStorageSync('haven_room');
    this.globalData.account = account;
  },
  clear() {
    wx.removeStorageSync('haven_token'); wx.removeStorageSync('haven_room'); this.globalData.account = null;
  }
});
