Page({
  data: {
    email: 'PufferAn@163.com',
    updatedOn: '2026年11月30日'
  },
  copyEmail() {
    wx.setClipboardData({
      data: this.data.email,
      fail: () => wx.showToast({ title: '复制失败，请手动记录联系邮箱', icon: 'none' })
    });
  },
  openPrivacy() {
    if (typeof wx.openPrivacyContract !== 'function') {
      wx.showToast({ title: '请更新微信后查看平台隐私保护指引', icon: 'none' });
      return;
    }
    wx.openPrivacyContract({
      fail: () => wx.showToast({ title: '暂无法打开，请确认后台已配置隐私保护指引', icon: 'none' })
    });
  }
});
