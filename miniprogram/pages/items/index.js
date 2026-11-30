const api = require('../../utils/api');
Page({
  data: { items: [], rooms: [], roomName: '', q: '', loading: false, loaded: false, error: '' },
  onLoad() { this.generation = 0; },
  onShow() { this.load(); },
  onHide() { clearTimeout(this.searchTimer); this.generation++; },
  onUnload() { clearTimeout(this.searchTimer); this.generation++; },
  async load() {
    if (!api.guard()) return;
    const generation = ++this.generation;
    this.setData({ loading: true, error: '' });
    try {
      const account = await api.refresh();
      const room = account.rooms.find(r => r.id === wx.getStorageSync('haven_room'));
      if (!room) { wx.switchTab({ url: '/pages/account/index' }); return; }
      const [items, locations] = await Promise.all([api.request('/items?q=' + encodeURIComponent(this.data.q)), api.request('/locations')]);
      if (generation !== this.generation) return;
      const paths = new Map(api.locationPaths(locations).map(r => [r.id, r.label]));
      this.setData({ rooms: account.rooms, roomName: room.name, items: items.map(i => ({ ...i, ...api.expiry(i.expires_on), locationLabel: paths.get(i.location_id) || '未指定位置', image: '' })), loaded: true });
      // Fetch private photos with Authorization; never embed session tokens in image URLs.
      for (let offset = 0; offset < items.length; offset += 4) {
        if (generation !== this.generation) break;
        await Promise.all(items.slice(offset, offset + 4).map(async (item, j) => {
          if (!item.photo_url) return;
          const image = await api.photo(item.photo_url);
          if (generation === this.generation) this.setData({ ['items[' + (offset + j) + '].image']: image });
        }));
      }
    } catch (e) { if (generation === this.generation) this.setData({ error: e.message }); }
    finally { if (generation === this.generation) this.setData({ loading: false }); }
    const pending = getApp().globalData.pendingItem;
    if (pending) { getApp().globalData.pendingItem = null; wx.navigateTo({ url: '/pages/edit/index?id=' + pending }); }
  },
  search(e) {
    this.setData({ q: e.detail.value }); clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.load(), 350);
  },
  async room(e) {
    const room = this.data.rooms[Number(e.detail.value)];
    try { getApp().accept(await api.request('/rooms/switch', 'POST', { room_id: room.id })); wx.setStorageSync('haven_room', room.id); this.setData({items: []}); this.load(); } catch(e) { api.error(e); }
  },
  open(e) { wx.navigateTo({ url: '/pages/edit/index?id=' + e.currentTarget.dataset.id }); },
  add() { wx.navigateTo({ url: '/pages/edit/index' }); },
  async quantity(e) {
    if (this.quantityBusy) return; this.quantityBusy = true;
    try {
      const item = await api.request('/items/' + e.currentTarget.dataset.id + '/quantity', 'PATCH', { delta: Number(e.currentTarget.dataset.delta) });
      this.setData({ items: this.data.items.map(i => i.id === item.id ? { ...i, quantity: item.quantity } : i) });
    } catch(e) { api.error(e); } finally { this.quantityBusy = false; }
  },
  menu(e) {
    const id = e.currentTarget.dataset.id;
    wx.showActionSheet({ itemList: ['编辑物品 / 小程序码', '移到最前', '移到最后', '删除物品'], success: async r => {
      if (!r.tapIndex) return this.open({ currentTarget: { dataset: { id } } });
      try {
        if (r.tapIndex === 3) {
          const confirm = await new Promise(resolve => wx.showModal({ title: '删除物品？', content: '删除后无法恢复', success: resolve }));
          if (!confirm.confirm) return;
          await api.request('/items/' + id, 'DELETE');
        } else await api.request('/items/' + id + '/order', 'PATCH', { edge: r.tapIndex === 1 ? 'first' : 'last' });
        this.load();
      } catch(e) { api.error(e); }
    }});
  },
  scan() {
    wx.scanCode({ onlyFromCamera: false, success: result => {
      const path = result.path || '', raw = result.result || '';
      let id = /(?:[?&](?:item|id|scene)=)([1-9][0-9]*)(?:&|$)/.exec(path)?.[1];
      const { apiOrigin, webOrigin } = require('../../config');
      for (const origin of [apiOrigin, webOrigin].filter(Boolean)) {
        const prefix = origin + '/items/';
        if (!id && raw.startsWith(prefix)) id = /^([1-9][0-9]*)(?:[?#].*)?$/.exec(raw.slice(prefix.length))?.[1];
      }
      if (!id) return api.error(new Error('请扫描本应用生成的物品码'));
      wx.navigateTo({ url: '/pages/edit/index?id=' + id });
    }, fail: err => { if (!/cancel/.test(err.errMsg || '')) api.error(new Error('无法识别，请重试')); } });
  }
});
