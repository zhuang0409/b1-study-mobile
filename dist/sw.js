const CACHE='german-b1-v15-reading-option-value';
const CORE=['./','index.html','styles.css','cloud-config.js','cloud-client.js','app.js','core.js','dictation.js','study-engine.js','progress-storage.js','study-ui.js','reading-ui.js','icon.svg','favicon.ico','apple-touch-icon.png','apple-touch-icon-precomposed.png','icon-192.png','icon-512.png','manifest.webmanifest','data/vocabulary.json','data/writing.json','data/reading.json','data/listening-drills.json','data/listening-exams.json','data/listening-audio.json','audio/course-notice.mp3','audio/course-notice-slow.mp3','audio/word-ausfallen.mp3','audio/word-stattdessen.mp3','audio/word-stattfinden.mp3'];
self.addEventListener('install',event=>event.waitUntil(caches.open(CACHE).then(async cache=>{for(const path of CORE){try{await cache.add(path);}catch(_){}}}).then(()=>self.skipWaiting())));
self.addEventListener('activate',event=>event.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(key=>key.startsWith('german-b1-')&&key!==CACHE).map(key=>caches.delete(key)))).then(()=>self.clients.claim())));
self.addEventListener('fetch',event=>{
  const url=new URL(event.request.url);
  if(event.request.method!=='GET'||url.origin!==self.location.origin||/\/api\/|signin|callback|signout/.test(url.pathname))return;
  if(event.request.headers.has('range'))return;
  event.respondWith(fetch(event.request).then(response=>{if(response.ok&&response.type==='basic'){const clone=response.clone();caches.open(CACHE).then(cache=>cache.put(event.request,clone));}return response;}).catch(()=>caches.match(event.request).then(cached=>cached||new Response('此内容尚未缓存，请联网后再打开。',{status:503,headers:{'Content-Type':'text/plain;charset=utf-8'}}))));
});
