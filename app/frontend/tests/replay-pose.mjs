import {strict as assert} from 'node:assert';
import {test} from 'node:test';
import {blendPoses} from '../src/replay/playbackPose.ts';

const state = {tick:100, player_id:'76561199800092351', is_alive:true, team_num:3, X:0, Y:5, Z:10, yaw:179, pitch:0, duck_amount:0, health:100};
const next = {...state, tick:108, X:8, Y:9, Z:20, yaw:-179, pitch:8, duck_amount:1, health:62};

test('only the moving pose blends; discrete observations and their tick stay anchored', () => {
  const {rows, endTick} = blendPoses([state], [next], 104, 1/64, 8);
  assert.equal(endTick,108);
  assert.deepEqual(rows[0], {...state, X:4, Y:7, Z:15, yaw:180, pitch:4, duck_amount:.5});
});

test('missing player, death, team changes, teleports and long gaps retain their observed pose', () => {
  for (const end of [{...next, player_id:'1'}, {...next, is_alive:false}, {...next, team_num:2}, {...next, X:4000}, {...next, tick:120}, {...next, Z:null}]) {
    assert.deepEqual(blendPoses([state], [end], 104, 1/64, 8), {rows:[state], endTick:undefined});
  }
  assert.equal(blendPoses([state], [], 104, 1/64, 8).endTick,undefined);
  assert.equal(blendPoses([state], [next], 108, 1/64, 8).endTick,undefined);
});
