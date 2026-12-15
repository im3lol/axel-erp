export function createNotificationSound({storage=localStorage,key,audioFactory=()=>new (window.AudioContext||window.webkitAudioContext)()}={}){
 let enabled=true,context=null;try{enabled=storage.getItem(key)!=='0';}catch{}
 async function unlock(){try{context||=audioFactory();if(context.state==='suspended')await context.resume();return context.state==='running';}catch{return false;}}
 function tone(){
  if(context?.state!=='running')return false;
  const now=context.currentTime;
  [880,1174.66].forEach((frequency,index)=>{const oscillator=context.createOscillator(),gain=context.createGain(),start=now+index*.28;
   oscillator.type='sine';oscillator.frequency.setValueAtTime(frequency,start);gain.gain.setValueAtTime(0,start);gain.gain.linearRampToValueAtTime(.75,start+.02);gain.gain.exponentialRampToValueAtTime(.001,start+.24);
   oscillator.connect(gain);gain.connect(context.destination);oscillator.onended=()=>{oscillator.disconnect();gain.disconnect();};oscillator.start(start);oscillator.stop(start+.26);
  });return true;
 }
 return {get enabled(){return enabled;},get ready(){return context?.state==='running';},unlock,
  setEnabled(value){enabled=!!value;try{storage.setItem(key,enabled?'1':'0');}catch{}},
  play(){return enabled&&tone();},async test(){return await unlock()?tone():false;},
  dispose(){context?.close().catch(()=>{});context=null;},
 };
}
