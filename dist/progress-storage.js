(function(root){
'use strict';
const stamp=value=>Math.max(0,...['updatedAt','lastReviewed','lastAt','submittedAt','finished','createdAt'].map(key=>Number(value?.[key])||0));
function records(left={},right={}){const merged={...left};for(const [id,value]of Object.entries(right||{})){const old=merged[id];if(!old){merged[id]=value;continue;}const record={...(stamp(value)>=stamp(old)?value:old)};for(const key of ['attempts','revisions'])if(Array.isArray(old[key])||Array.isArray(value[key]))record[key]=[...new Map([...(old[key]||[]),...(value[key]||[])].map(item=>[JSON.stringify(item),item])).values()].sort((a,b)=>(a.at||0)-(b.at||0));merged[id]=record;}return merged;}
function merge(left={},right={}){
 const merged={...left,...right};
 for(const name of ['words','wordAnnotations','writing','reading','speaking','mistakes'])merged[name]=records(left[name],right[name]);
 const logs=new Map();for(const event of [...(left.log||[]),...(right.log||[])])logs.set(event.eventId||JSON.stringify(event),event);
 merged.log=[...logs.values()].sort((a,b)=>(a.at||0)-(b.at||0));
 merged.customWords=[...new Map([...(left.customWords||[]),...(right.customWords||[])].map(item=>[item.id,item])).values()];
 merged.listening={...left.listening,...right.listening,words:{...left.listening?.words,...right.listening?.words},drills:records(left.listening?.drills,right.listening?.drills),exams:records(left.listening?.exams,right.listening?.exams)};
 merged.study={...left.study,...right.study,plans:records(left.study?.plans,right.study?.plans),reflections:records(left.study?.reflections,right.study?.reflections)};
 const dates=[left.study?.startDate,right.study?.startDate].filter(Boolean).sort();if(dates.length)merged.study.startDate=dates[0];
 return merged;
}
function create({getState,setState,onStatus}){
 let db=null,backend=false,timer=null,queue=Promise.resolve(),localStorageOk=true;
 const cloud=root.b1Cloud||null;
 let deviceId;try{deviceId=localStorage.getItem('german-b1-device-id');if(!deviceId){deviceId=crypto.randomUUID?.()||'device-'+Date.now()+'-'+Math.random().toString(36).slice(2);localStorage.setItem('german-b1-device-id',deviceId);}}catch(_){deviceId='session-'+Date.now();}
 const notify=(mode,text)=>{if(onStatus)onStatus({mode,text,at:Date.now()});};
 function openDb(){return new Promise(resolve=>{if(!root.indexedDB){resolve(null);return;}try{const request=indexedDB.open('german-b1-learning-archive',1);request.onupgradeneeded=()=>{request.result.createObjectStore('snapshots');request.result.createObjectStore('daily');};request.onsuccess=()=>resolve(request.result);request.onerror=()=>resolve(null);}catch(_){resolve(null);}});}
 function getDb(){return new Promise(resolve=>{if(!db){resolve(null);return;}try{const request=db.transaction('snapshots').objectStore('snapshots').get('latest');request.onsuccess=()=>resolve(request.result||null);request.onerror=()=>resolve(null);}catch(_){resolve(null);}});}
 function writeDb(snapshot){if(!db)return Promise.resolve();return new Promise(resolve=>{try{const date=root.B1StudyEngine.dayOf();const transaction=db.transaction(['snapshots','daily'],'readwrite');transaction.objectStore('snapshots').put(snapshot,'latest');transaction.objectStore('daily').put({date,at:Date.now(),events:snapshot.log.filter(item=>item.day===date),plan:snapshot.study.plans[date],reflection:snapshot.study.reflections[date]},date);transaction.oncomplete=resolve;transaction.onerror=()=>{notify('error','浏览器备份未完成，请导出学习记录。');resolve();};}catch(_){resolve();}});}
 async function sync(){
   if(!backend||location.protocol==='file:')return;
   const snapshot=JSON.parse(JSON.stringify(getState()));
   try{
     const result=cloud?.enabled()?await cloud.saveProgress({deviceId,state:snapshot}):await (async()=>{const response=await fetch('/api/progress',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({deviceId,state:snapshot})});if(!response.ok)throw new Error('backup');return await response.json();})();
     if(result.state)setState(root.B1StudyEngine.migrate(merge(result.state,getState())));
     notify('backed-up',cloud?.enabled()?'已同步到云端 · '+new Date(result.savedAt||Date.now()).toLocaleTimeString():'已保存，并备份到电脑 · '+new Date(result.savedAt).toLocaleTimeString());
   }catch(error){notify('error','云端同步暂未成功；本机学习记录仍保留。'+(error?.message?' '+error.message:''));}
 }
 function persist(options={}){
   if(Object.hasOwn(options,'localOk'))localStorageOk=options.localOk;
   const snapshot=JSON.parse(JSON.stringify(getState()));
   queue=queue.then(()=>writeDb(snapshot));
   clearTimeout(timer);timer=setTimeout(sync,1500);
   if(!backend)notify(!db&&!localStorageOk?'error':'local',db?'正在保存到本机学习档案':localStorageOk?'已保存到当前浏览器':'存储未成功，请立即导出学习记录。');
 }
 async function restore(){
   db=await openDb();const archived=await getDb();if(archived)setState(root.B1StudyEngine.migrate(merge(archived,getState())));
   if(location.protocol!=='file:'){
     if(cloud?.enabled()){
       await cloud.login();
       const result=await cloud.getProgress();backend=true;
       let combined=result.state?.version===1?result.state:{};
       // First use on the Mac imports the existing local-server backup (including private teacher feedback overlays) before any cloud write.
       try{const localResponse=await fetch('/api/progress',{cache:'no-store'});if(localResponse.ok){const localBackup=await localResponse.json();if(localBackup.backupAvailable&&localBackup.state?.version===1)combined=merge(combined,localBackup.state);}}catch(_){}
       setState(root.B1StudyEngine.migrate(merge(combined,getState())));
       notify('backed-up','已合并云端、本机浏览器和可用的电脑备份。');
     }else{
       try{const response=await fetch('/api/progress',{cache:'no-store'});if(response.ok){const result=await response.json();if(result.backupAvailable){backend=true;if(result.state&&result.state.version===1)setState(root.B1StudyEngine.migrate(merge(result.state,getState())));notify('backed-up','电脑自动备份已连接。');}}}catch(_){}
     }
   }
   persist();if(!backend)notify('local','已本机保存；重启新版启动脚本后可启用电脑备份。');
 }
 function flush(){
   clearTimeout(timer);persist();
   if(backend&&cloud?.enabled()){cloud.saveProgress({deviceId,state:getState()}).catch(()=>notify('error','云端同步暂未成功；学习记录仍保留在本机。'));}
   else if(backend&&navigator.sendBeacon){try{navigator.sendBeacon('/api/progress',new Blob([JSON.stringify({deviceId,state:getState()})],{type:'application/json'}));}catch(_){}}
 }
 return {restore,persist,flush,sync,get backend(){return backend;}};
}
root.B1ProgressStorage={create,merge};
})(globalThis);
