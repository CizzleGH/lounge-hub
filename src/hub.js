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

function startupApps(ids, installed, enabled, prefs) {
  return enabled && prefs?.autoUpdates !== false ? sanitize(installed, ids) : [];
}

// Track actual transfers separately from checks and queued apps. The grid
// can be rebuilt mid-download when the user changes tabs or favorites.
function transferEvent(event) {
  if(event.progress) return {id:event.progress, percent:Math.max(0,Math.min(100,event.percent))};
  const result=event.package||event.deferred;
  if(result) return {id:result.id, complete:result.action==='current'};
}

function localAction(id, installed, library) {
  if (installed.includes(id)) return library.managed.includes(id) ? 'uninstall' : 'hide';
  return library.hidden.includes(id) ? 'restore' : null;
}

function start({ apps, installed, prefs, version, autoCheck, library }) {
  const $ = id => document.getElementById(id);
  const ids = apps.map(a => a.id);
  const send = message => window.ipc?.postMessage(message);
  const state = {
    favorites: sanitize(prefs?.favorites, ids),
    recent: sanitize(prefs?.recent, ids),
    fullscreen: prefs?.fullscreen !== false,
    adaptive: prefs?.adaptive !== false,
    autoUpdates: prefs?.autoUpdates !== false,
  };
  const save = () => send('save:' + JSON.stringify(state));
  let tab = 'all', list = [], active = state.recent[0] || installed[0] || ids[0], timer;
  const tabs = [...document.querySelectorAll('nav button')];
  const sheet = $('sheet');
  const paths = {
    uninstall:'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
    hide:'M5 12h14',
    restore:'M3 4v6h6M3 10a9 9 0 1 1 2 8',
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
    $('status').textContent=ready?'Ready to launch':(packages.get(id)?.beta?'Beta available':'Available to install');
    $('open').innerHTML=ready?icon('open',true)+'Open app':icon('download')+'Install app';
    $('favorite').innerHTML=icon('star',pinned);
    $('favorite').setAttribute('aria-pressed',String(pinned));
    $('favorite').title=pinned?'Remove from favorites':'Add to favorites';
    $('favorite').setAttribute('aria-label',$('favorite').title);
  }
  const transfers=new Map();
  function paintTransfer(tile,id){
    const percent=transfers.get(id);
    let bar=tile.querySelector('.transfer');
    if(!bar){
      bar=document.createElement('span');
      bar.className='transfer';
      bar.setAttribute('aria-hidden','true');
      tile.append(bar);
    }
    bar.style.setProperty('--fraction',percent/100);
    tile.setAttribute('aria-description',(installed.includes(id)?'Updating':'Installing')+' '+percent+'%');
  }
  function showTransfer({id,percent,complete}){
    if(!ids.includes(id))return;
    const tile=$('tiles').querySelector('[data-id="'+id+'"]');
    if(percent!==undefined){
      transfers.set(id,percent);
      if(tile)paintTransfer(tile,id);
      return;
    }
    if(!transfers.delete(id)||!tile)return;
    const bar=tile.querySelector('.transfer');
    tile.removeAttribute('aria-description');
    if(!bar)return;
    if(!complete){bar.remove();return}
    bar.style.setProperty('--fraction',1);
    bar.classList.replace('transfer','finished');
    setTimeout(()=>bar.remove(),500);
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
      if(transfers.has(id))paintTransfer(b,id);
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
  const packages = new Map();
  let job, summary = '', promptId;
  const manager = $('manager');
  const packageButtons = new Map();
  const localButtons = new Map();
  const changedApps = new Set();
  const labels = {uninstall:'Uninstall', hide:'Remove', restore:'Restore'};
  let feedback = '';
  function confirmLocal(id) {
    const verb=localAction(id,installed,library);
    if(!verb)return;
    const name=byId(id).name;
    if(transfers.has(id)||(['copy','install','update'].includes(job?.op)&&job.pending.has(id))){
      feedback='Wait for the '+name+' download to finish and try again.';
      return refreshPanel();
    }
    const [title,description]={
      uninstall:['Uninstall Lounge for '+name+'?',
        'This deletes '+byId(id).file+' from the Hub’s Apps folder. Your sign-in, settings and any portable copies stay on this PC. You can reinstall from the tile.'],
      hide:['Remove '+name+' from the Hub?',
        'This keeps your portable app on disk and stops the Hub from launching or updating it. Choose Restore in Manage apps to use it again.'],
      restore:['Restore '+name+'?',
        'The Hub will use your existing portable app again. No download is needed.']
    }[verb];
    promptId=null;
    modal(title,description,[['Cancel'],[labels[verb],()=>send('local:'+verb+':'+id)]]);
  }
  function receiveLocal({id,verb,error}) {
    if(error){feedback=error;return;}
    feedback=byId(id).name+{uninstall:' uninstalled.',hide:' removed from the Hub. Your portable file is still on disk.',restore:' restored.'}[verb];
    if(verb!=='restore'){
      state.recent=state.recent.filter(key=>key!==id);
      save();
    }
    packages.delete(id);
    changedApps.add(id);
    if(manager.open&&!sheet.open)packageButtons.get(id).focus();
  }
  const byId = id => apps.find(a => a.id === id);
  const versionLabel = p => p?.version ? (p.beta ? 'Beta  ·  ' : '') + 'v' + p.version : '';
  const mb = bytes => (bytes / 1048576).toFixed(1) + ' MB';
  const statusFor = id => {
    const p = packages.get(id);
    if (job?.current === id) return job.checking ? 'Checking…' : 'Downloading  ' + job.percent + '%';
    if (job?.pending.has(id)) return 'Waiting…';
    if (!p) return installed.includes(id) ? 'Installed' : 'Available';
    return {waiting:'Close app to update',install:'Install',update:'Update',copy:'Install Hub copy',current:'Up to date',unknown:'Local build',retry:'Retry'}[p.action];
  };
  function refreshPanel() {
    const updates = eligible('update'), missing = eligible('install');
    $('updateAll').textContent='Update all' + (updates.length ? ' ('+updates.length+')' : '');
    $('installAll').textContent='Install all' + (missing.length ? ' ('+missing.length+')' : '');
    const partial=packages.size!==apps.length;
    $('updateAll').disabled=!!job || partial || !updates.length;
    $('installAll').disabled=!!job || partial || !missing.length;
    $('checkAll').disabled=!!job;
    $('refresh').ariaLabel='Manage apps'+(updates.length?', '+updates.length+' updates':'');
    $('refresh').classList.toggle('available',updates.length>0);
    const activeName=byId(job?.current)?.name;
    const waiting=eligible('waiting').length;
    const headline=waiting?'Waiting for open apps to close.':summary;
    $('report').textContent=job ? (job.checking?'Checking':'Downloading')+'  ·  '+(activeName||'Preparing')+'  ·  '+(job.count-job.pending.size)+' of '+job.count+(!job.checking?'  ·  '+job.percent+'%':'') :
      headline || (updates.length ? updates.length===1?'1 update available':updates.length+' updates available' : 'Choose an app to install, update or open.');
    if(feedback)$('report').textContent=feedback;
    for(const [id,b] of packageButtons){
      const local=localButtons.get(id);
      const action=localAction(id,installed,library);
      if(local.dataset.action!==(action||'')){
        if(!action&&document.activeElement===local)b.focus();
        local.hidden=!action;
        local.dataset.action=action||'';
        if(action){
          local.innerHTML=icon(action)+labels[action];
          local.setAttribute('aria-label',labels[action]+' '+byId(id).name+(action==='hide'?' from Hub':''));
        }
      }
      const p=packages.get(id);
      const detail=p?.error || (p?.action==='unknown'?'Unrecognized file. Move it out of the Apps folder to reinstall.':
        p?.action==='current'?'v'+p.local:
        p?.version? (p.local?'v'+p.local+'  →  ':'')+versionLabel(p)+'  ·  '+mb(p.bytes):
        (installed.includes(id)?'On this PC':'Windows x64'));
      b.querySelector('small').textContent=detail;
      b.querySelector('strong').textContent=statusFor(id);
      b.classList.toggle('attention',['update','install','retry'].includes(p?.action)&&!job);
      b.style.setProperty('--progress',job?.current===id?job.percent+'%':'0%');
    }
  }
  function eligible(op) {return apps.filter(a=>packages.get(a.id)?.action===op).map(a=>a.id)}
  function run(op,ids) {
    if(job||!ids.length)return;
    if(manager.querySelector('.bar').contains(document.activeElement))packageButtons.get(ids[0]).focus();
    if(!changedApps.size)feedback='';
    for(const id of ids)changedApps.delete(id);
    job={op,checking:op==='check'||op==='auto',count:ids.length,pending:new Set(ids),percent:0,failed:0,saved:0};
    summary='';
    refreshPanel();
    send('manage:'+op+':'+ids.join(','));
  }
  function confirmPackages(op,ids) {
    if(job||!ids.length)return;
    const list=ids.map(id=>packages.get(id));
    const beta=ids.filter(id=>packages.get(id)?.beta).map(id=>byId(id).name);
    const verb=op==='update'?'Update':'Install';
    const label=ids.length===1?byId(ids[0]).name:ids.length+' apps';
    const target=ids.length===1?' '+versionLabel(list[0]):'';
    const detail=mb(list.reduce((total,p)=>total+p.bytes,0))+' from GitHub. '+
      (beta.length&&ids.length>1?'Includes beta builds of '+beta.join(', ')+'. ':'')+
      'The Hub verifies each download and saves it in your local Apps folder. Portable copies stay untouched.';
    modal(verb+' '+label+target+'?',detail,[[verb,()=>run(op,ids)],['Cancel']]);
  }
  function selectPackage(id) {
    if(job?.op==='auto' && installed.includes(id)){
      manager.close();send('launch:'+id);return;
    }
    if(job)return;
    const p=packages.get(id);
    if(p?.action==='waiting')return;
    if(!p||p.action==='retry'){promptId=id;return run('check',[id])}
    if(p.action==='current'||p.action==='unknown'){
      manager.close();send('launch:'+id);return;
    }
    confirmPackages(p.action,[id]);
  }
  for(const {name,id} of apps){
    const b=document.createElement('button');
    b.innerHTML='<span class="badge"><img alt=""></span><span class="details"><b></b><small></small></span><strong></strong>';
    b.querySelector('img').src=logos.get(id);
    b.querySelector('img').className='logo '+id;
    b.querySelector('.badge').style.background=brands[id][0];
    b.querySelector('b').textContent=name;
    b.onclick=()=>selectPackage(id);
    packageButtons.set(id,b);
    const row=document.createElement('div');
    row.className='packageRow';
    const local=document.createElement('button');
    local.className='local';
    local.onclick=()=>confirmLocal(id);
    localButtons.set(id,local);
    row.append(b,local);
    $('packages').append(row);
  }
  function manage(id) {
    feedback='';
    refreshPanel();
    manager.showModal();
    const b=packageButtons.get(id||active);
    b.focus();
    b.scrollIntoView({block:'nearest'});
    if(job?.op==='auto')promptId=id;
    if(!job) {
      const missing=(id?[id]:ids).filter(key=>!packages.has(key)||packages.get(key)?.action==='retry');
      if(id) {
        if(!missing.length)return selectPackage(id);
        promptId=id;
      }
      if(missing.length)run('check',missing);
    }
  }
  manager.addEventListener('close',()=>{
    promptId=null;
    if(document.activeElement===document.body)
      ($('tiles').querySelector('[data-id="'+active+'"]')||$('open')).focus();
  });
  $('checkAll').onclick=()=>{packageButtons.get(active).focus();run('check',ids)};
  $('installAll').onclick=()=>confirmPackages('install',eligible('install'));
  $('updateAll').onclick=()=>confirmPackages('update',eligible('update'));
  $('dismiss').onclick=()=>manager.close();
  function managerInput(action,el) {
    if(action==='menu'||action==='back')return manager.close();
    if(action==='accept')return el.click();
    const items=[...packageButtons.values()];
    const controls=[...manager.querySelectorAll('.bar button:not(:disabled)')];
    const row=el.closest('.packageRow');
    if(row){
      const [primary,local]=row.children;
      if(action==='right') (el===primary&&!local.hidden?local:controls[0]).focus();
      else if(action==='left')primary.focus();
      else if(action==='up'&&primary===items[0])controls[0].focus();
      else if(action==='up'||action==='down')focusNext(items,primary,action==='up'?-1:1);
    }else if(action==='down'||action==='up')items[action==='down'?0:items.length-1].focus();
    else if(action==='left'||action==='right')focusNext(controls,el,action==='left'?-1:1);
  }
  function receivePackage(e){
    if(!job)return;
    if(e.checking||e.progress){
      job.checking=!!e.checking;
      job.current=e.checking||e.progress;
      job.percent=e.percent||0;
    }
    if(e.package) {
      const p=e.package;
      if(!changedApps.has(p.id))packages.set(p.id,p);
      job.pending.delete(p.id);
      job.current=null;
      if(p.error)job.failed++;
      if(e.saved)job.saved++;
      if(manager.open)hero(active);
    }
    if(e.done) {
      const auto=job.op==='auto';
      const success=auto ? (job.saved?job.saved+(job.saved===1?' app updated.':' apps updated.'):'') :
        (job.op==='check'?'':job.saved+' of '+job.count+' completed.');
      summary=e.error||success+
        (job.failed?' '+job.failed+' failed. Select Retry to check again.':'');
      if(!manager.open&&!auto)notice(summary||'Check complete');
      job=null;
      if(auto && manager.open) {
        const unchecked=(promptId?[promptId]:ids).filter(id=>!packages.has(id));
        if(unchecked.length)return run('check',unchecked);
      }
      if(promptId){
        const id=promptId;
        promptId=null;
        const op=packages.get(id)?.action;
        if(!e.error&&manager.open&&['install','update','copy'].includes(op))confirmPackages(op,[id]);
      }
      if(!sheet.open&&manager.open&&!manager.contains(document.activeElement))packageButtons.get(active).focus();
    }
    if(manager.open||e.done)refreshPanel();
  }
  function openApp(){
    if(job?.op==='update'&&job.pending.has(active))return notice('Update in progress. Please wait.');
    if(installed.includes(active))return send('launch:'+active);
    manage(active);
  }
  function scan(){send('refresh');manage()}

  function settings(){
    modal('Lounge Hub','Version '+version+'  ·  Apps open in their own windows.',[
      [state.fullscreen?'Switch to windowed mode':'Enter fullscreen',()=>send('fullscreen')],
      [state.adaptive?'Use a fixed background':'Match background to each app',()=>{state.adaptive=!state.adaptive;save();hero(active)}],
      ['Manage apps',scan],
      ...(autoCheck?[[state.autoUpdates?'Turn off app updates at launch':'Turn on app updates at launch',()=>{
        state.autoUpdates=!state.autoUpdates;
        save();
        notice(state.autoUpdates?'Apps will update at next launch.':'Automatic app updates off for future launches.');
      }]]:[]),
      ['Clear recent apps',()=>{state.recent=[];save();render()}],
      ['Exit Hub',()=>send('close')],['Back']
    ]);
  }
  window.receive=event=>{
    if(event.library)library=event.library;
    if(event.local)receiveLocal(event.local);
    const change=transferEvent(event);
    if(change)showTransfer(change);
    // Deferred downloads run between manager jobs, even with the panel closed.
    if(event.resumed)return;
    if(event.deferred){
      packages.set(event.deferred.id,event.deferred);
      summary=event.deferred.error||'';
      refreshPanel();
    }
    if(event.package||event.progress||event.checking||event.done)receivePackage(event);
    if(event.error&&!event.done)return notice(event.error);
    if('fullscreen' in event){state.fullscreen=event.fullscreen;save()}
    if(event.installed){
      const changed=installed.join()!==event.installed.join();
      installed=event.installed;
      if(changed){
        for (const [id,p] of packages) {
          if ((p.action==='install' && installed.includes(id)) || (p.local && !installed.includes(id))) packages.delete(id);
        }
        render(!manager.open&&!sheet.open);
        refreshPanel();
      }
      if(!$('message').hidden&&$('message').textContent.startsWith('Checking'))notice(installed.length+' apps found');
    }
    // An in-flight catalog check may have read the old file. Recheck only
    // affected apps when the worker is free before offering another install.
    if(event.local||event.library){
      if(manager.open)refreshPanel();
      if(manager.open&&!job&&changedApps.size)run('check',[...changedApps]);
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
    if(manager.open)return managerInput(action,el);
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
    $('hint').innerHTML=['Select','Favorite','Manage','Back'].map((name,i)=>'<span><kbd>'+labels[i]+'</kbd>'+name+'</span>').join('');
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
  $('refresh').innerHTML=icon('download')+'Manage apps';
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
  run('auto',startupApps(ids,installed,autoCheck,state));
}
if(typeof document!=='undefined')start(config);
else module.exports={neighbors,sanitize,startupApps,transferEvent,localAction};
