import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {fileURLToPath} from 'node:url';
const root=path.dirname(fileURLToPath(import.meta.url));
const out=path.join(root,'dist');fs.mkdirSync(out,{recursive:true});
fs.cpSync(path.join(root,'src'),out,{recursive:true});fs.mkdirSync(path.join(out,'vendor'),{recursive:true});
fs.copyFileSync(path.resolve(root,'../../packages/domain/src/display-labels.mjs'),path.join(out,'components/display-labels-shared.js'));
fs.writeFileSync(path.join(out,'components/display-labels.js'),"export * from './display-labels-shared.js';\n");
if(process.env.AXEL_SHARE_ORIGIN){
 const origin=new URL(process.env.AXEL_SHARE_ORIGIN);
 if(!['http:','https:'].includes(origin.protocol)||origin.username||origin.password||origin.search||origin.hash||origin.pathname!=='/')throw Error('AXEL_SHARE_ORIGIN must be an HTTP(S) origin without credentials, path or query');
 const index=path.join(out,'index.html'),html=fs.readFileSync(index,'utf8');
 fs.writeFileSync(index,html.replace('</head>',`<meta name="axel-share-origin" content="${origin.origin}"></head>`));
}
fs.copyFileSync(path.resolve(root,'../../node_modules/@tabler/core/dist/css/tabler.rtl.min.css'),path.join(out,'vendor/tabler.rtl.min.css'));
fs.copyFileSync(path.resolve(root,'../../node_modules/chart.js/dist/chart.umd.min.js'),path.join(out,'vendor/chart.umd.min.js'));
fs.copyFileSync(path.resolve(root,'../../node_modules/chart.js/LICENSE.md'),path.join(out,'vendor/CHARTJS-LICENSE.md'));
fs.copyFileSync(path.resolve(root,'../../packages/domain/src/filter-presets.mjs'),path.join(out,'components/filter-presets-shared.js'));
fs.writeFileSync(path.join(out,'components/filter-presets.js'),"export * from './filter-presets-shared.js';\n");
fs.copyFileSync(path.resolve(root,'../../packages/domain/src/links.mjs'),path.join(out,'components/links-shared.js'));
fs.writeFileSync(path.join(out,'components/links-core.js'),"export * from './links-shared.js';\n");
// Cache busting: one version per build (hash of every built file). index.html (never cached) loads app.js and the CSS
// with ?v=<version>, and every relative module import carries the same ?v, so a deploy is fetched at once instead of
// browsers keeping the old files for hours. All imports of a module get the same URL, so it still loads once.
const files=[];(function walk(dir){for(const e of fs.readdirSync(dir,{withFileTypes:true})){const p=path.join(dir,e.name);if(e.isDirectory())walk(p);else files.push(p);}})(out);
const hash=crypto.createHash('sha256');for(const f of files.sort())hash.update(f.slice(out.length)).update(fs.readFileSync(f));
const version=hash.digest('hex').slice(0,10);
for(const f of files.filter(f=>f.endsWith('.js')&&!f.includes(path.sep+'vendor'+path.sep))){
 const text=fs.readFileSync(f,'utf8'),next=text.replace(/((?:\bfrom|\bimport)\s*['"])(\.{1,2}\/[^'"?]+\.js)(['"])/g,(m,a,spec,b)=>a+spec+'?v='+version+b);
 if(next!==text)fs.writeFileSync(f,next);
}
const indexFile=path.join(out,'index.html');
fs.writeFileSync(indexFile,fs.readFileSync(indexFile,'utf8').replace(/((?:href|src)=")(\/[^"?]+\.(?:css|js))(")/g,(m,a,url,b)=>a+url+'?v='+version+b));
console.log('Built web with local Tabler RTL assets · version '+version);
