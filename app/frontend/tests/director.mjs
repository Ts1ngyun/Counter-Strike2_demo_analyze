import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { directorCuts } from '../src/components/replay3d/scene.ts';
import { readLook, paintKey, weaponClass } from '../src/components/replay3d/look.ts';

test('director holds observed action across bursts and falls back to a single observed subject', () => {
  const a = { x: 10, y: 4, z: -2 },
    b = { x: 310, y: 0, z: 4 };
  const death = {
    event_name: 'player_death',
    event_id: 'first',
    tick: 100,
    attacker_steamid: 'a',
    user_steamid: 'b',
    attacker_position: a,
    subject_position: b,
  };
  const later = { ...death, tick: 240, event_id: 'second', attacker_position: undefined };
  const bomb = { event_name: 'bomb_planted', event_id: 'plant', tick: 400, ...a };
  const cuts = directorCuts([bomb, later, { ...death, tick: 101 }, death], 1 / 64, 'a');
  assert.deepEqual(
    cuts.map((c) => [c.mode, c.anchor.key, c.end]),
    [
      ['engagement', 'first', 228],
      ['event', 'second', 368],
      ['event', 'plant', 528],
    ],
  );
  assert.deepEqual(cuts[0].anchor.position, { x: 160, y: 2, z: 1 });
  assert.equal(directorCuts([death, bomb], 1 / 64, 'spectator').length, 1);
  assert.deepEqual(directorCuts([death], null, ''), []);
});

test('loadout migration handles missing or invalid local art independently', () => {
  const k = paintKey('a', 'USP-S');
  const value = {
    sky: 'panorama',
    panorama: 'https://outside.invalid/image.jpg',
    paints: { [k]: { finish: 'glacier', decal: 'custom', image: 'https://outside.invalid/decal.png' } },
  };
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: () => JSON.stringify(value) },
    });
    const look = readLook('demo');
    assert.equal(look.sky, 'studio');
    assert.equal(look.format, 'fit');
    assert.equal(look.paints[k].decal, 'none');
    assert.equal(look.paints[k].finish, 'glacier');
    assert.equal(look.paints[k].image, undefined);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else delete globalThis.localStorage;
  }
  assert.equal(weaponClass('USP-S'), 'short');
  assert.equal(weaponClass('AK-47'), 'long');
  assert.equal(weaponClass('flashbang'), null);
  assert.equal(weaponClass(null), null);
});
