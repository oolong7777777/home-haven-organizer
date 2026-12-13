const itemCodes = require('./utils/item-code');
App({
  globalData: { account: null, pendingItem: null },
  onLaunch(options) { this.rememberItem(options); },
  onShow(options) {
    // Scan re-entry can occur while the mini-program is already running.
    if (options && [1011,1012,1013,1047,1048,1049].includes(Number(options.scene))) this.rememberItem(options);
  },
  rememberItem(options) {
    const id = itemCodes.fromQuery(options && options.query);
    if (id) this.globalData.pendingItem = id;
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
