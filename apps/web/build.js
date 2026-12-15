import fs from 'node:fs';
import path from 'node:path';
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
console.log('Built web with local Tabler RTL assets');
