const api = require('../../utils/api');
Page({
  data: { id: null, loading: true, saving: false, photoBusy: false, image: '', code: '', error: '', roomId: '', roomName: '',
    draft: { name:'', description:'', quantity:1, unit:'个', notes:'', expires_on:null, location_id:null, category_id:null },
    locations:[], categories:[], locationIndex:0, categoryIndex:0, permanent:true, codeLoading:false, dirty:false },
  onLoad(options) { this.id = /^[1-9][0-9]*$/.test(options.id || options.scene || '') ? options.id || options.scene : null; if (!wx.getStorageSync('haven_token') && this.id) getApp().globalData.pendingItem = this.id; this.load(); },
  onShow() {
    const relation = getApp().globalData.relationResult;
    if (!relation || !this.data.roomId || relation.roomId !== this.data.roomId) return;
    getApp().globalData.relationResult = null;
    this.refreshRelations(relation).catch(api.error);
  },
  async load() {
    if (!api.guard()) return;
    try {
      if (this.id) {
        const result = await api.request('/items/' + this.id + '/details');
        const item = result.item;
        this.setData({ id:item.id, draft: {name:item.name,description:item.description||'',quantity:item.quantity,unit:item.unit||'个',notes:item.notes||'',expires_on:item.expires_on,location_id:item.location_id,category_id:item.category_id},
          roomId:result.room.id,roomName:result.room.name,permanent:!item.expires_on });
        this.choices(result.categories,result.locations);
        if (item.photo_url) this.setData({image:await api.photo(item.photo_url)});
      } else {
        const account = await api.refresh(), room = account.rooms.find(r=>r.id===wx.getStorageSync('haven_room'));
        if (!room) throw new Error('请先创建或加入房间');
        this.setData({roomId:room.id,roomName:room.name});
        const [categories,locations] = await Promise.all([api.request('/categories','GET',undefined,room.id),api.request('/locations','GET',undefined,room.id)]);
        this.choices(categories,locations);
      }
    } catch(e) { this.setData({error:e.message}); }
    finally { this.setData({loading:false}); }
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
    if(this.data.codeLoading)return; this.setData({codeLoading:true});
    try{const result=await api.request('/mini/items/'+this.id+'/code');this.setData({code:result.image});}
    catch(e){api.error(e);}finally{this.setData({codeLoading:false});}
  },
  async saveCode(){
    try{
      const path=wx.env.USER_DATA_PATH+'/haven-item-'+this.id+(this.data.code.startsWith('data:image/jpeg;')?'.jpg':'.png');
      wx.getFileSystemManager().writeFileSync(path,this.data.code.split(',')[1],'base64');
      await new Promise((resolve,reject)=>wx.saveImageToPhotosAlbum({filePath:path,success:resolve,fail:()=>reject(new Error('保存失败，请检查相册权限'))}));
      wx.showToast({title:'已保存到相册'});
    }catch(e){api.error(e);}
  }
});
