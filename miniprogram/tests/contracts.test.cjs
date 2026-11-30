const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const root=path.resolve(__dirname,'..');
function source(file){return fs.readFileSync(path.join(root,file),'utf8');}
test('native requests retain room scope, auth and supported HTTP methods',async()=>{
  const storage=new Map([['haven_token','test-token'],['haven_room','room-a']]),calls=[];
  const wx={getStorageSync:k=>storage.get(k)||'',request:o=>{calls.push(o);o.success({statusCode:200,data:{}});}};
  const module={exports:{}};
  new Function('require','module','wx','getApp',source('utils/api.js'))(()=>({apiOrigin:'https://example.com'}),module,wx,()=>({}));
  const api=module.exports;
  await api.request('/items/23/quantity','PATCH',{delta:1});
  assert.equal(calls[0].method,'POST');assert.equal(calls[0].url,'https://example.com/api/mini/items/23/quantity');
  assert.equal(calls[0].header.Authorization,'Bearer test-token');
  await api.request('/auth/profile','PATCH',{display_name:'昵称'});
  assert.equal(calls[1].url,'https://example.com/api/mini/profile');
  await api.request('/rooms/abc','PATCH',{name:'房间'});
  assert.equal(calls[2].url,'https://example.com/api/mini/rooms/abc');
  await api.request('/items/3','PUT',{name:'书'},'room-b');
  assert.equal(calls[3].header['X-Room-Id'],'room-b');
  assert.equal(api.locationPaths([{id:1,name:'家'},{id:2,name:'客厅',parent_id:1},{id:3,name:'抽屉',parent_id:2}])[2].label,'家 › 客厅 › 抽屉');
  assert.equal(api.expiry(null).expiryTone,'permanent');assert.equal(api.expiry('2000-01-01').expiryTone,'expired');
});
test('accepting profile updates retains room and handles lost membership',()=>{
  const storage=new Map([['haven_room','room-a']]);
  const wx={getStorageSync:k=>storage.get(k),setStorageSync:(k,v)=>storage.set(k,v),removeStorageSync:k=>storage.delete(k)};
  let app;new Function('App','wx',source('app.js'))(c=>app=c,wx);
  app.accept({token:'test-token',rooms:[{id:'room-a'},{id:'room-b'}],activeRoom:{id:'room-b'}});
  assert.equal(storage.get('haven_room'),'room-a');
  app.accept({rooms:[{id:'room-c'}],activeRoom:{id:'room-c'}});assert.equal(storage.get('haven_room'),'room-c');
});
test('scanner parses existing website QR and native code scene',()=>{
  let page,target,result={result:'https://home-haven-organizer.onrender.com/items/17'};
  const wx={scanCode:o=>o.success(result),navigateTo:o=>target=o.url};
  new Function('require','Page','wx',source('pages/items/index.js'))(p=>p.includes('config')?{apiOrigin:'https://home-haven-wechat.onrender.com',webOrigin:'https://home-haven-organizer.onrender.com'}:{error(e){throw e;}},c=>page=c,wx);
  page.scan();assert.equal(target,'/pages/edit/index?id=17');
  result={result:'https://home-haven-wechat.onrender.com/items/19'};page.scan();assert.equal(target,'/pages/edit/index?id=19');
  result={path:'pages/edit/index?scene=28'};page.scan();assert.equal(target,'/pages/edit/index?id=28');
  result={result:'https://untrusted.example/items/17'};assert.throws(()=>page.scan());
});
test('every configured page has native source files',()=>{
  const config=JSON.parse(source('app.json'));
  for(const page of config.pages)for(const extension of ['.js','.json','.wxml','.wxss'])assert.ok(fs.existsSync(path.join(root,page+extension)),page+extension);
  for(const page of config.pages)assert.doesNotThrow(()=>JSON.parse(source(page+'.json')));
  for(const tab of config.tabBar.list)assert.ok(config.pages.includes(tab.pagePath));
});
