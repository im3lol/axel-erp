// In-memory fixed-window limiter with a block period. One API process holds the counters;
// they reset on restart, which is acceptable for sign-in throttling.
function createLimiter({limit,windowMs,blockMs=windowMs,maxKeys=10000,now=Date.now}){
 const hits=new Map();
 const expired=(entry,t)=>entry.reset<=t&&entry.until<=t;
 function current(key){const entry=hits.get(key);if(entry&&expired(entry,now())){hits.delete(key);return null;}return entry||null;}
 function prune(){
  if(hits.size<maxKeys)return;
  const t=now();for(const[key,entry]of hits)if(expired(entry,t))hits.delete(key);
  // Still full: drop the oldest keys so memory stays bounded under a flood of distinct names.
  while(hits.size>=maxKeys)hits.delete(hits.keys().next().value);
 }
 return {
  // Seconds left in the block, or 0 when the key may proceed.
  blocked(key){const entry=current(key),t=now();return entry&&entry.until>t?Math.ceil((entry.until-t)/1000):0;},
  hit(key){const t=now();let entry=current(key);if(!entry){prune();entry={n:0,reset:t+windowMs,until:0};hits.set(key,entry);}entry.n++;if(entry.n>=limit)entry.until=t+blockMs;return entry.n;},
  reset(key){hits.delete(key);},
  size:()=>hits.size,
 };
}
// nginx overwrites both headers on every proxied request; the API port is not published outside Docker.
const clientAddress=req=>String(req.headers?.['x-axel-client']||req.socket?.remoteAddress||'unknown').slice(0,100);
const isPublicEdge=req=>req.headers?.['x-axel-edge']==='public';
module.exports={createLimiter,clientAddress,isPublicEdge};
