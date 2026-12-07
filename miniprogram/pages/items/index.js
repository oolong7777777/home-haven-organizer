const api = require('../../utils/api');
const inventory = require('../../utils/inventory');
Page({
  data: { items: [], rooms: [], roomName: '', roomId:'', q: '', alertFilter:'all', counts:{empty:0,soon:0,expired:0},
    loading:false, loaded:false, error:'', orderBusy:false, dragId:null, dropId:null, dragX:0,dragY:0,dragWidth:0,dragImage:'',dragName:'' },
  onLoad() { this.generation=0;this.allItems=[];this.roomItems=[];this.scrollTop=0; },
  onShow() { this.load(); },
  onHide() { clearTimeout(this.searchTimer); this.dragCancel(); this.generation++; },
  onUnload() { clearTimeout(this.searchTimer); this.dragCancel(); this.generation++; },
  onPageScroll(e) {
    const delta=e.scrollTop-this.scrollTop;this.scrollTop=e.scrollTop;
    if(this.drag&&this.drag.active){
      this.drag.rects.forEach(r=>{r.top-=delta;r.bottom-=delta;});
      this.updateDrag();
    }
  },
  async load() {
    if(!api.guard())return;
    const generation=++this.generation,q=this.data.q;this.dragCancel();
    this.setData({loading:true,error:''});
    try{
      const account=await api.refresh();
      if(generation!==this.generation)return;
      const room=account.rooms.find(r=>r.id===wx.getStorageSync('haven_room'));
      if(!room){wx.switchTab({url:'/pages/account/index'});return;}
      const result=await Promise.all([api.request('/items','GET',undefined,room.id),api.request('/locations','GET',undefined,room.id),q.trim()?api.request('/items?q='+encodeURIComponent(q),'GET',undefined,room.id):Promise.resolve(null)]);
      if(generation!==this.generation)return;
      this.roomItems=result[0];
      const rows=result[2]||result[0],paths=new Map(api.locationPaths(result[1]).map(r=>[r.id,r.label]));
      const images=new Map((this.allItems||[]).map(i=>[i.id,{url:i.photo_url,image:i.image}]));
      this.allItems=rows.map(i=>({...i,...api.expiry(i.expires_on),locationLabel:paths.get(i.location_id)||'未指定位置',image:images.get(i.id)&&images.get(i.id).url===i.photo_url?images.get(i.id).image:''}));
      this.setData({rooms:account.rooms,roomId:room.id,roomName:room.name,loaded:true,loading:false});
      this.renderItems();
      const pending=getApp().globalData.pendingItem;
      if(pending){getApp().globalData.pendingItem=null;wx.navigateTo({url:'/pages/edit/index?id='+pending});return;}
      for(let offset=0;offset<this.allItems.length;offset+=4){
        if(generation!==this.generation)return;
        await Promise.all(this.allItems.slice(offset,offset+4).map(async item=>{
          if(!item.photo_url||item.image)return;
          const image=await api.photo(item.photo_url);
          if(generation!==this.generation)return;
          const current=this.allItems.find(i=>i.id===item.id);if(current)current.image=image;
          const index=this.data.items.findIndex(i=>i.id===item.id);
          if(index>=0)this.setData({['items['+index+'].image']:image});
        }));
      }
    }catch(e){if(generation===this.generation)this.setData({error:e.message});}
    finally{if(generation===this.generation)this.setData({loading:false});}
  },
  renderItems() {
    this.setData({items:this.allItems.filter(i=>inventory.matchesAlert(i,this.data.alertFilter)),counts:inventory.counts(this.roomItems,api.expiry)});
  },
  filter(e) {
    if(this.drag||this.data.orderBusy)return;
    const filter=e.currentTarget.dataset.filter;
    this.setData({alertFilter:this.data.alertFilter===filter?'all':filter});this.renderItems();
  },
  search(e) {
    if(this.data.orderBusy)return;
    this.dragCancel();this.setData({q:e.detail.value});clearTimeout(this.searchTimer);
    this.generation++;this.searchTimer=setTimeout(()=>this.load(),350);
  },
  async room(e) {
    if(this.quantityBusy||this.data.orderBusy)return;
    this.dragCancel();this.generation++;
    const room=this.data.rooms[Number(e.detail.value)];
    try{
      getApp().accept(await api.request('/rooms/switch','POST',{room_id:room.id}));
      wx.setStorageSync('haven_room',room.id);this.allItems=[];this.roomItems=[];
      this.setData({items:[],q:'',alertFilter:'all',counts:{empty:0,soon:0,expired:0}});this.load();
    }catch(e){api.error(e);}
  },
  ignoreTap(){},
  open(e) {if(!this.drag&&!this.data.orderBusy)wx.navigateTo({url:'/pages/edit/index?id='+e.currentTarget.dataset.id});},
  add() {if(!this.drag&&!this.data.orderBusy)wx.navigateTo({url:'/pages/edit/index'});},
  async quantity(e) {
    if(this.quantityBusy||this.drag||this.data.orderBusy||this.data.loading)return;
    const id=Number(e.currentTarget.dataset.id),delta=Number(e.currentTarget.dataset.delta),item=this.allItems.find(i=>i.id===id);
    if(!item||![1,-1].includes(delta)||item.quantity+delta<0)return;
    const room=this.data.roomId;this.quantityBusy=true;
    try{
      const confirm=await new Promise((resolve,reject)=>wx.showModal({
        title:'确认'+(delta>0?'增加':'减少')+'数量',
        content:item.name+'：由 '+item.quantity+' '+item.unit+' 改为 '+(item.quantity+delta)+' '+item.unit+(item.quantity+delta===0?'。该物品将标记为耗尽，记录会保留。':'。'),
        confirmText:'确认修改',success:resolve,fail:()=>reject(new Error('未能打开确认提示，请重试'))
      }));
      if(!confirm.confirm)return;
      const saved=await api.request('/items/'+id+'/quantity','PATCH',{delta,expected_quantity:item.quantity},room);
      if(room!==this.data.roomId)return;
      this.allItems=this.allItems.map(i=>i.id===id?{...i,quantity:saved.quantity}:i);
      this.roomItems=this.roomItems.map(i=>i.id===id?{...i,quantity:saved.quantity}:i);
      this.renderItems();wx.showToast({title:'数量已更新'});
    }catch(e){api.error(e);this.load();}finally{this.quantityBusy=false;}
  },
  menu(e) {
    if(this.drag||this.data.orderBusy||this.data.loading)return;
    const id=e.currentTarget.dataset.id,room=this.data.roomId;
    wx.showActionSheet({itemList:['编辑物品 / 小程序码','移到最前','移到最后','删除物品'],success:async r=>{
      if(!r.tapIndex)return this.open({currentTarget:{dataset:{id}}});
      this.setData({orderBusy:true});
      try{
        if(r.tapIndex===3){
          const confirm=await new Promise(resolve=>wx.showModal({title:'删除物品？',content:'删除后无法恢复',success:resolve}));
          if(!confirm.confirm)return;
          await api.request('/items/'+id,'DELETE',undefined,room);
        }else await api.request('/items/'+id+'/order','PATCH',{edge:r.tapIndex===1?'first':'last'},room);
        await this.load();
      }catch(e){api.error(e);}finally{this.setData({orderBusy:false});}
    }});
  },
  dragStart(e) {
    if(this.data.loading||this.data.orderBusy||this.quantityBusy||this.data.q.trim()||this.data.alertFilter!=='all')return;
    const id=Number(e.currentTarget.dataset.id),index=this.data.items.findIndex(i=>i.id===id);
    const touch=e.touches&&e.touches[0];if(index<0||!touch)return;
    const state={id,index,room:this.data.roomId,point:{x:touch.clientX,y:touch.clientY},active:false,generation:this.generation};
    this.drag=state;
    this.createSelectorQuery().selectAll('.card').boundingClientRect(rects=>{
      if(this.drag!==state||state.generation!==this.generation||!rects[index])return;
      state.rects=rects;state.active=true;state.anchor={x:state.point.x-rects[index].left,y:state.point.y-rects[index].top};
      const item=this.data.items[index],info=typeof wx.getWindowInfo==='function'?wx.getWindowInfo():wx.getSystemInfoSync();
      state.windowHeight=info.windowHeight;
      this.setData({dragId:id,dropId:id,dragWidth:rects[index].width,dragImage:item.image,dragName:item.name});
      this.updateDrag();
      if(wx.vibrateShort)wx.vibrateShort({type:'light'});
      this.dragTimer=setInterval(()=>this.autoScroll(),60);
    }).exec();
  },
  dragMove(e) {
    if(!this.drag)return;
    const touch=e.touches&&e.touches[0];if(!touch)return;
    this.drag.point={x:touch.clientX,y:touch.clientY};
    if(this.drag.active)this.updateDrag();
  },
  updateDrag() {
    const state=this.drag;if(!state||!state.active)return;
    const index=inventory.nearest(state.rects,state.point);
    state.targetId=this.data.items[index]&&this.data.items[index].id;
    this.setData({dropId:state.targetId,dragX:state.point.x-state.anchor.x,dragY:state.point.y-state.anchor.y});
  },
  autoScroll() {
    const state=this.drag;if(!state||!state.active)return;
    const step=state.point.y<100?-24:state.point.y>state.windowHeight-100?24:0;
    if(step)wx.pageScrollTo({scrollTop:Math.max(0,this.scrollTop+step),duration:0});
  },
  async dragEnd() {
    const state=this.drag;
    this.dragCancel();
    if(!state||!state.active||state.room!==this.data.roomId||state.generation!==this.generation)return;
    const body=inventory.placement(this.data.items,state.id,state.targetId);if(!body)return;
    this.setData({orderBusy:true});
    try{
      await api.request('/items/'+state.id+'/order','PATCH',body,state.room);
      await this.load();wx.showToast({title:'顺序已保存'});
    }catch(e){api.error(e);await this.load();}finally{this.setData({orderBusy:false});}
  },
  dragCancel() {
    clearInterval(this.dragTimer);this.dragTimer=null;this.drag=null;
    if(this.data.dragId!==null)this.setData({dragId:null,dropId:null});
  },
  scan() {
    wx.scanCode({ onlyFromCamera: false, success: result => {
      const path = result.path || '', raw = result.result || '';
      let id = /(?:[?&](?:item|id|scene)=)([1-9][0-9]*)(?:&|$)/.exec(path)?.[1];
      const { apiOrigin, webOrigin } = require('../../config');
      for (const origin of [apiOrigin, webOrigin].filter(Boolean)) {
        const prefix = origin + '/items/';
        if (!id && raw.startsWith(prefix)) id = /^([1-9][0-9]*)(?:[?#].*)?$/.exec(raw.slice(prefix.length))?.[1];
      }
      if (!id) return api.error(new Error('请扫描本应用生成的物品码'));
      wx.navigateTo({ url: '/pages/edit/index?id=' + id });
    }, fail: err => { if (!/cancel/.test(err.errMsg || '')) api.error(new Error('无法识别，请重试')); } });
  }
});
