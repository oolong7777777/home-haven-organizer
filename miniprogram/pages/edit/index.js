const itemCodes = require('../../utils/item-code');
const api = require('../../utils/api');
Page({
  data: { id: null, loading: true, saving: false, photoBusy: false, image: '', code: '', error: '', roomId: '', roomName: '',
    draft: { name:'', description:'', quantity:1, unit:'个', notes:'', expires_on:null, location_id:null, category_id:null },
    locations:[], categories:[], locationIndex:0, categoryIndex:0, permanent:true, codeLoading:false, codeError:'', codeVersion:'', codeVersionLabel:'', dirty:false },
  onLoad(options = {}) {
    this.id = itemCodes.fromQuery(options);
    if (!this.id && (options.id || options.item || options.scene)) {
      this.setData({loading:false,error:'物品码参数无效，请重新扫码'}); return;
    }
    if (this.id) getApp().globalData.pendingItem = wx.getStorageSync('haven_token') ? null : this.id;
    this.load();
  },
  onUnload() { this.loadEpoch=(this.loadEpoch||0)+1;this.codeEpoch=(this.codeEpoch||0)+1;this.removeCodeFile(); },
  removeCodeFile() {
    if (!this.codeFile) return;
    try { wx.getFileSystemManager().unlinkSync(this.codeFile); } catch {}
    this.codeFile = '';
  },
  onShow() {
    const pending = getApp().globalData.pendingItem;
    if (pending && wx.getStorageSync('haven_token')) {
      getApp().globalData.pendingItem = null;
      if (pending !== this.id) {
        this.id = pending; this.photoData = undefined; this.codeEpoch=(this.codeEpoch||0)+1;this.removeCodeFile();
        this.setData({id:null,loading:true,roomId:'',error:'',image:'',code:'',codeError:'',codeLoading:false,dirty:false});
        this.load(); return;
      }
    }
    const relation = getApp().globalData.relationResult;
    if (!relation || !this.data.roomId || relation.roomId !== this.data.roomId) return;
    getApp().globalData.relationResult = null;
    this.refreshRelations(relation).catch(api.error);
  },
  async load() {
    if (!wx.getStorageSync('haven_token') && this.id) getApp().globalData.pendingItem = this.id;
    if (!api.guard()) return;
    const target=this.id,epoch=this.loadEpoch=(this.loadEpoch||0)+1;
    try {
      if (this.id) {
        const result = await api.request('/items/' + this.id + '/details');
        if(epoch!==this.loadEpoch||target!==this.id)return;
        const item = result.item;
        this.setData({ id:item.id, draft: {name:item.name,description:item.description||'',quantity:item.quantity,unit:item.unit||'个',notes:item.notes||'',expires_on:item.expires_on,location_id:item.location_id,category_id:item.category_id},
          roomId:result.room.id,roomName:result.room.name,permanent:!item.expires_on });
        this.choices(result.categories,result.locations);
        if (item.photo_url) {
          const image=await api.photo(item.photo_url);
          if(epoch===this.loadEpoch&&target===this.id)this.setData({image});
        }
      } else {
        const account = await api.refresh(), room = account.rooms.find(r=>r.id===wx.getStorageSync('haven_room'));
        if(epoch!==this.loadEpoch||target!==this.id)return;
        if (!room) throw new Error('请先创建或加入房间');
        this.setData({roomId:room.id,roomName:room.name});
        const [categories,locations] = await Promise.all([api.request('/categories','GET',undefined,room.id),api.request('/locations','GET',undefined,room.id)]);
        if(epoch===this.loadEpoch&&target===this.id)this.choices(categories,locations);
      }
    } catch(e) { if(epoch!==this.loadEpoch||target!==this.id)return;if(e.status===401 && target)getApp().globalData.pendingItem=target;this.setData({error:e.message}); }
    finally { if(epoch===this.loadEpoch)this.setData({loading:false}); }
  },
  choices(categories,locations) {
    const cs = [{id:null,name:'不选择分类'},...categories], ls = [{id:null,label:'未指定位置'},...api.locationPaths(locations)];
    this.setData({categories:cs,locations:ls,categoryIndex:Math.max(0,cs.findIndex(r=>r.id===this.data.draft.category_id)),locationIndex:Math.max(0,ls.findIndex(r=>r.id===this.data.draft.location_id))});
  },
  async refreshRelations(result) {
    const [cs,ls] = await Promise.all([api.request('/categories','GET',undefined,this.data.roomId),api.request('/locations','GET',undefined,this.data.roomId)]);
    this.setData({['draft.'+(result.type==='categories'?'category_id':'location_id')]:result.id,dirty:true,code:''});
    this.choices(cs,ls);
  },
  input(e) { this.setData({['draft.'+e.currentTarget.dataset.field]:e.detail.value,dirty:true,code:''}); },
  category(e) { const i=Number(e.detail.value);this.setData({categoryIndex:i,'draft.category_id':this.data.categories[i].id,dirty:true,code:''}); },
  location(e) { const i=Number(e.detail.value);this.setData({locationIndex:i,'draft.location_id':this.data.locations[i].id,dirty:true,code:''}); },
  permanent(e) { this.setData({permanent:e.detail.value,'draft.expires_on':e.detail.value?null:'',dirty:true,code:''}); },
  date(e) {this.setData({'draft.expires_on':e.detail.value,dirty:true,code:''});},
  async photo() {
    if (this.data.photoBusy || this.data.saving) return; this.setData({photoBusy:true});
    try { const image = await require('../../utils/photo').choose(this); this.photoData=image;this.setData({image,dirty:true,code:''}); }
    catch(e) {if(e.message!=='已取消选择')api.error(e);}
    finally{this.setData({photoBusy:false});}
  },
  removePhoto(){this.photoData=null;this.setData({image:'',dirty:true,code:''});},
  relation(e) {
    const type=e.currentTarget.dataset.type, id=e.currentTarget.dataset.edit ? this.data.draft[type==='categories'?'category_id':'location_id'] : null;
    wx.navigateTo({url:'/pages/relation-form/index?type='+type+'&room='+encodeURIComponent(this.data.roomId)+'&form=1'+(id?'&edit='+id:'')});
  },
  async save(){
    if(this.data.saving||this.data.photoBusy)return;
    const draft={...this.data.draft,quantity:Number(this.data.draft.quantity)};
    if(!draft.name.trim()) return api.error(new Error('请填写物品名称'));
    if(this.data.draft.quantity === '' || !Number.isSafeInteger(draft.quantity)||draft.quantity<0)return api.error(new Error('数量必须为非负整数'));
    if(!this.data.permanent&&!draft.expires_on)return api.error(new Error('请选择有效期'));
    if(this.photoData!==undefined)draft.photo_data=this.photoData;
    this.setData({saving:true,error:''});
    try{
      const saved=await api.request('/items'+(this.id?'/'+this.id:''),this.id?'PUT':'POST',draft,this.data.roomId);
      this.id=String(saved.id); this.photoData=undefined;
      this.setData({id:saved.id,dirty:false});
      wx.switchTab({url:'/pages/items/index',success:()=>wx.showToast({title:'已保存'})});
    }catch(e){this.setData({error:e.message});}finally{this.setData({saving:false});}
  },
  async code(){
    if(this.data.dirty)return api.error(new Error('请先保存物品再生成小程序码'));
    if(!this.id)return api.error(new Error('请先保存物品'));
    if(this.data.codeLoading)return;
    const requestedId=this.id,epoch=this.codeEpoch=(this.codeEpoch||0)+1;
    const version=itemCodes.currentVersion(wx);
    this.setData({codeLoading:true,codeError:'',code:''});this.removeCodeFile();
    try{
      const result=await api.request('/mini/items/'+requestedId+'/code?env='+version);
      if(this.id!==requestedId||this.codeEpoch!==epoch||this.data.dirty)return;
      const match=/^data:image\/(png|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(result.image||'');
      if(!match)throw new Error('生成的图片无效，请重新生成');
      const path=wx.env.USER_DATA_PATH+'/haven-code-'+requestedId+'-'+Date.now()+(match[1]==='jpeg'?'.jpg':'.png');
      wx.getFileSystemManager().writeFileSync(path,match[2],'base64');
      this.codeFile=path;
      this.setData({code:path,codeVersion:version,codeVersionLabel:{develop:'开发版：仅开发成员可使用',trial:'体验版：需先添加为体验成员',release:'正式版：需已发布对应版本'}[version]});
    }catch(e){
      if(this.codeEpoch!==epoch)return;
      if(e.status===401)getApp().globalData.pendingItem=requestedId;
      this.setData({codeError:e.message});
    }finally{if(this.codeEpoch===epoch)this.setData({codeLoading:false});}
  },
  async saveCode(){
    if(!this.codeFile||!this.data.code)return api.error(new Error('请先生成小程序码'));
    try{
      await new Promise((resolve,reject)=>wx.saveImageToPhotosAlbum({filePath:this.codeFile,success:resolve,fail:()=>reject(new Error('保存失败，请检查微信隐私授权和相册权限后重试'))}));
      wx.showToast({title:'已保存到相册'});
    }catch(e){api.error(e);}
  }
});
