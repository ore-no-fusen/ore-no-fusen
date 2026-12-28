import { getDeveloperFeedbackApiBaseUrl } from './feedbackConversation';

export const DISCORD_INGEST_SECRET_STORAGE_KEY = 'ore-no-fusen.feedback.discord_ingest_secret';
export const DISCORD_INGEST_TARGET_STORAGE_KEY = 'ore-no-fusen.feedback.discord_ingest_target';
export type DiscordIngestTarget = 'production' | 'development';

export function getDiscordIngestTarget(storage?: Storage): DiscordIngestTarget {
  const saved = storage?.getItem(DISCORD_INGEST_TARGET_STORAGE_KEY);
  if (saved === 'production' || saved === 'development') return saved;
  return getDeveloperFeedbackApiBaseUrl() === 'https://ore-no-fusen.vercel.app/api/feedback'
    ? 'production' : 'development';
}

export function getDiscordIngestApiBaseUrl(storage: Storage = window.localStorage): string {
  const target = storage.getItem(DISCORD_INGEST_TARGET_STORAGE_KEY);
  if (target === 'production') return 'https://ore-no-fusen.vercel.app/api/feedback';
  if (target === 'development') return 'https://ore-no-fusen-git-develop-uch54s-projects.vercel.app/api/feedback';
  return getDeveloperFeedbackApiBaseUrl();
}
