import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { directorCuts, spectatorTargets } from '../src/components/replay3d/scene.ts';
import { readLook, paintKey, weaponClass } from '../src/components/replay3d/look.ts';

test('step through living players in stable side and id order, keeping the eliminated slot', () => {
  const a = { id: '1', team: 2, alive: true, yaw: 0 };
  const dead = { ...a, id: '2', alive: false };
  const b = { ...a, id: '3', yaw: null };
  const c = { ...a, id: '4', team: 3 };
  const unknown = { ...a, id: '5', team: 3, alive: null };
  const rows = [c, unknown, b, dead, a];
  assert.deepEqual(spectatorTargets(rows, '', 'director'), { previous: c, next: a });
  assert.deepEqual(spectatorTargets(rows, dead.id, 'follow'), { previous: a, next: b });
  assert.deepEqual(spectatorTargets(rows, dead.id, 'pov'), { previous: a, next: c });
  assert.deepEqual(spectatorTargets(rows.toReversed(), a.id, 'overview'), { previous: c, next: b });
  assert.deepEqual(spectatorTargets([b, c, dead], c.id, 'pov'), { previous: undefined, next: undefined });
  assert.deepEqual(spectatorTargets([], 'missing', 'pov'), { previous: undefined, next: undefined });
});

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
