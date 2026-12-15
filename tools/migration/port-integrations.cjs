// One-time source migration: replace SQLite-bound I/O with genuine async repository calls.
const fs=require('node:fs');
const parser=require('@babel/parser');
const traverse=require('@babel/traverse').default;
const generate=require('@babel/generator').default;
const t=require('@babel/types');
for(const file of ['apps/api/src/integrations/amazon.js','apps/api/src/integrations/google-sheets.js']){
 let source=fs.readFileSync(file,'utf8').replaceAll("require('../infrastructure/database')","require('../repositories/data.repository')").replaceAll("require('../infrastructure/settings')","require('../repositories/settings.repository')").replaceAll("require('../domain/logic')","require('@axel/domain')").replaceAll("require('../domain/importers')","require('@axel/domain/src/importers')");
 const ast=parser.parse(source,{sourceType:'script'});
 for(let pass=0;pass<20;pass++){
  let changed=false;
  const awaitCall=path=>{
   if(path.parentPath.isAwaitExpression())return;
   const owner=path.getFunctionParent();if(!owner)throw Error('Unexpected top-level I/O in '+file);
   if(!owner.node.async){owner.node.async=true;changed=true;}
   path.replaceWith(t.awaitExpression(path.node));changed=true;path.skip();
  };
  traverse(ast,{CallExpression:{exit(path){
   const c=path.node.callee;
   if(t.isMemberExpression(c)){
    const method=c.property.name;
    const obj=c.object;
    const prepared=t.isCallExpression(obj)&&t.isMemberExpression(obj.callee)&&obj.callee.property.name==='prepare'&&['get','run','all'].includes(method);
    const repository=t.isIdentifier(obj,{name:'store'})&&!['invalidate','parse'].includes(method)&&method!=='db';
    const settings=t.isIdentifier(obj,{name:'settings'})&&['get','set'].includes(method);
    const sheets=t.isIdentifier(obj,{name:'sheets'})&&['connection','connected','syncProducts','testConnection'].includes(method);
    if(prepared||repository||settings||sheets){awaitCall(path);return;}
    if(method==='map'&&path.node.arguments.some(arg=>(t.isArrowFunctionExpression(arg)||t.isFunctionExpression(arg))&&arg.async)){
     const parent=path.parentPath.node;
     if(t.isCallExpression(parent)&&t.isMemberExpression(parent.callee)&&t.isIdentifier(parent.callee.object,{name:'Promise'})&&['all','allSettled'].includes(parent.callee.property.name))return;
     const owner=path.getFunctionParent();if(!owner)throw Error('Unexpected async map');owner.node.async=true;
     path.replaceWith(t.awaitExpression(t.callExpression(t.memberExpression(t.identifier('Promise'),t.identifier('all')),[path.node])));changed=true;path.skip();return;
    }
   }
   if(t.isIdentifier(c)){
    const binding=path.scope.getBinding(c.name);
    const node=binding?.path.node;
    const fn=t.isFunctionDeclaration(node)?node:t.isVariableDeclarator(node)?node.init:null;
    if(fn?.async)awaitCall(path);
   }
  }}});
  if(!changed)break;
 }
 fs.writeFileSync(file,generate(ast,{comments:true,compact:false}).code+'\n');
}
