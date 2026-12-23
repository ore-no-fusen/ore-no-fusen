import { afterEach, expect, it, vi } from 'vitest';
import { DISCORD_INGEST_TARGET_STORAGE_KEY, getDiscordIngestApiBaseUrl, getDiscordIngestTarget } from './discordReplyIngest';

afterEach(() => {
  localStorage.clear();
  vi.unstubAllEnvs();
});

it('手動取り込み先は開発版でも設定に従って切り替わる', () => {
  vi.stubEnv('NODE_ENV', 'development');
  localStorage.setItem(DISCORD_INGEST_TARGET_STORAGE_KEY, 'production');
  expect(getDiscordIngestTarget(localStorage)).toBe('production');
  expect(getDiscordIngestApiBaseUrl()).toBe('https://ore-no-fusen.vercel.app/api/feedback');
  localStorage.setItem(DISCORD_INGEST_TARGET_STORAGE_KEY, 'development');
  expect(getDiscordIngestTarget(localStorage)).toBe('development');
  expect(getDiscordIngestApiBaseUrl()).toBe('https://ore-no-fusen-git-develop-uch54s-projects.vercel.app/api/feedback');
});

it('設定がない開発版では開発環境を選ぶ', () => {
  vi.stubEnv('NODE_ENV', 'development');
  expect(getDiscordIngestTarget(localStorage)).toBe('development');
  expect(getDiscordIngestApiBaseUrl()).toBe('https://ore-no-fusen-git-develop-uch54s-projects.vercel.app/api/feedback');
});
