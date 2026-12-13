const cacheName='faturapp-test-v2'
const assets=['index.html','style.css','app.js','app.webmanifest','icon-192.png','icon-512.png'].map(path=>new URL(path,self.registration.scope).href)
self.addEventListener('install',event=>event.waitUntil(caches.open(cacheName).then(cache=>cache.addAll(assets))))
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()))
self.addEventListener('fetch',event=>{
 if(event.request.method!=='GET'||!assets.includes(event.request.url))return
 event.respondWith(caches.open(cacheName).then(async cache=>await cache.match(event.request)||fetch(event.request)))
})
