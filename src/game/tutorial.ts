export const tutorialSteps = ['jump', 'grab', 'climb', 'launch', 'recall', 'relay'] as const;
export type TutorialStep = typeof tutorialSteps[number];
export type TutorialProgress = TutorialStep | 'complete';
export type TutorialAction = 'crossed' | 'grabbed' | 'released' | 'climbed' | 'launched' | 'recalled' | 'drone-lost' | 'relay-activated' | 'fall';

const transitions: Record<TutorialProgress, Partial<Record<TutorialAction, TutorialProgress>>> = {
  jump: { crossed: 'grab' },
  grab: { grabbed: 'climb' },
  climb: { climbed: 'launch', released: 'grab', fall: 'grab' },
  launch: { launched: 'recall' },
  recall: { recalled: 'relay', 'drone-lost': 'launch', fall: 'launch' },
  relay: { 'relay-activated': 'complete' },
  complete: {},
};

export function advanceTutorial(step: TutorialProgress, action: TutorialAction): TutorialProgress {
  return transitions[step][action] ?? step;
}
