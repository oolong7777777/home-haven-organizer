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
    wechatCode: async () => {codes++;return 'data:image/png;base64,ZmFrZQ==';}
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
  assert.equal((await req('/mini/items/'+item.id+'/code','GET',undefined,at)).status,200);assert.equal(codes,1);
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
