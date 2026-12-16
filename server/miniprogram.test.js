const test = require('node:test');
const assert = require('node:assert/strict');
const { createDatabase } = require('./db-core');
const { createApp } = require('./app');
const { createWechatExchange, createWechatCode } = require('./wechat');

test('native sessions, verified WeChat binding and private room access', async t => {
  const db = createDatabase({DATABASE_PATH:':memory:'}); await db.ready;
  let codes = 0, exchanges = new Set();
  const server = createApp(db,{NODE_ENV:'test'},{
    wechatExchange: async code => {
      if (!['alice','alice-again','alice-conflict','bob','bob-conflict'].includes(code) || exchanges.has(code)) throw Object.assign(new Error('invalid code'),{status:400});
      exchanges.add(code); return {appId:'wx-test',openId:code.startsWith('alice')?'openid-alice':'openid-bob'};
    },
    itemQr: async id => {codes++;return {image:'data:image/png;base64,ZmFrZQ==',type:'qr',content:'https://home-haven-organizer.onrender.com/items/'+id};}
  }).listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();});
  const base='http://127.0.0.1:'+server.address().port+'/api';
  async function req(path,method='GET',data,token,room){
    const response=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(room?{'X-Room-Id':room}:{})},body:data===undefined?undefined:JSON.stringify(data)});
    return {status:response.status,data:await response.json()};
  }
  const password='a secure family password';
  const alice=await req('/mini/auth/register','POST',{username:'alice',password});
  const bob=await req('/mini/auth/register','POST',{username:'bob',password});
  assert.equal(alice.status,201);assert.equal(bob.status,201);
  const at=alice.data.token,bt=bob.data.token,room=alice.data.activeRoom.id;
  assert.match(at,/^[A-Za-z0-9_-]{43}$/);
  assert.equal((await req('/auth/me','GET',undefined,'invalid-token')).status,401);
  assert.notEqual(db.prepare('SELECT token_hash FROM sessions WHERE user_id = ?').get(alice.data.user.id).token_hash,at);
  assert.equal((await req('/auth/me','GET',undefined,at)).data.user.username,'alice');
  assert.equal((await req('/mini/auth/bind','POST',{code:'alice'})).status,401);
  assert.equal((await req('/mini/auth/wechat','POST',{code:'alice'})).data.binding_required,true);
  assert.equal((await req('/mini/auth/bind','POST',{code:'alice-again',open_id:'forged',user_id:bob.data.user.id},at)).status,200);
  const login=await req('/mini/auth/wechat','POST',{code:'alice-conflict'});
  assert.equal(login.data.user.id,alice.data.user.id);assert.ok(login.data.token);
  assert.equal((await req('/mini/auth/bind','POST',{code:'bob'},at)).status,409);
  const boundBob=await req('/mini/auth/bind','POST',{code:'bob-conflict'},bt);
  assert.equal(boundBob.status,200);
  // Browser login retains HttpOnly cookie behavior and never returns a bearer token.
  const browser=await req('/auth/login','POST',{username:'alice',password});
  assert.equal(browser.data.token,undefined);
  const item=(await req('/items','POST',{name:'书',quantity:1},at,room)).data;
  assert.equal((await req('/mini/items/'+item.id+'/quantity','POST',{delta:1},at,room)).data.quantity,2);
  assert.equal((await req('/mini/items/'+item.id+'/quantity','POST',{delta:1},bt,room)).status,403);
  assert.equal((await req('/items/'+item.id+'/details','GET',undefined,bt)).status,404);
  assert.equal((await req('/mini/items/'+item.id+'/code','GET',undefined,bt)).status,404);assert.equal(codes,0);
  const generated=await req('/mini/items/'+item.id+'/code','GET',undefined,at);
  assert.equal(generated.status,200);assert.equal(codes,1);assert.equal(generated.data.type,'qr');
  assert.equal(generated.data.content,'https://home-haven-organizer.onrender.com/items/'+item.id);
  assert.equal((await req('/mini/profile','POST',{display_name:'新的昵称'},at)).data.user.display_name,'新的昵称');
  const invite=(await req('/rooms/'+room+'/invites','POST',{},at)).data.code;
  assert.equal((await req('/rooms/join','POST',{invite_code:invite},bt)).status,200);
  assert.equal((await req('/items/'+item.id+'/details','GET',undefined,bt)).status,200);
  await req('/rooms/'+room+'/members/'+bob.data.user.id,'DELETE',undefined,at);
  assert.equal((await req('/items/'+item.id+'/details','GET',undefined,bt)).status,404);
  await req('/auth/logout','POST',{},login.data.token);
  assert.equal((await req('/auth/me','GET',undefined,login.data.token)).status,401);
  const rotated=await req('/mini/auth/password','POST',{current_password:password,new_password:'another secure family password'},at);
  assert.ok(rotated.data.token);assert.equal((await req('/auth/me','GET',undefined,at)).status,401);
  assert.equal((await req('/auth/me','GET',undefined,rotated.data.token)).status,200);
});

