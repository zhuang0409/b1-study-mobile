(function(root){
'use strict';
const TOKEN_KEY='german-b1-cloud-access-token';
function create(){
 const config=root.B1CloudConfig||{};
 const projectUrl=String(config.projectUrl||'').trim().replace(/\/$/,'');
 const anonKey=String(config.anonKey||'').trim();
 const apiUrl=projectUrl?projectUrl+'/functions/v1/b1-api':'';
 let token='';try{token=localStorage.getItem(TOKEN_KEY)||'';}catch(_){}
 const media={};
 const enabled=()=>Boolean(apiUrl&&anonKey);
 const headers=extra=>({...extra,apikey:anonKey,...(anonKey.split('.').length===3?{Authorization:'Bearer '+anonKey}:{}),...(token?{'X-B1-Access-Token':token}:{})});
 async function request(path,options={}){
  const response=await fetch(apiUrl+path,{...options,headers:headers(options.headers||{}),cache:'no-store'});
  let value={};try{value=await response.json();}catch(_){}
  if(!response.ok)throw new Error(value.error||`云端请求失败（${response.status}）。`);
  return value;
 }
 function saveToken(value){token=String(value||'').trim();try{if(token)localStorage.setItem(TOKEN_KEY,token);else localStorage.removeItem(TOKEN_KEY);}catch(_){} }
 function forget(){saveToken('');}
 async function login(){
  if(!enabled())return;
  if(token){try{await request('/api/progress');return;}catch(error){if(!/访问密钥|密钥|401/i.test(error.message))throw error;saveToken('');}}
  const dialog=document.getElementById('cloud-login'),form=document.getElementById('cloud-login-form'),input=document.getElementById('cloud-access-token');
  if(!dialog||!form||!input)throw new Error('云端登录窗口未加载。');
  dialog.showModal();
  await new Promise((resolve,reject)=>{
   const submit=event=>{event.preventDefault();const value=input.value.trim();if(!value){input.focus();return;}saveToken(value);dialog.close();resolve();};
   const cancel=()=>{if(!token)reject(new Error('需要云端访问密钥才能打开学习内容。'));};
   form.addEventListener('submit',submit,{once:true});dialog.addEventListener('cancel',cancel,{once:true});
  });
  await request('/api/progress');
 }
 async function loadData(name){
  if(!enabled()){
   const response=await fetch(`data/${name}.json`,name==='listening-audio'||name==='plan-overrides'?{cache:'no-store'}:{});
   if(!response.ok)throw new Error(name+'题库加载失败。');return await response.json();
  }
  return await request('/api/data?name='+encodeURIComponent(name+'.json'));
 }
 async function loadMediaLinks(){if(enabled()){const result=await request('/api/media-links');Object.assign(media,result.links||{});}}
 function asset(path){return media[path]||path;}
 async function review(payload){if(!enabled())throw new Error('尚未设置云端点评服务。');return await request('/api/review',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});}
 async function getProgress(){return await request('/api/progress');}
 async function saveProgress(payload){return await request('/api/progress',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});}
 return {enabled,login,loadData,loadMediaLinks,asset,review,getProgress,saveProgress,forget,get token(){return token;},get apiUrl(){return apiUrl;}};
}
root.B1CloudClient={create};
})(globalThis);
