import test from 'node:test';
import assert from 'node:assert/strict';

test('formatElapsedSeconds renders AM1 elapsed seconds with trimmed millisecond precision', async t => {
  for (const [seconds, expected] of [
    [0, '0'],
    [0.24080645800000003, '0.241'],
    [5.054544057999999, '5.055'],
    [5, '5'],
    [5.9996, '6'],
    [120, '120'],
    [600, '600'],
  ]) {
    await t.test(`${seconds} -> ${expected}`, async () => {
      const { formatElapsedSeconds } = await import('../dist/elapsed.js');
      assert.equal(formatElapsedSeconds(seconds), expected);
    });
  }
});