test('WeChat exchange fails closed and only trusts upstream openid',async()=>{
  await assert.rejects(()=>createWechatExchange({})('code'),{status:503});
  const env={WECHAT_APP_ID:'wx-test',WECHAT_APP_SECRET:'server-only-secret'};
  const good=createWechatExchange(env,async url=>{
    assert.equal(url.hostname,'api.weixin.qq.com');assert.equal(url.searchParams.get('js_code'),'one-time-code');
    return {ok:true,json:async()=>({openid:'trusted-openid',session_key:'never-return-this'})};
  });
  assert.deepEqual(await good('one-time-code'),{appId:'wx-test',openId:'trusted-openid'});
  await assert.rejects(()=>good(''),{status:400});
  await assert.rejects(()=>createWechatExchange(env,async()=>({ok:true,json:async()=>({errcode:40029})}))('bad'),{status:400});
  await assert.rejects(()=>createWechatExchange(env,async()=>{throw new Error('secret url must not leak');})('code'),e=>e.status===502&&!e.message.includes('secret'));
});

test('item codes use the configured mini-program environment and cache access tokens',async()=>{
  let tokens=0,images=0;
  const generate=createWechatCode({WECHAT_APP_ID:'wx-test',WECHAT_APP_SECRET:'server-only',WECHAT_CODE_ENV:'trial'},async(url,options)=>{
    if(String(url).includes('stable_token')){tokens++;return {ok:true,json:async()=>({access_token:'private-access-token',expires_in:7200})};}
    const body=JSON.parse(options.body);assert.equal(body.page,'pages/edit/index');assert.equal(body.env_version,'trial');assert.equal(body.check_path,false);images++;
    return {ok:true,headers:{get:()=> 'image/png'},arrayBuffer:async()=>new Uint8Array([137,80,78,71]).buffer};
  });
  assert.match(await generate(1),/^data:image\/png;base64,/);await generate(2);assert.equal(tokens,1);assert.equal(images,2);
});

test('direct WeChat signup is atomic, retry-safe and never replaces existing accounts',async t=>{
  const db=createDatabase({DATABASE_PATH:':memory:'});await db.ready;
  const used=new Set();
  const server=createApp(db,{NODE_ENV:'test'},{
    wechatExchange:async code=>{
      if(typeof code!=='string'||!/^(new|other|existing)-[a-z0-9]+$/.test(code)||used.has(code))throw Object.assign(new Error('invalid code'),{status:400});
      used.add(code);return {appId:'wx-direct',openId:code.split('-')[0]};
    }
  }).listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  t.after(async()=>{await new Promise(resolve=>server.close(resolve));db.close();});
  const base='http://127.0.0.1:'+server.address().port+'/api';
  async function req(path,body,token,room,method='POST'){
    const res=await fetch(base+path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(room?{'X-Room-Id':room}:{})},body:body===undefined?undefined:JSON.stringify(body)});
    return {status:res.status,data:await res.json()};
  }
  const count=table=>db.prepare('SELECT COUNT(*) AS count FROM '+table).get().count;
  assert.equal((await req('/mini/auth/wechat',{code:'forged',create_account:true,open_id:'new'})).status,400);
  assert.equal(count('users'),0);
  assert.equal((await req('/mini/auth/wechat',{code:'new-check'})).data.binding_required,true);
  assert.equal(count('users'),0);
  assert.equal((await req('/mini/auth/wechat',{code:'new-badname',create_account:true,display_name:'x'.repeat(41)})).status,400);
  const results=await Promise.all([
    req('/mini/auth/wechat',{code:'new-one',create_account:true,display_name:'小安'}),
    req('/mini/auth/wechat',{code:'new-two',create_account:true,display_name:'小安'})
  ]);
  for(const r of results){assert.equal(r.status,200);assert.ok(r.data.token);assert.equal(r.data.user.has_password,false);}
  assert.equal(results[0].data.user.id,results[1].data.user.id);
  assert.equal(count('users'),1);assert.equal(count('households'),1);assert.equal(count('memberships'),1);assert.equal(count('categories'),6);assert.equal(count('wechat_accounts'),1);
  const account=results[0].data,token=account.token,room=account.activeRoom.id;
  assert.equal((await req('/mini/auth/wechat',{code:'new-three'})).data.user.id,account.user.id);
  const saved=(await req('/items',{name:'奶粉',quantity:1},token,room)).data;
  assert.equal((await req('/mini/items/'+saved.id+'/quantity',{delta:1,expected_quantity:1},token,room)).data.quantity,2);
  assert.equal((await req('/mini/items/'+saved.id+'/quantity',{delta:-1,expected_quantity:1},token,room)).status,409);
  assert.equal((await req('/mini/items/'+saved.id+'/quantity',{delta:-1,expected_quantity:-1},token,room)).status,400);
  const details=await req('/items/'+saved.id+'/details',undefined,token,undefined,'GET');assert.equal(details.data.item.quantity,2);
  const password='a secure new website password';
  assert.equal((await req('/mini/auth/password',{new_password:password,code:'other-password'},token)).status,403);
  const setPassword=await req('/mini/auth/password',{new_password:password,code:'new-password'},token);
  assert.equal(setPassword.status,200);assert.equal(setPassword.data.user.has_password,true);
  assert.equal((await req('/mini/auth/login',{username:account.user.username,password})).data.user.id,account.user.id);
  const existing=(await req('/mini/auth/register',{username:'legacy',password})).data;
  await req('/mini/auth/bind',{code:'existing-bind'},existing.token);
  const signedIn=await req('/mini/auth/wechat',{code:'existing-create',create_account:true});
  assert.equal(signedIn.data.user.id,existing.user.id);assert.equal(count('users'),2);
});

