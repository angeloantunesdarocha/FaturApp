importScripts('/painel/release.js')
const prefix='faturapp-painel-'
const current=prefix+self.faturRelease
const assets=['index.html','style.css','app.js','app.webmanifest','icon-192.png','icon-512.png']
  .map(path=>new URL('painel/'+path,self.registration.scope).href)
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const files=await Promise.all(assets.map(async url=>{
    const response=await fetch(url,{cache:'no-store',redirect:'error'})
    const type=response.headers.get('content-type')||''
    const expected=url.endsWith('.html')?'text/html':url.endsWith('.css')?'text/css':url.endsWith('.js')?'javascript':url.endsWith('.png')?'image/png':'json'
    if(!response.ok||!type.includes(expected))throw Error('Arquivo indisponível')
    return response
  }))
  const cache=await caches.open(current)
  await Promise.all(files.map((file,i)=>cache.put(assets[i],file)))
  // Versões anteriores não sabiam confirmar a troca.
  if(await caches.has(prefix+'v2')||await caches.has(prefix+'v1'))await self.skipWaiting()
})()))
self.addEventListener('message',event=>{
  if(event.data==='activate')event.waitUntil(self.skipWaiting())
})
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  await self.clients.claim()
  await Promise.all((await caches.keys()).filter(k=>k.startsWith(prefix)&&k!==current).map(k=>caches.delete(k)))
})()))
self.addEventListener('fetch',event=>{
  const req=event.request, canonical=req.url.split('#')[0]
  if(req.mode==='navigate'&&canonical===self.registration.scope){
    event.respondWith(fetch(req).catch(()=>Response.redirect(assets[0],302)))
    return
  }
  if(req.method!=='GET'||!assets.includes(canonical))return
  event.respondWith(caches.open(current).then(async cache=>await cache.match(canonical)||fetch(req)))
})
