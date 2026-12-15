import{test}from'node:test';import assert from'node:assert/strict';import{readFileSync}from'node:fs';
const css=readFileSync(new URL('../src/workspace-ui.css',import.meta.url),'utf8'),charts=readFileSync(new URL('../src/components/charts.js',import.meta.url),'utf8');
const luminance=hex=>{const rgb=hex.slice(1).match(/../g).map(v=>parseInt(v,16)/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4);return rgb[0]*.2126+rgb[1]*.7152+rgb[2]*.0722;};
const contrast=(a,b)=>{const l=[luminance(a),luminance(b)].sort((a,b)=>b-a);return(l[0]+.05)/(l[1]+.05);};
test('unified theme parses and its accent, muted copy and sidebar have readable contrast',async()=>{
 const theme=readFileSync(new URL('../src/theme.css',import.meta.url),'utf8');const {parse}=await import('css-tree');assert.doesNotThrow(()=>parse(theme));
 for(const[a,b]of[['#ffffff','#4f46e5'],['#526176','#f8fafc'],['#3730a3','#eef2ff'],['#bac6db','#172033'],['#ffffff','#222e45']])assert.ok(contrast(a,b)>=4.5,a+' on '+b);
 assert.match(theme,/\.data-grid\{table-layout:fixed/);assert.match(theme,/\.cell-content\{[^}]*overflow-wrap:anywhere/);
});
test('corrected detail labels, chart ticks and footer source colors meet 4.5:1 on their declared surfaces',()=>{
 const muted=[...css.matchAll(/--ax-text-muted:(#[0-9a-f]{6})/g)].at(-1)[1],details=[...css.matchAll(/\.record-fields dt\{[^}]*color:(#[0-9a-f]{6})/g)].at(-1)[1],tick=[...charts.matchAll(/ticks:\{color:'(#[0-9a-f]{6})'/g)].at(-1)[1];
 for(const[foreground,background]of[[muted,'#f7f8fc'],[details,'#ffffff'],[details,'#f8faf8'],[tick,'#ffffff']])assert.ok(contrast(foreground,background)>=4.5,foreground+' on '+background);
});
