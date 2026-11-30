// Never return or log WeChat session_key, AppSecret, or exchange URLs.
function createWechatExchange(env = process.env, transport = fetch) {
  return async code => {
    if (!env.WECHAT_APP_ID || !env.WECHAT_APP_SECRET) throw Object.assign(new Error('微信登录尚未配置，请联系管理员'), { status: 503 });
    if (typeof code !== 'string' || !code || code.length > 256) throw Object.assign(new Error('微信登录凭证无效'), { status: 400 });
    const url = new URL('https://api.weixin.qq.com/sns/jscode2session');
    url.search = new URLSearchParams({ appid: env.WECHAT_APP_ID, secret: env.WECHAT_APP_SECRET, js_code: code, grant_type: 'authorization_code' });
    let data;
    try {
      const response = await transport(url, { signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('upstream');
      data = await response.json();
    } catch { throw Object.assign(new Error('微信登录服务暂时不可用，请稍后重试'), { status: 502 }); }
    if (!data || data.errcode || typeof data.openid !== 'string' || !data.openid || data.openid.length > 128) throw Object.assign(new Error('微信登录凭证已失效，请重新登录'), { status: 400 });
    return { appId: env.WECHAT_APP_ID, openId: data.openid };
  };
}
module.exports = { createWechatExchange };

function createWechatCode(env = process.env, transport = fetch) {
  let accessToken = '', expires = 0;
  async function json(url, options) {
    try {
      const response = await transport(url, { ...options, signal: AbortSignal.timeout(10000) });
      if (!response.ok) throw new Error('upstream');
      const data = await response.json();
      if (data.errcode) throw new Error('upstream');
      return data;
    } catch { throw Object.assign(new Error('小程序码生成失败，请检查微信配置后重试'), { status: 502 }); }
  }
  return async id => {
    if (!env.WECHAT_APP_ID || !env.WECHAT_APP_SECRET) throw Object.assign(new Error('小程序码尚未配置'), { status: 503 });
    if (!accessToken || Date.now() >= expires) {
      const token = await json('https://api.weixin.qq.com/cgi-bin/stable_token', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ grant_type: 'client_credential', appid: env.WECHAT_APP_ID, secret: env.WECHAT_APP_SECRET }) });
      if (!token.access_token) throw Object.assign(new Error('微信服务暂时不可用'), { status: 502 });
      accessToken = token.access_token; expires = Date.now() + Math.max(0, Number(token.expires_in || 7200) - 300) * 1000;
    }
    const version = ['release', 'trial', 'develop'].includes(env.WECHAT_CODE_ENV) ? env.WECHAT_CODE_ENV : 'develop';
    try {
      const response = await transport('https://api.weixin.qq.com/wxa/getwxacodeunlimit?access_token=' + encodeURIComponent(accessToken), {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
        body: JSON.stringify({ scene: String(id), page: 'pages/edit/index', env_version: version, check_path: version === 'release', width: 430 })
      });
      const mime = (response.headers.get('content-type') || '').split(';')[0];
      if (!response.ok || !['image/png', 'image/jpeg'].includes(mime)) {
        accessToken = ''; throw new Error('upstream');
      }
      const bytes = Buffer.from(await response.arrayBuffer());
      if (bytes.length > 1024 * 1024) throw new Error('image too large');
      return 'data:' + mime + ';base64,' + bytes.toString('base64');
    } catch { throw Object.assign(new Error('小程序码生成失败，请检查发布版本和微信配置'), { status: 502 }); }
  };
}
module.exports.createWechatCode = createWechatCode;
