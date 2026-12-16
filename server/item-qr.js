const QRCode = require('qrcode');
const DEFAULT_WEB_ORIGIN = 'https://home-haven-organizer.onrender.com';
function itemUrl(id, env = process.env) {
  if (!/^[1-9][0-9]*$/.test(String(id)) || !Number.isSafeInteger(Number(id))) throw Object.assign(new Error('物品编号无效'), {status:400});
  const configured = env.ITEM_QR_WEB_ORIGIN || DEFAULT_WEB_ORIGIN;
  let origin;
  try {
    const value = new URL(configured);
    if (value.protocol !== 'https:' || value.username || value.password || value.search || value.hash || value.pathname !== '/') throw new Error('invalid');
    origin = value.origin;
  } catch { throw Object.assign(new Error('物品二维码网址配置无效'), {status:503,code:'ITEM_QR_ERROR'}); }
  return origin + '/items/' + String(id);
}
function createItemQr(env = process.env, encode = QRCode.toDataURL) {
  return async id => {
    const content = itemUrl(id, env);
    try {
      const image = await encode(content, {type:'image/png',width:430,margin:4,errorCorrectionLevel:'M'});
      return {image,content,type:'qr'};
    } catch { throw Object.assign(new Error('二维码生成失败，请稍后重试'), {status:502,code:'ITEM_QR_ERROR'}); }
  };
}
module.exports = {itemUrl,createItemQr};
