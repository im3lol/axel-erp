import{test,after}from'node:test';import assert from'node:assert/strict';import{JSDOM}from'jsdom';import{mountMobileNavigation}from'../src/components/mobile-navigation.js';
const dom=new JSDOM('<aside id="navigation" aria-label="القائمة"><button data-close>Close</button><a href="#orders">Orders</a><div hidden><a href="#hidden">Hidden</a></div><a href="#inventory">Inventory</a></aside><div id="main"><button id="toggle">Menu</button><input></div><div id="overlay"></div>',{url:'https://mobile.test'}),doc=dom.window.document;
let resize;const media={matches:true,addEventListener(type,fn){resize=fn;},removeEventListener(){resize=null;}};dom.window.matchMedia=()=>media;
after(()=>dom.window.close());
test('mobile drawer traps keyboard focus, hides background, restores toggle focus and exposes its state',()=>{
 const sidebar=doc.querySelector('aside'),main=doc.querySelector('#main'),toggle=doc.querySelector('#toggle'),closeButton=doc.querySelector('[data-close]'),nav=mountMobileNavigation({sidebar,main,toggle,closeButton,overlay:doc.querySelector('#overlay'),window:dom.window,document:doc});
 assert.equal(sidebar.inert,true);assert.equal(main.inert,false);assert.equal(toggle.getAttribute('aria-controls'),'navigation');toggle.click();assert.equal(toggle.getAttribute('aria-expanded'),'true');assert.equal(sidebar.getAttribute('aria-modal'),'true');assert.equal(main.inert,true);assert.equal(doc.activeElement,closeButton);
 const last=sidebar.querySelector('a[href="#inventory"]');last.focus();doc.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}));assert.equal(doc.activeElement,closeButton);doc.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}));assert.equal(doc.activeElement,last);
 doc.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true}));assert.equal(main.inert,false);assert.equal(sidebar.inert,true);assert.equal(doc.activeElement,toggle);assert.equal(toggle.getAttribute('aria-expanded'),'false');
 toggle.click();media.matches=false;resize();assert.equal(sidebar.inert,false);assert.equal(main.inert,false);assert.equal(sidebar.hasAttribute('aria-modal'),false);nav.dispose();
});
test('choosing a route closes the drawer and disposal releases background interaction',()=>{
 media.matches=true;const sidebar=doc.querySelector('aside'),main=doc.querySelector('#main'),toggle=doc.querySelector('#toggle'),nav=mountMobileNavigation({sidebar,main,toggle,closeButton:doc.querySelector('[data-close]'),overlay:doc.querySelector('#overlay'),window:dom.window,document:doc});toggle.click();sidebar.querySelector('a[href="#orders"]').click();assert.equal(main.inert,false);assert.equal(toggle.getAttribute('aria-expanded'),'false');toggle.click();nav.dispose();assert.equal(main.inert,false);assert.equal(sidebar.inert,false);assert.equal(doc.body.classList.contains('sidebar-open'),false);
});
test('keyboard navigation skips hidden ancestors, closed details and disabled fields; resizing releases focus',()=>{
 media.matches=true;const sidebar=doc.querySelector('aside'),main=doc.querySelector('#main'),toggle=doc.querySelector('#toggle'),closeButton=doc.querySelector('[data-close]');
 sidebar.insertAdjacentHTML('beforeend','<details id="group"><summary>More pages</summary><button id="inside-group">Inside</button></details><div style="display:none"><button id="css-hidden">Hidden</button></div><fieldset disabled><button>Disabled</button></fieldset>');
 const nav=mountMobileNavigation({sidebar,main,toggle,closeButton,overlay:doc.querySelector('#overlay'),window:dom.window,document:doc});toggle.click();
 const back=()=>doc.dispatchEvent(new dom.window.KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}));back();assert.equal(doc.activeElement,sidebar.querySelector('summary'));
 const group=doc.querySelector('#group');group.open=true;closeButton.focus();back();assert.equal(doc.activeElement,doc.querySelector('#inside-group'));
 media.matches=false;resize();const current=sidebar.querySelector('a[href="#inventory"]');current.setAttribute('aria-current','page');current.focus();media.matches=true;resize();assert.equal(doc.activeElement,toggle);assert.equal(sidebar.inert,true);
 media.matches=false;resize();assert.equal(doc.activeElement,current);assert.equal(sidebar.inert,false);nav.dispose();
});
