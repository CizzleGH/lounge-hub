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
