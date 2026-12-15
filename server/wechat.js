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

function codeError(message, status = 502, wechatCode) {
  return Object.assign(new Error(message), { status, code: 'WECHAT_CODE_ERROR', ...(Number.isInteger(wechatCode) ? { wechatCode } : {}) });
}
function wechatCodeVersion(env, requested) {
  const version = requested === undefined ? env.WECHAT_CODE_ENV || 'develop' : requested;
  if (!['release', 'trial', 'develop'].includes(version)) throw codeError('小程序码版本无效，请更新小程序或检查 WECHAT_CODE_ENV 配置', 400);
  return version;
}
function upstreamError(value) {
  const code = Number(value);
  const known = {
    85412: '微信拒绝生成小程序码：个人主体尚未完成微信认证，请在微信公众平台完成微信认证后重试；已上传体验版不能替代微信认证',
    40164: '微信拒绝服务器访问，请在微信后台检查 API 调用 IP 白名单',
    40013: '微信 AppID 无效，请检查小程序服务配置',
    40125: '微信 AppSecret 无效，请检查小程序服务配置',
    41030: '物品详情页面尚未上传到所选小程序版本，请上传代码后重试',
    45009: '微信接口调用次数已达限制，请稍后重试',
    48001: '当前小程序没有此接口权限，请检查微信后台'
  };
  return codeError((known[code] || '微信未能生成小程序码，请检查对应版本是否已上传或发布') + (Number.isInteger(code) ? '（微信错误码 ' + code + '）' : ''), 502, code);
}
function createWechatCode(env = process.env, transport = fetch) {
  let accessToken = '', expires = 0, tokenPromise = null;
  async function token(force = false) {
    if (!force && accessToken && Date.now() < expires) return accessToken;
    if (tokenPromise) return tokenPromise;
    tokenPromise = (async () => {
      let response, data;
      try {
        response = await transport('https://api.weixin.qq.com/cgi-bin/stable_token', {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(10000),
          body: JSON.stringify({ grant_type: 'client_credential', appid: env.WECHAT_APP_ID, secret: env.WECHAT_APP_SECRET, force_refresh: force })
        });
        if (!response.ok) throw new Error('upstream');
        data = await response.json();
      } catch { throw codeError('暂时无法连接微信凭证服务，请稍后重试'); }
      if (data && data.errcode) throw upstreamError(data.errcode);
      if (!data || typeof data.access_token !== 'string' || !data.access_token) throw codeError('微信返回了无效的接口凭证，请稍后重试');
      accessToken = data.access_token;
      const seconds = Number(data.expires_in);
      expires = Date.now() + Math.max(0, (Number.isFinite(seconds) && seconds > 0 ? seconds : 7200) - 300) * 1000;
      return accessToken;
    })();
    try { return await tokenPromise; } finally { tokenPromise = null; }
  }
  return async (id, requestedVersion) => {
    if (!env.WECHAT_APP_ID || !env.WECHAT_APP_SECRET) throw codeError('小程序码尚未配置，请在小程序 Render 服务设置 WECHAT_APP_ID 和 WECHAT_APP_SECRET', 503);
    if (!/^[1-9][0-9]*$/.test(String(id)) || !Number.isSafeInteger(Number(id))) throw codeError('物品编号无效', 400);
    const version = wechatCodeVersion(env, requestedVersion);
    for (let attempt = 0; attempt < 2; attempt++) {
      const credential = await token(attempt > 0);
      let response;
      try {
        response = await transport('https://api.weixin.qq.com/wxa/getwxacodeunlimit?access_token=' + encodeURIComponent(credential), {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15000),
          body: JSON.stringify({ scene: String(id), page: 'pages/edit/index', env_version: version, check_path: version === 'release', width: 430 })
        });
      } catch { throw codeError('暂时无法连接微信小程序码服务，请稍后重试'); }
      if (!response.ok) throw codeError('微信小程序码服务暂时不可用，请稍后重试');
      const mime = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
      if (['image/png', 'image/jpeg'].includes(mime)) {
        let bytes;
        try { bytes = Buffer.from(await response.arrayBuffer()); } catch { throw codeError('读取小程序码图片失败，请重试'); }
        if (!bytes.length || bytes.length > 1024 * 1024) throw codeError('微信返回的图片无效，请重新生成');
        return 'data:' + mime + ';base64,' + bytes.toString('base64');
      }
      let data;
      try { data = await response.json(); } catch { throw codeError('微信返回了无法识别的结果，请重新生成'); }
      const code = Number(data && data.errcode);
      if (attempt === 0 && [40001, 40014, 42001].includes(code)) {
        accessToken = ''; expires = 0; continue;
      }
      throw upstreamError(code);
    }
  };
}
module.exports.createWechatCode = createWechatCode;
module.exports.wechatCodeVersion = wechatCodeVersion;
