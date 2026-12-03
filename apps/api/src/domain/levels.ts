export interface LevelProgress {
  level: number;
  xpProgress: number;
  xpRequired: number;
}

export function getLevelProgress(experiencePoints: number): LevelProgress {
  const xp = Number.isFinite(experiencePoints)
    ? Math.max(0, Math.floor(experiencePoints))
    : 0;

  let level = 0;
  let currentLevelThreshold = 0;
  let nextLevelThreshold = 10;

  while (xp >= nextLevelThreshold) {
    level += 1;
    currentLevelThreshold = nextLevelThreshold;
    nextLevelThreshold = nextLevelThreshold * 2 + 25;
  }

  return {
    level,
    xpProgress: xp - currentLevelThreshold,
    xpRequired: nextLevelThreshold - currentLevelThreshold,
  };
}
