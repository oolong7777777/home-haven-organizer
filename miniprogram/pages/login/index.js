const api = require('../../utils/api');
Page({
  data:{mode:'login',busy:false,binding:false,agree:false,error:'',needsChoice:false,showAccount:false,nickname:''},
  onLoad(){if(wx.getStorageSync('haven_token'))wx.switchTab({url:'/pages/items/index'});},
  toggle(){this.setData({mode:this.data.mode==='login'?'register':'login',binding:false,error:''});},
  agree(e){this.setData({agree:e.detail.value.includes('yes')});},
  nickname(e){this.setData({nickname:e.detail.value});},
  privacy(){wx.navigateTo({url:'/pages/privacy/index'});},
  accountLogin(){this.setData({showAccount:true,binding:false,needsChoice:false,mode:'login',error:''});},
  linkAccount(){this.setData({showAccount:true,binding:true,needsChoice:false,mode:'login',error:''});},
  finish(result){getApp().accept(result);wx.switchTab({url:'/pages/items/index'});},
  async wechat(){
    if(!this.data.agree)return this.setData({error:'请先阅读并同意隐私说明'});
    if(this.data.busy)return;this.setData({busy:true,error:''});
    try{
      const result=await api.request('/mini/auth/wechat','POST',{code:await api.wechatCode()});
      if(result.binding_required)this.setData({needsChoice:true,showAccount:false,binding:false});
      else this.finish(result);
    }catch(e){this.setData({error:e.message});}finally{this.setData({busy:false});}
  },
  async createWechat(){
    if(!this.data.agree)return this.setData({error:'请先阅读并同意隐私说明'});
    if(this.data.busy)return;this.setData({busy:true,error:''});
    try{
      const body={code:await api.wechatCode(),create_account:true};
      if(this.data.nickname.trim())body.display_name=this.data.nickname.trim();
      const result=await api.request('/mini/auth/wechat','POST',body);
      this.finish(result);
    }catch(e){this.setData({error:e.message});}finally{this.setData({busy:false});}
  },
  async submit(e){
    if(!this.data.agree)return this.setData({error:'请先阅读并同意隐私说明'});
    if(this.data.busy)return;this.setData({busy:true,error:''});
    try{
      const result=await api.request('/mini/auth/'+this.data.mode,'POST',e.detail.value);
      if(this.data.binding){
        // Keep the password-authenticated account if binding fails; retry on Account.
        getApp().accept(result);
        try{await api.request('/mini/auth/bind','POST',{code:await api.wechatCode()});}
        catch(err){api.error(new Error('账号已登录，微信绑定未完成，可在账号页重试：'+err.message));}
      }
      this.finish(result);
    }catch(e){this.setData({error:e.message});}finally{this.setData({busy:false});}
  }
});
