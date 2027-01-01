'use strict';

function neighbors(cols, count, index, direction) {
  if (direction === 'left' && index % cols) return index - 1;
  if (direction === 'right' && (index + 1) % cols && index + 1 < count) return index + 1;
  if (direction === 'up') return index >= cols ? index - cols : -1;
  if (direction === 'down' && (Math.floor(index / cols) + 1) * cols < count)
    return Math.min(index + cols, count - 1);
  return index;
}

function sanitize(list, ids) {
  return Array.isArray(list) ? [...new Set(list)].filter(id => ids.includes(id)) : [];
}

function start({ apps, installed, prefs, version }) {
  const $ = id => document.getElementById(id);
  const ids = apps.map(a => a.id);
  const send = message => window.ipc?.postMessage(message);
  const state = {
    favorites: sanitize(prefs?.favorites, ids),
    recent: sanitize(prefs?.recent, ids),
    fullscreen: prefs?.fullscreen !== false,
    adaptive: prefs?.adaptive !== false,
  };
  const save = () => send('save:' + JSON.stringify(state));
  let tab = 'all', list = [], active = state.recent[0] || installed[0] || ids[0], timer;
  const tabs = [...document.querySelectorAll('nav button')];
  const sheet = $('sheet');
  const paths = {
    refresh:'M20 5v6h-6M20 11a8 8 0 1 0-2 6',
    options:'M3 7h4m4 0h10M3 17h10m4 0h4M7 4v6h4V4ZM13 14v6h4v-6Z',
    open:'M6 4v16l14-8Z',
    star:'M12 2l3 6 7 1-5 5 1.2 7-6.2-3.3L5.8 21 7 14 2 9l7-1Z',
    download:'M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4',
  };
  const icon = (id, fill=false, cls='') => '<svg aria-hidden="true" class="'+cls+'" viewBox="0 0 24 24" fill-rule="evenodd" fill="'+(fill?'currentColor':'none')+'" stroke="'+(fill?'none':'currentColor')+'" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[id]+'"/></svg>';
  // Artwork travels in the executable. Use image elements so brands cannot
  // inject styles into the dashboard or depend on the network at launch.
  const logos = new Map(apps.map(a => [a.id, 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(a.artwork)]));
  const brands = {
    youtube:['#0f0f0f','#ff0033'],
    netflix:['#080808','#e50914'],
    'disney-plus':['#043c49','#43d6d6'],
    crunchyroll:['#ff640a','#ff640a'],
    twitch:['#9146ff','#9146ff'],
    spotify:['#121212','#1ed760'],
    'prime-video':['#0779ff','#0779ff'],
    'hbo-max':['#000000','#ececf3'],
    hulu:['#061814','#1ce783'],
    kick:['#0b0e0f','#53fc18'],
    'apple-tv':['#19191b','#f5f5f7'],
  };
  const selected = () => apps.find(a => a.id === active);
  function notice(text) {
    clearTimeout(timer);
    $('message').textContent=text;
    $('message').hidden=false;
    timer=setTimeout(()=>$('message').hidden=true,2400);
  }
  function hero(id) {
    active=id;
    const ready=installed.includes(id), pinned=state.favorites.includes(id);
    document.documentElement.style.setProperty('--glow',state.adaptive?brands[id][1]:'#91a2ff');
    $('title').textContent=selected().name;
    $('status').classList.toggle('ready', ready);
    $('status').textContent=ready?'Ready to launch':'Available on GitHub';
    $('open').innerHTML=ready?icon('open',true)+'Open app':icon('download')+'Get app';
    $('favorite').innerHTML=icon('star',pinned);
    $('favorite').setAttribute('aria-pressed',String(pinned));
    $('favorite').title=pinned?'Remove from favorites':'Add to favorites';
    $('favorite').setAttribute('aria-label',$('favorite').title);
  }
  function render(focus=true,index=0) {
    const group=tab==='all'?ids:state[tab];
    list=group.map(id=>apps.find(a=>a.id===id));
    tabs.forEach(b=>b.setAttribute('aria-current',String(b.dataset.tab===tab)));
    const grid=$('tiles');
    grid.replaceChildren();
    for(const {id,name} of list){
      const b=document.createElement('button');
      const [bg]=brands[id];
      b.className='tile';
      b.dataset.id=id;
      b.setAttribute('aria-label',name+(installed.includes(id)?'':' · Get app'));
      b.style.setProperty('--bg',bg);
      b.innerHTML='<img class="logo '+id+'" alt="" src="'+logos.get(id)+'">'+
        (state.favorites.includes(id)?icon('star',true,'mark'):'')+
        (installed.includes(id)?'':icon('download',false,'missing'));
      b.onfocus=()=>hero(id);
      b.onclick=()=>{hero(id);openApp();};
      grid.append(b);
    }
    if(!group.length){
      const empty=tab==='favorites'?['No favorites yet','Press X on an app to pin it here.']:['Your recent apps','Apps you launch here will appear in this row.'];
      grid.innerHTML='<div class="empty"><h2>'+empty[0]+'</h2><p>'+empty[1]+'</p><button>Browse all apps</button></div>';
      grid.querySelector('button').onclick=()=>switchTab('all');
      if(focus)grid.querySelector('button').focus();
    }
    $('total').textContent=installed.length+' of '+apps.length+' installed';
    hero(group.includes(active)?active:group[Math.min(index,group.length-1)]||active);
    if(focus&&group.length)grid.children[group.indexOf(active)].focus();
  }
  function switchTab(id,focus=true){tab=id;render(focus);}
  function pin(){
    const index=list.findIndex(app=>app.id===active);
    const {name}=selected();
    const pinned=state.favorites.includes(active);
    state.favorites=pinned?state.favorites.filter(id=>id!==active):[active,...state.favorites];
    save();
    render(true,Math.max(index,0));
    notice(name+(pinned?' removed from favorites':' added to favorites'));
  }
  function modal(title,description,options){
    sheet.querySelector('h2').textContent=title;
    sheet.querySelector('p').textContent=description;
    const choices=$('choices');
    choices.replaceChildren();
    for(const [text,action] of options){
      const b=document.createElement('button');
      b.textContent=text;
      b.onclick=()=>{sheet.close();action?.()};
      choices.append(b);
    }
    sheet.showModal();
    choices.firstChild.focus();
  }
  function openApp(){
    const {id,name,file}=selected();
    if(installed.includes(id))return send('launch:'+id);
    modal('Get Lounge for '+name,'Save '+file+' next to the Hub EXE, then choose Rescan apps.',[
      ['View releases on GitHub',()=>send('releases:'+id)],['Rescan apps',scan],['Cancel']
    ]);
  }
  function scan(){send('refresh');notice('Checking for Lounge apps…')}
  function settings(){
    modal('Lounge Hub','Version '+version+'  ·  Apps open in their own windows.',[
      [state.fullscreen?'Switch to windowed mode':'Enter fullscreen',()=>send('fullscreen')],
      [state.adaptive?'Use a fixed background':'Match background to each app',()=>{state.adaptive=!state.adaptive;save();hero(active)}],
      ['Rescan apps',scan],
      ['Clear recent apps',()=>{state.recent=[];save();render()}],
      ['Exit Hub',()=>send('close')],['Back']
    ]);
  }
  window.receive=event=>{
    if(event.error)return notice(event.error);
    if('fullscreen' in event){state.fullscreen=event.fullscreen;save()}
    if(event.installed){
      const changed=installed.join()!==event.installed.join();
      installed=event.installed;
      if(changed)render(!sheet.open);
      if(!$('message').hidden&&$('message').textContent.startsWith('Checking'))notice(installed.length+' apps found');
    }
    if(ids.includes(event.launched)){
      state.recent=[event.launched,...state.recent.filter(id=>id!==event.launched)];
      save();
      notice('Opening '+apps.find(a=>a.id===event.launched).name+'…');
      if(tab==='recent')render();
    }
  };
  function focusNext(row,el,step){
    row[Math.max(0,Math.min(row.length-1,row.indexOf(el)+step))]?.focus();
  }
  function input(action){
    const el=document.activeElement;
    const left=action==='left',right=action==='right',up=action==='up',down=action==='down';
    if(sheet.open){
      if(action==='back'||action==='menu')sheet.close();
      else if(action==='accept')el.click();
      else if(up||down)focusNext([...$('choices').children],el,up?-1:1);
      return;
    }
    const grid=$('tiles');
    const row=[...tabs,$('refresh'),$('options')];
    const tile=()=>grid.querySelector('[data-id="'+active+'"]')||grid.querySelector('button');
    if(action==='back'){
      if(tab!=='all')switchTab('all');
      else if(!grid.contains(el))tile()?.focus();
      else modal('Exit Lounge Hub?','Other Lounge apps will stay open.',[['Stay'],['Exit Hub',()=>send('close')]]);
    }else if(action==='accept')el.click();
    else if(action==='menu')settings();
    else if(action==='refresh')scan();
    else if(action==='pin')pin();
    else if(action==='full')send('fullscreen');
    else if(action==='prev'||action==='next'){
      const i=tabs.findIndex(b=>b.dataset.tab===tab);
      switchTab(tabs[(i+(action==='next'?1:2))%3].dataset.tab);
    }else if(row.includes(el)){
      if(down)$('open').focus();
      else if(left||right)focusNext(row,el,left?-1:1);
    }else if(el.closest('.actions')){
      if(up)tabs.find(b=>b.dataset.tab===tab).focus();
      else if(down)tile()?.focus();
      else if(left||right)$(left?'open':'favorite').focus();
    }else if(el.classList.contains('tile')){
      const cols=getComputedStyle(grid).gridTemplateColumns.split(' ').length;
      const dest=neighbors(cols,list.length,[...grid.children].indexOf(el),action);
      (dest<0?$('open'):grid.children[dest]).focus();
    }else if(up)$('open').focus();
    else tile()?.focus();
  }
  function hints(gamepad){
    const labels=gamepad?['A','X','Y','B']:['Enter','F','R','Esc'];
    $('hint').innerHTML=['Select','Favorite','Rescan','Back'].map((name,i)=>'<span><kbd>'+labels[i]+'</kbd>'+name+'</span>').join('');
  }
  let padMode=false;
  window.addEventListener('keydown',e=>{
    if(e.ctrlKey||e.altKey||e.metaKey)return;
    if(padMode){padMode=false;hints(false)}
    const action={arrowup:'up',arrowdown:'down',arrowleft:'left',arrowright:'right',enter:'accept',escape:'back',f:'pin',r:'refresh',f10:'menu',f11:'full',pageup:'prev',pagedown:'next'}[e.key.toLowerCase()];
    if(action){e.preventDefault();if(!e.repeat||e.key.startsWith('Arrow'))input(action)}
  });
  const held=new Map();
  const keys={0:'accept',1:'back',2:'pin',3:'refresh',4:'prev',5:'next',9:'menu',12:'up',13:'down',14:'left',15:'right'};
  let lock=true;
  function poll(){
    const pad=document.hasFocus()&&!document.hidden&&Array.from(navigator.getGamepads?.()||[]).find(p=>p?.mapping==='standard');
    if(!pad){lock=true;held.clear();setTimeout(poll,220);return}
    const [x,y]=pad.axes;
    const stick=Math.max(Math.abs(x),Math.abs(y))<.58?'':Math.abs(x)>Math.abs(y)?x>0?'right':'left':y>0?'down':'up';
    if(lock)lock=!!stick||pad.buttons.some(b=>b.pressed);
    if(!lock)for(const [i,key] of Object.entries(keys)){
      if(!pad.buttons[i]?.pressed&&stick!==key){held.delete(key);continue}
      const now=performance.now();
      if((held.get(key)||0)>now)continue;
      if(!padMode){padMode=true;hints(true)}
      held.set(key,Number(i)>=12?now+(held.has(key)?140:360):Infinity);
      input(key);
    }
    requestAnimationFrame(poll);
  }
  $('open').onclick=openApp;
  $('favorite').onclick=pin;
  $('refresh').innerHTML=icon('refresh');
  $('refresh').onclick=scan;
  $('options').innerHTML=icon('options');
  $('options').onclick=settings;
  tabs.forEach(b=>b.onclick=()=>switchTab(b.dataset.tab));
  document.addEventListener('pointermove',e=>{
    if((e.movementX||e.movementY)&&!sheet.open)e.target.closest('button')?.focus();
  });
  const clock=()=>$('clock').textContent=new Date().toLocaleTimeString([], {hour:'numeric',minute:'2-digit'});
  clock();setInterval(clock,15000);
  hints(false);render();poll();
}
if(typeof document!=='undefined')start(config);
else module.exports={neighbors,sanitize};
