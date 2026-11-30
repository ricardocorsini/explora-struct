import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceTutorial, tutorialSteps } from '../src/game/tutorial.ts';

test('o treino exige cruzar, agarrar, subir, pilotar e ativar o relé nessa ordem', () => {
  const actions = ['crossed', 'grabbed', 'climbed', 'launched', 'recalled', 'relay-activated'];
  const stages = [...tutorialSteps, 'complete'];
  for (const [index, expected] of actions.entries()) {
    assert.equal(advanceTutorial(stages[index], expected), stages[index + 1]);
    for (const other of actions.filter(action => action !== expected))
      assert.equal(advanceTutorial(stages[index], other), stages[index]);
  }
  assert.equal(advanceTutorial('complete', 'relay-activated'), 'complete');
});

test('soltar a borda ou perder o drone pede repetir a manobra, sem falsear o treino', () => {
  assert.equal(advanceTutorial('climb', 'released'), 'grab');
  assert.equal(advanceTutorial('climb', 'fall'), 'grab');
  assert.equal(advanceTutorial('recall', 'drone-lost'), 'launch');
  assert.equal(advanceTutorial('recall', 'fall'), 'launch');
  assert.equal(advanceTutorial('relay', 'fall'), 'relay');
});
