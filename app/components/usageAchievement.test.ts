import { describe, expect, it } from 'vitest';
import { getUsageAchievement, type FeatureAvailability } from './usageAchievement';
import catalog from './usageFeatureCatalog.json';
import selectionMatrix from '../../docs/205_test-selection-matrix.json';

describe('feature usage achievement', () => {
  const features = [
    ...Array.from({ length: 10 }, (_, index) => ({ number: `F${index + 1}`, countsForTitle: true })),
    { number: 'sharing', countsForTitle: false },
    { number: 'device', countsForTitle: true },
  ];
  const availability = new Map<string, FeatureAvailability>(features.map(({ number }) => [number, 'available']));
  availability.set('device', 'unavailable');

  it.each([
    [0, undefined], [1, 'basic'], [4, 'basic'], [5, 'standard'],
    [7, 'standard'], [8, 'expert'], [9, 'expert'], [10, 'master'],
  ])('awards the right title after %i distinct features', (count, title) => {
    const used = new Set(features.slice(0, count).map(feature => feature.number));
    expect(getUsageAchievement(features, availability, used)).toMatchObject({ used: count, total: 10, pending: 0 });
    expect(getUsageAchievement(features, availability, used).title?.id).toBe(title);
  });

  it('waits for unknown connection state and ignores opt-in sharing and unavailable features', () => {
    const used = new Set(features.map(feature => feature.number));
    expect(getUsageAchievement(features, availability, used).title?.id).toBe('master');
    const unknown = new Map(availability);
    unknown.delete('device');
    expect(getUsageAchievement(features, unknown, used)).toMatchObject({ title: { id: 'expert' }, used: 10, total: 10, pending: 1 });
    const connected = new Map(availability);
    connected.set('device', 'available');
    used.delete('device');
    expect(getUsageAchievement(features, connected, used).title?.id).toBe('expert');
  });

  it('catalogues 71 unique entries and has no sharing or donation condition', () => {
    expect(catalog).toHaveLength(71);
    expect(catalog.map(feature => feature.name)).toEqual(selectionMatrix.features.map(feature => feature.feature));
    expect(new Set(catalog.map(feature => feature.number)).size).toBe(71);
    for (const name of ['機能利用分析（同意制）', '開発を支援する']) {
      expect(catalog.find(feature => feature.name === name)?.countsForTitle).toBe(false);
    }
  });
});
