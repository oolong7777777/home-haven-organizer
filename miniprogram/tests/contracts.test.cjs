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
  let app;new Function('App','wx','require',source('app.js'))(c=>app=c,wx,()=>require('../utils/item-code'));
  app.accept({token:'test-token',rooms:[{id:'room-a'},{id:'room-b'}],activeRoom:{id:'room-b'}});
  assert.equal(storage.get('haven_room'),'room-a');
  app.accept({rooms:[{id:'room-c'}],activeRoom:{id:'room-c'}});assert.equal(storage.get('haven_room'),'room-c');
});
test('scanner parses existing website QR and native code scene',()=>{
  let page,target,result={result:'https://home-haven-organizer.onrender.com/items/17'};
  const wx={scanCode:o=>o.success(result),navigateTo:o=>target=o.url};
  new Function('require','Page','wx',source('pages/items/index.js'))(p=>p.includes('item-code')?require('../utils/item-code'):p.includes('config')?{apiOrigin:'https://home-haven-wechat.onrender.com',webOrigin:'https://home-haven-organizer.onrender.com'}:{error(e){throw e;}},c=>page=c,wx);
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

function pageFrom(file,api,wx){
  let page;
  new Function('require','Page','wx','getApp',source(file))(
    p=>p.includes('item-code')?require('../utils/item-code'):p.includes('inventory')?require('../utils/inventory'):api,
    value=>page=value,wx,()=>({globalData:{}})
  );
  page.setData=function(patch){Object.assign(this.data,patch);};
  return page;
}
test('stock alerts include zero quantity and expiry boundaries independently',()=>{
  const inventory=require('../utils/inventory'),apiModule={exports:{}};
  new Function('require','module',source('utils/api.js'))(()=>({apiOrigin:'https://example.com'}),apiModule);
  const expiry=apiModule.exports.expiry;
  const today=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  const plus=days=>new Date(Date.parse(today+'T00:00:00Z')+days*86400000).toISOString().slice(0,10);
  const rows=[{id:1,quantity:0,expires_on:null},{id:2,quantity:1,expires_on:today},{id:3,quantity:2,expires_on:plus(30)},{id:4,quantity:0,expires_on:plus(-1)},{id:5,quantity:1,expires_on:plus(31)}];
  assert.deepEqual(inventory.counts(rows,expiry),{empty:2,soon:2,expired:1});
  const decorated=rows.map(i=>({...i,...expiry(i.expires_on)}));
  assert.deepEqual(decorated.filter(i=>inventory.matchesAlert(i,'expired')).map(i=>i.id),[4]);
  assert.deepEqual(inventory.placement(rows,1,4),{after_id:4});assert.deepEqual(inventory.placement(rows,4,1),{before_id:1});assert.equal(inventory.placement(rows,1,1),null);
});
test('quantity changes require confirmation and send the original quantity',async()=>{
  let confirmed=false,calls=0,body,scope,message;
  const api={request:async(path,method,data,room)=>{calls++;body=data;scope=room;return {quantity:0};},expiry:()=>({expiryTone:'permanent'}),error(e){throw e;}};
  const wx={showModal:o=>{message=o.content;o.success({confirm:confirmed});},showToast(){}};
  const page=pageFrom('pages/items/index.js',api,wx);page.onLoad();
  page.setData({roomId:'room-a'});page.allItems=[{id:7,name:'奶粉',quantity:1,unit:'罐'}];page.roomItems=page.allItems.slice();
  const event={currentTarget:{dataset:{id:7,delta:-1}}};
  await page.quantity(event);assert.equal(calls,0);assert.equal(page.allItems[0].quantity,1);
  confirmed=true;await page.quantity(event);
  assert.equal(calls,1);assert.deepEqual(body,{delta:-1,expected_quantity:1});assert.equal(scope,'room-a');
  assert.match(message,/耗尽/);assert.equal(page.data.counts.empty,1);assert.equal(page.allItems[0].quantity,0);
});
test('saving an item returns to Items only on success and retains failed drafts',async()=>{
  let fail=false,switches=0;
  const api={request:async()=>{if(fail)throw new Error('offline');return {id:7};},error(e){throw e;}};
  const wx={switchTab:o=>{assert.equal(o.url,'/pages/items/index');switches++;o.success();},showToast(){}};
  const page=pageFrom('pages/edit/index.js',api,wx);page.setData({roomId:'room-a'});page.data.draft.name='鼠标';
  await page.save();assert.equal(switches,1);
  fail=true;page.data.draft.name='鼠标新版';await page.save();
  assert.equal(switches,1);assert.equal(page.data.draft.name,'鼠标新版');assert.equal(page.data.error,'offline');
});
test('drag cancellation does not persist and a completed drop sends one scoped move',async()=>{
  let calls=0,placement,room;
  const api={request:async(path,method,body,scope)=>{calls++;placement=body;room=scope;},error(e){throw e;}};
  const page=pageFrom('pages/items/index.js',api,{showToast(){}});page.onLoad();page.load=async()=>{};
  page.setData({roomId:'room-a',items:[{id:1},{id:2},{id:3}]});
  page.drag={active:true,id:1,targetId:3,room:'room-a',generation:page.generation};
  page.dragCancel();await page.dragEnd();assert.equal(calls,0);
  page.drag={active:true,id:1,targetId:3,room:'room-a',generation:page.generation};
  await page.dragEnd();assert.equal(calls,1);assert.deepEqual(placement,{after_id:3});assert.equal(room,'room-a');
});
test('first WeChat login chooses direct signup or existing account without auto creating',async()=>{
  const requests=[];let switched=0,accepted;
  const api={wechatCode:async()=>'fresh-code',request:async(path,method,body)=>{requests.push(body);return body.create_account?{user:{id:'new'},rooms:[],token:'new-token'}:{binding_required:true};}};
  let page;
  new Function('require','Page','wx','getApp',source('pages/login/index.js'))(()=>api,p=>page=p,{switchTab:()=>switched++},()=>({accept:value=>{accepted=value;}}));
  page.setData=function(patch){Object.assign(this.data,patch);};page.data.agree=true;
  await page.wechat();assert.equal(page.data.needsChoice,true);assert.equal(requests[0].create_account,undefined);assert.equal(switched,0);
  page.linkAccount();assert.equal(page.data.binding,true);assert.equal(page.data.showAccount,true);
  await page.createWechat();assert.equal(requests[1].create_account,true);assert.equal(accepted.user.id,'new');assert.equal(switched,1);
});

test('item code parser supports encoded scenes and rejects foreign or malformed links',()=>{
  const codes=require('../utils/item-code');
  assert.equal(codes.fromQuery({scene:'id%3D123'}),'123');
  assert.equal(codes.fromQuery({scene:'item%253D124'}),'124');
  assert.equal(codes.fromQuery({scene:'%zz'}),null);
  assert.equal(codes.fromQuery({scene:'9007199254740992'}),null);
  assert.equal(codes.fromScan({path:'pages/edit/index?scene=id%3D125'},[]),'125');
  assert.equal(codes.fromScan({path:'pages/unrelated/index?scene=125'},[]),null);
  assert.equal(codes.fromScan({result:'https://trusted.example.evil/items/1'},['https://trusted.example']),null);
});
test('cold and warm code entries are consumed without reopening after save',()=>{
  const codes=require('../utils/item-code'),appState={globalData:{pendingItem:null}};
  const wx={getStorageSync:()=> 'valid-token'};
  let app,page,loads=0;
  new Function('App','wx','require',source('app.js'))(value=>app=value,wx,()=>codes);
  app.onLaunch({query:{scene:'17'}});assert.equal(app.globalData.pendingItem,'17');
  new Function('require','Page','wx','getApp',source('pages/edit/index.js'))(p=>p.includes('item-code')?codes:{},value=>page=value,wx,()=>app);
  page.setData=function(patch){Object.assign(this.data,patch);};page.load=()=>loads++;
  page.onLoad({scene:'17'});page.onShow();
  assert.equal(app.globalData.pendingItem,null);assert.equal(loads,1);
  app.onShow({scene:1047,query:{scene:'id%3D18'}});page.onShow();
  assert.equal(page.id,'18');assert.equal(app.globalData.pendingItem,null);assert.equal(loads,2);
});
test('expired item sessions preserve the scanned item through login',async()=>{
  const app={globalData:{pendingItem:null}};
  const api={guard:()=>true,request:async()=>{throw Object.assign(new Error('expired'),{status:401});}};
  let page;
  new Function('require','Page','wx','getApp',source('pages/edit/index.js'))(p=>p.includes('item-code')?require('../utils/item-code'):api,value=>page=value,{getStorageSync:()=> 'expired-token'},()=>app);
  page.setData=function(patch){Object.assign(this.data,patch);};page.id='23';
  await page.load();assert.equal(app.globalData.pendingItem,'23');assert.equal(page.data.error,'expired');
});
test('code image uses the current mini-program environment and a local file for display and save',async()=>{
  let path,requested,saved,content;
  const api={request:async url=>{requested=url;return {image:'data:image/png;base64,AA=='};},error(e){throw e;}};
  const wx={env:{USER_DATA_PATH:'/user'},getAccountInfoSync:()=>({miniProgram:{envVersion:'trial'}}),
    getFileSystemManager:()=>({writeFileSync:(file,bytes,encoding)=>{path=file;content=bytes;assert.equal(encoding,'base64');},unlinkSync(){}}),
    saveImageToPhotosAlbum:o=>{saved=o.filePath;o.success();},showToast(){}};
  const page=pageFrom('pages/edit/index.js',api,wx);page.id='7';
  await page.code();assert.equal(requested,'/mini/items/7/code?env=trial');
  assert.equal(page.data.code,path);assert.equal(content,'AA==');assert.equal(page.data.codeVersion,'trial');
  await page.saveCode();assert.equal(saved,path);
});
test('scan login resumes item access before loading any default room',async()=>{
  const app={globalData:{pendingItem:'29'}},api={guard:()=>true,refresh:async()=>{throw new Error('Should not require a default room');}};
  let page,target;
  new Function('require','Page','wx','getApp',source('pages/items/index.js'))(p=>p.includes('item-code')?require('../utils/item-code'):p.includes('inventory')?require('../utils/inventory'):api,value=>page=value,{navigateTo:o=>target=o.url},()=>app);
  page.setData=function(patch){Object.assign(this.data,patch);};page.onLoad();
  await page.load();assert.equal(target,'/pages/edit/index?id=29');assert.equal(app.globalData.pendingItem,null);
});

test('late detail responses cannot overwrite a later scanned item',async()=>{
  let resolveFirst;
  const item=id=>({item:{id,name:'item-'+id,quantity:1,unit:'个'},room:{id:'room-a'},locations:[],categories:[]});
  const api={guard:()=>true,locationPaths:()=>[],request:path=>path.includes('/1/')?new Promise(resolve=>resolveFirst=resolve):Promise.resolve(item(2))};
  const page=pageFrom('pages/edit/index.js',api,{getStorageSync:()=> 'token'});
  page.id='1';const first=page.load();page.id='2';await page.load();
  resolveFirst(item(1));await first;assert.equal(page.data.id,2);assert.equal(page.data.draft.name,'item-2');
});
