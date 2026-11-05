const { test } = require('node:test');
const assert = require('node:assert/strict');
const v = require('../src/validation');
test('validação monetária rejeita infinito, negativos e centavos inválidos', () => {
  for (const x of [Infinity, 'Infinity', -1, '', null, '1.001', {}, true]) assert.equal(v.money(x), false);
  for (const x of ['0.01', 12.34, '100']) assert.equal(v.money(x), true);
});
test('datas civis e períodos respeitam limites e anos bissextos', () => {
  assert.equal(v.date('2026-02-30'), false);
  assert.equal(v.date('2024-02-29'), true);
  assert.deepEqual(v.period({ ano: 2024, mes: 2 }), { ano: 2024, mes: 2, de: '2024-02-01', ate: '2024-02-29' });
  for (const q of [{ ano: 'abc' }, { mes: 13 }, { ano: 0 }, { mes: -1 }]) assert.throws(() => v.period(q));
});
