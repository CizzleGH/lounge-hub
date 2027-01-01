const test = require('node:test');
const assert = require('node:assert/strict');
const { neighbors, sanitize } = require('../src/hub.js');

test('navigation handles a partially filled final row', () => {
  assert.equal(neighbors(6,11,5,'down'),10);
  assert.equal(neighbors(6,11,6,'left'),6);
  assert.equal(neighbors(6,11,5,'right'),5);
  assert.equal(neighbors(6,11,0,'up'),-1);
  assert.equal(neighbors(4,11,10,'up'),6);
  assert.equal(neighbors(4,11,10,'right'),10);
});
test('preferences can only refer to unique known apps', () => {
  assert.deepEqual(sanitize(['a','a','b','../cmd'],['a','b']),['a','b']);
  assert.deepEqual(sanitize(null,['a']),[]);
});

test('startup only targets installed services and honors both opt-outs', () => {
  const {startupApps} = require('../src/hub.js');
  const ids = ['youtube','netflix','twitch'];
  assert.deepEqual(startupApps(ids,['youtube','youtube','unexpected','twitch'],true),['youtube','twitch']);
  assert.deepEqual(startupApps(ids,[],true),[]);
  assert.deepEqual(startupApps(ids,ids,false,{autoUpdates:true}),[]);
  assert.deepEqual(startupApps(ids,ids,true,{autoUpdates:false}),[]);
});

test('tiles reflect only real transfers including resumed updates', () => {
  const { transferEvent } = require('../src/hub.js');
  assert.equal(transferEvent({checking:'twitch'}),undefined);
  assert.equal(transferEvent({done:true}),undefined);
  assert.deepEqual(transferEvent({progress:'twitch',percent:0}),{id:'twitch',percent:0});
  assert.deepEqual(transferEvent({progress:'twitch',percent:64,resumed:true}),{id:'twitch',percent:64});
  for(const action of ['waiting','retry','unknown','update']){
    assert.deepEqual(transferEvent({package:{id:'twitch',action}}),{id:'twitch',complete:false});
  }
  assert.deepEqual(transferEvent({deferred:{id:'twitch',action:'current'}}),{id:'twitch',complete:true});
});

test('only managed apps offer uninstall and hidden portable copies can be restored', () => {
  const {localAction,startupApps}=require('../src/hub.js');
  const library={managed:['youtube'],hidden:['twitch']};
  const installed=['youtube','netflix'];
  assert.equal(localAction('youtube',installed,library),'uninstall');
  assert.equal(localAction('netflix',installed,library),'hide');
  assert.equal(localAction('twitch',installed,library),'restore');
  assert.equal(localAction('hulu',installed,library),null);
  assert.deepEqual(startupApps([...installed,'twitch'],installed,true,{}),installed);
});
