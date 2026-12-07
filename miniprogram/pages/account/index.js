const api=require('../../utils/api');
Page({
  data:{account:null,nickname:'',members:[],managed:null,busy:false,error:''},
  onShow(){this.load();},
  async load(){
    if(!api.guard())return;
    try{const account=await api.refresh();this.setData({account,nickname:account.user.display_name,error:''});if(this.data.managed){const room=account.rooms.find(r=>r.id===this.data.managed.id);if(room)await this.manageRoom(room);else this.setData({managed:null,members:[]});}}
    catch(e){this.setData({error:e.message});}
  },
  nickname(e){this.setData({nickname:e.detail.value});},
  async profile(){await this.run(async()=>{getApp().accept(await api.request('/auth/profile','PATCH',{display_name:this.data.nickname.trim()}));await this.load();wx.showToast({title:'昵称已更新'});});},
  async run(action){if(this.data.busy)return;this.setData({busy:true,error:''});try{await action();}catch(e){this.setData({error:e.message});}finally{this.setData({busy:false});}},
  async create(e){await this.run(async()=>{const account=await api.request('/rooms','POST',{name:e.detail.value.name});getApp().accept(account);wx.setStorageSync('haven_room',account.activeRoom.id);await this.load();});},
  async join(e){await this.run(async()=>{const account=await api.request('/rooms/join','POST',{invite_code:e.detail.value.invite_code});getApp().accept(account);wx.setStorageSync('haven_room',account.activeRoom.id);await this.load();});},
  async select(e){await this.run(async()=>{const account=await api.request('/rooms/switch','POST',{room_id:e.currentTarget.dataset.id});getApp().accept(account);wx.setStorageSync('haven_room',account.activeRoom.id);wx.switchTab({url:'/pages/items/index'});});},
  async manage(e){await this.run(()=>this.manageRoom(this.data.account.rooms.find(r=>r.id===e.currentTarget.dataset.id)));},
  async manageRoom(room){const members=await api.request('/rooms/'+room.id+'/members');this.setData({managed:room,members});},
  async invite(){await this.run(async()=>{const result=await api.request('/rooms/'+this.data.managed.id+'/invites','POST',{});await new Promise((resolve,reject)=>wx.setClipboardData({data:result.code,success:resolve,fail:reject}));wx.showModal({title:'邀请码已复制',content:'7 天内有效，仅可使用一次。请分享给需要共同管理这个房间的人。',showCancel:false});});},
  rename(){
    wx.showModal({title:'修改房间名称',editable:true,placeholderText:this.data.managed.name,success:r=>{if(r.confirm&&r.content.trim())this.run(async()=>{await api.request('/rooms/'+this.data.managed.id,'PATCH',{name:r.content.trim()});await this.load();});}});
  },
  remove(e){
    const id=e.currentTarget.dataset.id;
    wx.showModal({title:'移除该成员？',content:'此成员将无法访问房间，尚未使用的邀请码也会失效。',success:r=>{if(r.confirm)this.run(async()=>{await api.request('/rooms/'+this.data.managed.id+'/members/'+id,'DELETE');await this.manageRoom(this.data.managed);});}});
  },
  deleteRoom(){
    wx.showModal({title:'删除整个房间',content:'物品、照片、位置和分类都将永久删除。输入完整房间名称确认：'+this.data.managed.name,editable:true,placeholderText:'完整房间名称',confirmColor:'#df3e4c',success:r=>{if(r.confirm)this.run(async()=>{getApp().accept(await api.request('/rooms/'+this.data.managed.id,'DELETE',{confirm_name:r.content}));this.setData({managed:null,members:[]});await this.load();});}});
  },
  async bind(){await this.run(async()=>{await api.request('/mini/auth/bind','POST',{code:await api.wechatCode()});wx.showToast({title:'微信绑定成功'});});},
  async password(e){await this.run(async()=>{
    const body={...e.detail.value};
    if(this.data.account.user.has_password===false)body.code=await api.wechatCode();
    getApp().accept(await api.request('/mini/auth/password','POST',body));await this.load();wx.showToast({title:'密码已保存'});
  });},
  logout(){wx.showModal({title:'退出登录？',success:r=>{if(r.confirm)this.run(async()=>{await api.request('/auth/logout','POST',{});getApp().clear();wx.reLaunch({url:'/pages/login/index'});});}});},
  privacy(){wx.navigateTo({url:'/pages/privacy/index'});}
});
