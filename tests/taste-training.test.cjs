const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const js = ts.transpileModule(fs.readFileSync(path.join(root, 'src/lib/taste-training.ts'), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const trainingExports = {};
vm.runInNewContext(js, { exports: trainingExports, Math, Set });
const { inferTaste, nextTastePair, saltTrainingInsight } = trainingExports;
const trial = (chosen_side, left_ratio = 0.95, right_ratio = 1, difference_detected = false, confidence = 'high') => ({ dish_name: '番茄炒蛋', baseline_salt_g: 5, left_ratio, right_ratio, chosen_side, difference_detected, confidence });

test('starts at 95% of usual salt and keeps the comparison gap small', () => {
  const result = nextTastePair([], 5);
  assert.equal(result.stageRatio, 0.95);
  assert.ok(Math.abs(Math.abs(result.leftRatio - result.rightRatio) - 0.05) < 1e-9);
  assert.equal(result.leftSaltG + result.rightSaltG, 9.75);
  assert.equal(result.trials, 0);
});

test('only two consecutive unseen, accepted lower-salt trials lower the next weekly stage by 5%', () => {
  const onePass = nextTastePair([trial('left')], 5);
  const twoPasses = nextTastePair([trial('left'), trial('left')], 5);
  assert.equal(onePass.stageRatio, 0.95);
  assert.equal(onePass.stageSuccesses, 1);
  assert.equal(twoPasses.stageRatio, 0.9);
  assert.equal(twoPasses.stageSuccesses, 0);
});

test('detecting the difference or preferring the saltier sample resets progress', () => {
  const detected = nextTastePair([trial('left', 0.95, 1, true), trial('left')], 5);
  const saltier = nextTastePair([trial('right'), trial('right')], 5);
  assert.equal(detected.stageRatio, 0.95);
  assert.equal(detected.stageSuccesses, 1);
  assert.equal(saltier.stageRatio, 0.95);
  assert.equal(saltier.stageSuccesses, 0);
});

test('discrimination estimate uses detected differences, not preference answers', () => {
  const unseen = Array.from({ length: 8 }, () => trial('left', 0.95, 1, false));
  const detected = Array.from({ length: 8 }, () => trial('left', 0.8, 1, true));
  assert.equal(inferTaste(unseen).discriminationTrials, 8);
  assert.ok(inferTaste(unseen).threshold > inferTaste(detected).threshold);
  assert.equal(inferTaste(Array.from({ length: 8 }, () => ({ ...trial('left'), difference_detected: undefined }))).discriminationTrials, 0);
});

test('different A/B order remains randomized by alternating the generated pair', () => {
  const result = nextTastePair([trial('left')], 4);
  assert.equal(result.leftRatio, 1);
  assert.equal(result.rightRatio, 0.95);
});
