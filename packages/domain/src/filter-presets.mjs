export function composePreset(current,preset){
 if(current.match==='any'&&current.rules.length)return structuredClone(preset);
 const fields=new Set(preset.rules.map(r=>r.field));
 return {match:'all',rules:[...current.rules.filter(r=>!fields.has(r.field)),...preset.rules]};
}
export function presetSelected(current,preset){return current.match==='all'&&preset.rules.every(rule=>current.rules.some(r=>JSON.stringify(r)===JSON.stringify(rule)));}
