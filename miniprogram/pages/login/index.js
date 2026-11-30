const api = require('../../utils/api');
Page({
  data: { mode: 'login', busy: false, binding: false, agree: false, error: '' },
  onLoad() { if (wx.getStorageSync('haven_token')) wx.switchTab({ url: '/pages/items/index' }); },
  toggle() { this.setData({ mode: this.data.mode === 'login' ? 'register' : 'login', error: '' }); },
  agree(e) { this.setData({ agree: e.detail.value.includes('yes') }); },
  privacy() { wx.navigateTo({ url: '/pages/privacy/index' }); },
  async wechat() {
    if (!this.data.agree) return this.setData({ error: '请先阅读并同意隐私说明' });
    if (this.data.busy) return; this.setData({ busy: true, error: '' });
    try {
      const result = await api.request('/mini/auth/wechat', 'POST', { code: await api.wechatCode() });
      if (result.binding_required) this.setData({ binding: true, error: '首次使用请登录已有账号或创建账号，完成微信绑定。' });
      else { getApp().accept(result); wx.switchTab({ url: '/pages/items/index' }); }
    } catch (e) { this.setData({ error: e.message }); }
    finally { this.setData({ busy: false }); }
  },
  async submit(e) {
    if (!this.data.agree) return this.setData({ error: '请先阅读并同意隐私说明' });
    if (this.data.busy) return; this.setData({ busy: true, error: '' });
    try {
      const result = await api.request('/mini/auth/' + this.data.mode, 'POST', e.detail.value);
      getApp().accept(result);
      if (this.data.binding) {
        try { await api.request('/mini/auth/bind', 'POST', { code: await api.wechatCode() }); }
        catch (err) {
          // Password login remains valid; allow safe binding retry on Account.
          api.error(new Error('账号已登录，微信绑定未完成，可在账号页重试：' + err.message));
        }
      }
      wx.switchTab({ url: '/pages/items/index' });
    } catch (err) { this.setData({ error: err.message }); }
    finally { this.setData({ busy: false }); }
  }
});
