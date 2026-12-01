'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createInitialState, applyMutation } = require('../api/_lib/modelEngine');
const { createAppServer } = require('../dev-server');

test('modelEngine initializes x=10, y=20, z=20 and validates empty/negative/boolean inputs', () => {
  const s = createInitialState('unit-test');
  assert.equal(s.total, 50);
  assert.deepEqual(
    s.items.map((i) => [i.label, i.value, i.percentage]),
    [
      ['x', 10, 20],
      ['y', 20, 40],
      ['z', 20, 40]
    ]
  );

  assert.equal(applyMutation(s, 'updateValue', { id: 'item-x', value: '' }).ok, false);
  assert.equal(applyMutation(s, 'updateValue', { id: 'item-x', value: true }).ok, false);
  assert.equal(applyMutation(s, 'updateValue', { id: 'item-x', value: -5 }).ok, false);
  assert.equal(applyMutation(s, 'addItem', { label: 'w', value: '' }).ok, false);
  assert.equal(applyMutation(s, 'stepValue', { id: 'item-x', delta: '' }).ok, false);

  const m1 = applyMutation(s, 'updateValue', { id: 'item-x', value: 20 }, 'ModelSheet');
  assert.equal(m1.ok, true);
  assert.equal(m1.state.total, 60);
  assert.equal(m1.state.version, 2);

  const m2 = applyMutation(m1.state, 'addItem', { label: 'w', value: 40 }, 'ModelSheet');
  assert.equal(m2.ok, true);
  assert.equal(m2.state.items.length, 4);
  assert.equal(m2.state.total, 100);
});

test('Root redirect (/ -> /model), routes (/model, /view1, /view2), and /api/model sync', async () => {
  const server = createAppServer();
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;
  const sheet = `test-${Date.now()}`;

  try {
    // 1. Verify / redirects to /model preserving query string
    const redir = await fetch(`${base}/?sheet=${sheet}`, { redirect: 'manual' });
    assert.equal(redir.status, 307);
    assert.equal(redir.headers.get('location'), `/model?sheet=${sheet}`);

    // 2. Verify /model, /view1, /view2 serve 200 OK without log panels
    for (const route of ['/model', '/view1', '/view2']) {
      const resp = await fetch(`${base}${route}`);
      assert.equal(resp.status, 200, `${route} must return 200`);
      const html = await resp.text();
      assert.equal(html.includes('events-panel'), false, `${route} should not have logs section`);
    }

    // 3. Malformed JSON returns 400
    const badJson = await fetch(`${base}/api/model?sheet=${sheet}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad'
    });
    assert.equal(badJson.status, 400);

    // 4. Client A (/model) loads initial sheet
    const rInit = await fetch(`${base}/api/model?sheet=${sheet}&since=0`);
    assert.equal(rInit.status, 200);
    const dInit = await rInit.json();
    assert.equal(dInit.changed, true);
    assert.equal(dInit.state.total, 50);

    // 5. Unchanged mutation still returns storageMode
    const rUnchanged = await fetch(`${base}/api/model?sheet=${sheet}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sheet,
        action: 'updateValue',
        payload: { id: 'item-x', value: 10 },
        source: 'Test'
      })
    });
    const dUnchanged = await rUnchanged.json();
    assert.equal(dUnchanged.unchanged, true);
    assert.ok(dUnchanged.storageMode);

    // 6. Client B (/view1) polls with since=version -> unchanged
    const rSame = await fetch(`${base}/api/model?sheet=${sheet}&since=${dInit.state.version}`);
    const dSame = await rSame.json();
    assert.equal(dSame.changed, false);

    // 7. Client B (PieController) steps y by +10 -> 30
    const rMut1 = await fetch(`${base}/api/model?sheet=${sheet}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sheet,
        action: 'stepValue',
        payload: { id: 'item-y', delta: 10 },
        source: 'PieController(/view1)'
      })
    });
    const dMut1 = await rMut1.json();
    assert.equal(dMut1.ok, true);
    assert.equal(dMut1.state.total, 60);

    // 8. Client C (/view2) sees update when polling with old version
    const rPoll2 = await fetch(`${base}/api/model?sheet=${sheet}&since=${dInit.state.version}`);
    const dPoll2 = await rPoll2.json();
    assert.equal(dPoll2.changed, true);
    assert.equal(dPoll2.state.items[1].value, 30);

    // 9. Client C (BarController) updates z -> 40 (10 + 30 + 40 = 80)
    const rMut2 = await fetch(`${base}/api/model?sheet=${sheet}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sheet,
        action: 'updateValue',
        payload: { id: 'item-z', value: 40 },
        source: 'BarController(/view2)'
      })
    });
    const dMut2 = await rMut2.json();
    assert.equal(dMut2.ok, true);
    assert.equal(dMut2.state.total, 80);

    // 10. Client A (/model) imports CSV rows via replaceSheet
    const rCsv = await fetch(`${base}/api/model?sheet=${sheet}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sheet,
        action: 'replaceSheet',
        payload: { items: [{ label: 'Sales, Q1', value: 25 }, { label: 'Ops', value: 75 }] },
        source: 'ModelSheet(CSV Import)'
      })
    });
    const dCsv = await rCsv.json();
    assert.equal(dCsv.ok, true);
    assert.equal(dCsv.state.items.length, 2);
    assert.equal(dCsv.state.total, 100);
    assert.equal(dCsv.state.items[0].label, 'Sales, Q1');
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