test('code generation honors the caller environment and refreshes an expired token once',async()=>{
  let tokens=0,images=0;
  const generate=createWechatCode({WECHAT_APP_ID:'wx-test',WECHAT_APP_SECRET:'private',WECHAT_CODE_ENV:'develop'},async(url,options)=>{
    if(String(url).includes('stable_token')){
      tokens++;assert.equal(JSON.parse(options.body).force_refresh,tokens>1);
      return {ok:true,json:async()=>({access_token:'private-'+tokens,expires_in:7200})};
    }
    const body=JSON.parse(options.body);assert.equal(body.env_version,'release');assert.equal(body.check_path,true);
    images++;
    if(images===1)return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({errcode:42001,errmsg:'DO-NOT-LEAK'})};
    return {ok:true,headers:{get:()=> 'image/png; charset=binary'},arrayBuffer:async()=>new Uint8Array([137,80,78,71]).buffer};
  });
  assert.match(await generate(7,'release'),/^data:image\/png;base64,/);
  assert.equal(tokens,2);assert.equal(images,2);
  await assert.rejects(()=>generate(7,'invalid'),{status:400});
});
test('code generation reports actionable errors without exposing upstream messages or credentials',async()=>{
  const generate=createWechatCode({WECHAT_APP_ID:'wx-test',WECHAT_APP_SECRET:'secret'},async()=>({ok:true,json:async()=>({errcode:40164,errmsg:'secret raw upstream detail'})}));
  await assert.rejects(()=>generate(7,'trial'),e=>e.code==='WECHAT_CODE_ERROR'&&e.wechatCode===40164&&e.message.includes('白名单')&&!e.message.includes('secret'));
  await assert.rejects(()=>createWechatCode({})(7),e=>e.status===503&&e.code==='WECHAT_CODE_ERROR');
});
test('code generation rejects repeated token errors instead of retrying indefinitely',async()=>{
  let calls=0;
  const generate=createWechatCode({WECHAT_APP_ID:'wx-test',WECHAT_APP_SECRET:'secret'},async url=>{
    if(String(url).includes('stable_token'))return {ok:true,json:async()=>({access_token:'token',expires_in:7200})};
    calls++;return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({errcode:40001})};
  });
  await assert.rejects(()=>generate(7,'trial'),{code:'WECHAT_CODE_ERROR'});assert.equal(calls,2);
});

test('unverified personal entity error 85412 explains certification instead of version uploads',async()=>{
  const generate=createWechatCode({WECHAT_APP_ID:'wx-test',WECHAT_APP_SECRET:'private-secret'},async url=>{
    if(String(url).includes('stable_token'))return {ok:true,json:async()=>({access_token:'private-token',expires_in:7200})};
    return {ok:true,headers:{get:()=> 'application/json'},json:async()=>({errcode:85412,errmsg:'personal entity not verified: private-upstream-detail'})};
  });
  await assert.rejects(()=>generate(7,'trial'),e=>
    e.code==='WECHAT_CODE_ERROR'&&e.wechatCode===85412&&e.message.includes('微信认证')&&
    !e.message.includes('private-upstream-detail')&&!e.message.includes('private-secret')&&!e.message.includes('private-token')
  );
});

test('ordinary item QR is rendered without any WeChat configuration',async()=>{
  const {createItemQr,itemUrl}=require('./item-qr');
  let encoded,options;
  const fake=createItemQr({},async(content,settings)=>{encoded=content;options=settings;return 'data:image/png;base64,AA==';});
  const result=await fake(17);
  assert.equal(encoded,'https://home-haven-organizer.onrender.com/items/17');
  assert.equal(result.content,encoded);assert.equal(result.type,'qr');assert.equal(options.margin,4);
  assert.equal(itemUrl(18,{ITEM_QR_WEB_ORIGIN:'https://example.com'}),'https://example.com/items/18');
  assert.throws(()=>itemUrl(0,{}));assert.throws(()=>itemUrl(1,{ITEM_QR_WEB_ORIGIN:'http://example.com'}));
  const real=await createItemQr({})(19);
  assert.match(real.image,/^data:image\/png;base64,/);
  const bytes=Buffer.from(real.image.split(',')[1],'base64');
  assert.equal(bytes.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
});
