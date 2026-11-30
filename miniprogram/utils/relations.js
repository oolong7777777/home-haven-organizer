const api = require('./api');
function page() { return {
  data: { type:'locations', rows:[], items:[], form:false, roomId:'', editing:false, id:null, draft:{name:'',icon:'📦',color:'#6366f1',type:'room',description:'',parent_id:null}, parents:[], parentIndex:0, types:['home','room','cabinet','shelf','drawer','box','other'], typeLabels:['家庭','房间','柜子','架子','抽屉','箱子','其他'], typeIndex:1, busy:false, error:'', selectedId:null },
  onLoad(options) { this.setData({type:options.type==='categories'?'categories':'locations',form:options.form==='1',roomId:options.room||'',id:options.edit?Number(options.edit):null}); },
  onShow(){this.load();},
  async load(){
    if(!api.guard())return;
    try{
      if(!this.data.roomId){const account=await api.refresh();const room=account.rooms.find(r=>r.id===wx.getStorageSync('haven_room'));if(!room){wx.switchTab({url:'/pages/account/index'});return;}this.setData({roomId:room.id});}
      // Tab pages follow the current room; standalone editors keep their explicit room.
      if(!this.data.form)this.setData({roomId:wx.getStorageSync('haven_room')});
      const rows=await api.request('/'+this.data.type,'GET',undefined,this.data.roomId);
      this.setData({rows:this.data.type==='locations'?api.locationPaths(rows):rows,error:''});
      if(this.data.form&&!this.initialized){
        this.initialized=true;this.editRow(this.data.id);
      }else if(this.data.selectedId)await this.showItems(this.data.selectedId);
    }catch(e){this.setData({error:e.message});}
  },
  async tab(e){this.setData({type:e.currentTarget.dataset.type,rows:[],items:[],selectedId:null,editing:false});await this.load();},
  editRow(id){
    const row=this.data.rows.find(r=>r.id===id);
    if(id&&!row){this.setData({error:'记录不存在或无权访问'});return;}
    const draft=row?{name:row.name,icon:row.icon||'📦',color:row.color||'#6366f1',type:row.type||'room',description:row.description||'',parent_id:row.parent_id||null}:{name:'',icon:'📦',color:'#6366f1',type:'room',description:'',parent_id:null};
    const excluded=new Set(id?[id]:[]);
    let changed=true;
    while(changed){changed=false;for(const r of this.data.rows){if(excluded.has(r.parent_id)&&!excluded.has(r.id)){excluded.add(r.id);changed=true;}}}
    const parents=[{id:null,label:'无上级位置'},...this.data.rows.filter(r=>!excluded.has(r.id))];
    this.setData({editing:true,id:id||null,draft,parents,parentIndex:Math.max(0,parents.findIndex(r=>r.id===draft.parent_id)),typeIndex:Math.max(0,this.data.types.indexOf(draft.type))});
  },
  add(){this.editRow(null);},
  edit(e){this.editRow(Number(e.currentTarget.dataset.id));},
  input(e){this.setData({['draft.'+e.currentTarget.dataset.field]:e.detail.value});},
  parent(e){const i=Number(e.detail.value);this.setData({parentIndex:i,'draft.parent_id':this.data.parents[i].id});},
  type(e){const i=Number(e.detail.value);this.setData({typeIndex:i,'draft.type':this.data.types[i]});},
  cancel(){if(this.data.form)wx.navigateBack();else this.setData({editing:false});},
  async save(){
    if(this.data.busy)return;
    if(!this.data.draft.name.trim())return api.error(new Error('请填写名称'));
    this.setData({busy:true});
    try{
      const saved=await api.request('/'+this.data.type+(this.data.id?'/'+this.data.id:''),this.data.id?'PUT':'POST',this.data.draft,this.data.roomId);
      if(this.data.form){getApp().globalData.relationResult={type:this.data.type,id:saved.id,roomId:this.data.roomId};wx.navigateBack();}
      else{this.setData({editing:false});await this.load();wx.showToast({title:'已保存'});}
    }catch(e){api.error(e);}finally{this.setData({busy:false});}
  },
  async select(e){try{await this.showItems(Number(e.currentTarget.dataset.id));}catch(e){api.error(e);}},
  async showItems(id){
    const items=await api.request('/items?'+(this.data.type==='categories'?'category_id':'location_id')+'='+id,'GET',undefined,this.data.roomId);
    this.setData({selectedId:id,items});
  },
  open(e){wx.navigateTo({url:'/pages/edit/index?id='+e.currentTarget.dataset.id});},
  remove(e){
    const id=Number(e.currentTarget.dataset.id);
    wx.showModal({title:'确认删除？',content:'物品会保留，该分类或位置的关联会清除；子位置会保留。',success:async r=>{
      if(!r.confirm)return;
      try{await api.request('/'+this.data.type+'/'+id,'DELETE',undefined,this.data.roomId);this.setData({selectedId:null,items:[]});this.load();}catch(e){api.error(e);}
    }});
  }
}; }
module.exports={page};
