// Decode locally and export JPEG to match the existing backend's size and format contract.
async function choose(page) {
  const media = await new Promise((resolve, reject) => wx.chooseMedia({
    count: 1, mediaType: ['image'], sourceType: ['album', 'camera'], sizeType: ['compressed'],
    success: resolve, fail: e => reject(new Error(/cancel/.test(e.errMsg || '') ? '已取消选择' : '无法读取照片，请检查权限'))
  }));
  const path = media.tempFiles[0].tempFilePath;
  const info = await new Promise((resolve, reject) => wx.getImageInfo({ src: path, success: resolve, fail: () => reject(new Error('无法读取图片')) }));
  const canvas = await new Promise(resolve => page.createSelectorQuery().select('#photoCanvas').fields({node:true,size:true}).exec(r => resolve(r[0].node)));
  const image = canvas.createImage();
  await new Promise((resolve, reject) => { image.onload = resolve; image.onerror = () => reject(new Error('图片格式暂不支持')); image.src = path; });
  let longest = 1000;
  for (let attempt = 0; attempt < 5; attempt++) {
    const scale = Math.min(1, longest / Math.max(info.width, info.height));
    canvas.width = Math.max(1, Math.round(info.width * scale)); canvas.height = Math.max(1, Math.round(info.height * scale));
    const ctx = canvas.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(image,0,0,canvas.width,canvas.height);
    const output = await new Promise((resolve, reject) => wx.canvasToTempFilePath({ canvas, fileType:'jpg',quality:0.78-attempt*0.08,success:resolve,fail:()=>reject(new Error('照片压缩失败')) },page));
    const data = wx.getFileSystemManager().readFileSync(output.tempFilePath);
    if (data.byteLength <= 250 * 1024) return 'data:image/jpeg;base64,' + wx.arrayBufferToBase64(data);
    longest = Math.round(longest * 0.75);
  }
  throw new Error('照片过大，请选择较小的照片');
}
module.exports = { choose };
