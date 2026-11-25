export type AchievementFeature = {
  number: string;
  countsForTitle: boolean;
};

export type FeatureAvailability = 'available' | 'unavailable' | 'unknown';

const titles = [
  { id: 'master', minimum: 100, ja: '俺の付箋マスター', en: 'Ore No Fusen Master' },
  { id: 'expert', minimum: 80, ja: 'EXPERT', en: 'EXPERT' },
  { id: 'standard', minimum: 50, ja: 'STANDARD', en: 'STANDARD' },
  { id: 'basic', minimum: 0, ja: 'BASIC', en: 'BASIC' },
] as const;

export function getUsageAchievement(
  features: readonly AchievementFeature[],
  availability: ReadonlyMap<string, FeatureAvailability>,
  confirmedUsage: ReadonlySet<string>,
) {
  const eligible = features.filter(feature =>
    feature.countsForTitle && availability.get(feature.number) !== 'unavailable');
  const pending = eligible.filter(feature => availability.get(feature.number) !== 'available').length;
  const used = eligible.filter(feature =>
    availability.get(feature.number) === 'available' && confirmedUsage.has(feature.number)).length;
  const total = eligible.length - pending;
  const title = used > 0
    ? titles.find(item => (item.id !== 'master' || pending === 0) && used * 100 >= eligible.length * item.minimum) ?? null
    : null;
  return { title, used, total, pending };
}
