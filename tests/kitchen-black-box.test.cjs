const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const ts = require('typescript');
function load(name) {
  const exports = {};
  const js = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/lib', name + '.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  vm.runInNewContext(js, { exports, Math, Map, Set, Number });
  return exports;
}
const { reconstructIntake, DEFAULT_CONDIMENTS } = load('kitchen-black-box');
const { decodeWeightGrams, stableWeight } = load('kitchen-scale');
const event = (id, condimentId, grams) => ({ id, condimentId, beforeG: 500, afterG: 500 - grams, potName: '锅', source: 'manual', createdAt: '2026-01-01' });
test('aggregates repeated soy sauce and conserves portions including leftovers', () => {
  const r = reconstructIntake(DEFAULT_CONDIMENTS, [event('1', 'light-soy', 10), event('2', 'light-soy', 10), event('3', 'salt', 1)], [{ id: 'a', name: 'a', eatenG: 200 }, { id: 'b', name: 'b', eatenG: 100 }], 400);
  assert.equal(r.totals.sodiumMg, 1493);
  assert.equal(r.sodiumSources.length, 2);
  assert.equal(r.sodiumSources[0].amountG, 20);
  assert.equal(r.diners[0].sodiumMg, 746.5);
  assert.equal(r.unassignedG, 100);
});
test('over-allocation and absent weight do not report zero intake as known', () => {
  for (const weight of [0, 100]) {
    const r = reconstructIntake(DEFAULT_CONDIMENTS, [event('1', 'salt', 2)], [{ id: 'a', name: 'a', eatenG: 150 }], weight);
    assert.equal(r.allocationValid, false);
    assert.equal(r.diners[0].sodiumMg, null);
  }
});
test('unconfirmed or increasing bottle weights never contribute', () => {
  const r = reconstructIntake(DEFAULT_CONDIMENTS, [{ ...event('1', 'salt', 3), confirmed: false }, event('2', 'salt', -3)], [], 100);
  assert.equal(r.totals.sodiumMg, 0);
  assert.equal(r.confidence, 'low');
});
test('evaporation does not subtract sodium unless residue explicitly supplied', () => {
  const rows = [event('1', 'salt', 1)];
  assert.equal(reconstructIntake(DEFAULT_CONDIMENTS, rows, [], 100).totals.sodiumMg, 393);
  assert.equal(reconstructIntake(DEFAULT_CONDIMENTS, rows, [], 100, 10).totals.sodiumMg, 353.7);
});
test('Bluetooth SI, imperial, invalid and truncated packets', () => {
  const packet = new DataView(new ArrayBuffer(3));
  packet.setUint16(1, 0xd1f4, true); // 0.500 kg as IEEE-11073 SFLOAT
  assert.equal(decodeWeightGrams(packet), 500);
  packet.setUint8(0, 1);
  assert.equal(decodeWeightGrams(packet), 226.8);
  packet.setUint16(1, 0x07ff, true);
  assert.equal(decodeWeightGrams(packet), null);
  assert.equal(decodeWeightGrams(new DataView(new ArrayBuffer(1))), null);
});
test('stable reading rejects drift and insufficient observation time', () => {
  assert.equal(stableWeight([0, 300, 600, 900].map(time => ({ time, grams: 500 }))), 500);
  assert.equal(stableWeight([0, 300, 600, 900].map((time, i) => ({ time, grams: 500 + i * 2 }))), null);
});
