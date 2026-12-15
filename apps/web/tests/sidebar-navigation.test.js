import {test,after} from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
const dom=new JSDOM('<nav></nav>',{url:'https://sidebar.test'});
Object.assign(globalThis,{document:dom.window.document,localStorage:dom.window.localStorage});
const {mountSidebarNavigation}=await import('../src/components/sidebar-navigation.js');
after(()=>dom.window.close());
test('sidebar keeps daily links unique, reveals active routes and remembers groups per user',()=>{
 const root=document.querySelector('nav'),user={id:1,role:'owner',canDashboard:true};localStorage.clear();
 let nav=mountSidebarNavigation(root,{user});
 for(const route of ['overview','inventory','orders','notifications'])assert.equal(root.querySelectorAll('[data-nav="'+route+'"]').length,1);
 assert.equal(root.querySelectorAll('#notification-count').length,1);
 assert.ok([...root.querySelectorAll('.nav-section>div')].every(panel=>panel.hidden));
 nav.setActive('users');const section=root.querySelector('[data-nav="users"]').closest('.nav-section'),toggle=section.querySelector('button');
 assert.equal(section.querySelector('div').hidden,false);assert.equal(toggle.getAttribute('aria-expanded'),'true');assert.equal(root.querySelector('[aria-current="page"]').dataset.nav,'users');
 toggle.click();assert.equal(section.querySelector('div').hidden,true);toggle.click();
 nav=mountSidebarNavigation(root,{user});assert.equal(root.querySelector('[data-nav="users"]').closest('div').hidden,false);
 nav.setActive('orders');assert.equal(root.querySelectorAll('[aria-current="page"]').length,1);
 mountSidebarNavigation(root,{user:{...user,id:2}});assert.ok([...root.querySelectorAll('.nav-section>div')].every(panel=>panel.hidden));
});
test('groups retain existing role and financial visibility and work without writable preferences',()=>{
 const root=document.querySelector('nav');mountSidebarNavigation(root,{user:{id:3,role:'member',canDashboard:false},storage:{getItem(){throw Error('disabled');},setItem(){throw Error('disabled');}}});
 for(const route of ['users','workspaces','integrations','amazon-events','dashboard','goods','monthly','transactions'])assert.equal(root.querySelector('[data-nav="'+route+'"]'),null);
 assert.ok(root.querySelector('[data-nav="account"]'));const toggle=root.querySelector('[data-nav-group]');toggle.click();assert.equal(toggle.getAttribute('aria-expanded'),'true');
});
