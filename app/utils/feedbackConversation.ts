import { compressFeedbackImage } from './feedbackImage';

const CONVERSATION_ID_KEY = 'ore-no-fusen.feedback.conversation_id';
const SECRET_TOKEN_KEY = 'ore-no-fusen.feedback.secret_token';
const LAST_POLL_KEY = 'ore-no-fusen.feedback.last_poll_at';
const HAS_UNREAD_DEVELOPER_REPLY_KEY = 'ore-no-fusen.feedback.has_unread_developer_reply';
const LAST_UNREAD_CHECK_DATE_KEY = 'ore-no-fusen.feedback.last_unread_check_date';
const ACTIVE_CONVERSATION_UNTIL_KEY = 'ore-no-fusen.feedback.active_conversation_until';
const LAST_UNREAD_ATTEMPT_AT_KEY = 'ore-no-fusen.feedback.last_unread_attempt_at';
const LAST_NOTIFIED_REPLY_KEY = 'ore-no-fusen.feedback.last_notified_reply_id';
const ONE_DAY_MS = 24 * 60 * 60 * 1000;
const ACTIVE_CHECK_INTERVAL_MS = 10 * 60 * 1000;
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAILY_UNREAD_CHECK_HOUR_JST = 4;
const PRODUCTION_FEEDBACK_API_BASE_URL = 'https://ore-no-fusen.vercel.app/api/feedback';
const DEVELOP_FEEDBACK_API_BASE_URL = 'https://ore-no-fusen-git-develop-uch54s-projects.vercel.app/api/feedback';

export async function getFeedbackAppVersion(): Promise<string> {
  try {
    const { getVersion } = await import('@tauri-apps/api/app');
    return (await getVersion()).trim() || 'Unknown';
  } catch {
    return 'Unknown';
  }
}

export type FeedbackConversationIdentity = {
  conversationId: string;
  secretToken: string;
};

export async function linkFeedbackMember(identity: FeedbackConversationIdentity): Promise<void> {
  if (typeof window === 'undefined' || !('__TAURI_INTERNALS__' in window || '__TAURI__' in window)) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('member_link_conversation', { conversationId:identity.conversationId, conversationSecret:identity.secretToken });
  } catch {
    // Membership downtime must not disable the existing support channel.
  }
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'> & Partial<Pick<Storage, 'removeItem'>>;

export type FeedbackConversationMessage = {
  messageId: string;
  authorType: 'user' | 'developer';
  body: string;
  createdAt: string;
  readByUser: boolean;
};

type FeedbackImageSession = {
  endpoint: string; projectId: string; bucketId: string; userId: string; jwt: string; expiresAt: string;
};
let cachedImageSession: { conversationId: string; baseUrl: string; value: FeedbackImageSession } | null = null;
let feedbackConversationBoardOpen = false;

async function feedbackImageSession(identity: FeedbackConversationIdentity, fetchImpl: typeof fetch): Promise<FeedbackImageSession> {
  const baseUrl = await resolveFeedbackApiBaseUrl();
  if (cachedImageSession?.conversationId === identity.conversationId
    && cachedImageSession.baseUrl === baseUrl
    && Date.parse(cachedImageSession.value.expiresAt) > Date.now() + 60_000) return cachedImageSession.value;
  const response = await fetchImpl(`${baseUrl}/conversation/session`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(identity),
  });
  if (!response.ok) throw new Error(`Server error: ${response.status}`);
  const value = await response.json() as FeedbackImageSession;
  if (!value.endpoint?.startsWith('https://') || !value.projectId || !value.bucketId || !value.userId || !value.jwt || !value.expiresAt) {
    throw new Error('Invalid image session');
  }
  cachedImageSession = { conversationId: identity.conversationId, baseUrl, value };
  return value;
}

export async function uploadFeedbackAttachment(
  identity: FeedbackConversationIdentity,
  file: File,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const prepared = await compressFeedbackImage(file);
  const session = await feedbackImageSession(identity, fetchImpl);
  const fileId = crypto.randomUUID();
  const form = new FormData();
  form.set('fileId', fileId);
  form.set('file', prepared, prepared.name);
  form.append('permissions[]', `read(\"user:${session.userId}\")`);
  form.append('permissions[]', `delete(\"user:${session.userId}\")`);
  const response = await fetchImpl(`${session.endpoint}/storage/buckets/${encodeURIComponent(session.bucketId)}/files`, {
    method: 'POST',
    headers: { 'X-Appwrite-Project': session.projectId, 'X-Appwrite-JWT': session.jwt },
    body: form,
  });
  if (!response.ok) throw new Error(`Image storage error: ${response.status}`);
  const result = await response.json().catch(() => null) as { $id?: string } | null;
  if (result?.$id !== fileId) throw new Error('Invalid upload response');
  return fileId;
}

export async function deleteFeedbackUploadedAttachment(
  identity: FeedbackConversationIdentity,
  fileId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const session = await feedbackImageSession(identity, fetchImpl);
  const response = await fetchImpl(`${session.endpoint}/storage/buckets/${encodeURIComponent(session.bucketId)}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
    headers: { 'X-Appwrite-Project': session.projectId, 'X-Appwrite-JWT': session.jwt },
  });
  return response.ok || response.status === 404;
}

function getStorage(storage?: StorageLike): StorageLike | null {
  if (storage) return storage;
  if (typeof window === 'undefined') return null;
  return window.localStorage;
}

function randomBase64Url(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

function createConversationId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  return `fc_${Date.now().toString(36)}_${randomBase64Url(12)}`;
}

export function getOrCreateFeedbackConversationIdentity(storage?: StorageLike): FeedbackConversationIdentity {
  const target = getStorage(storage);
  if (!target) {
    return {
      conversationId: createConversationId(),
      secretToken: randomBase64Url(32),
    };
  }

  const existingConversationId = target.getItem(CONVERSATION_ID_KEY);
  const existingSecretToken = target.getItem(SECRET_TOKEN_KEY);
  if (existingConversationId && existingSecretToken) {
    return { conversationId: existingConversationId, secretToken: existingSecretToken };
  }

  const identity = {
    conversationId: createConversationId(),
    secretToken: randomBase64Url(32),
  };
  target.setItem(CONVERSATION_ID_KEY, identity.conversationId);
  target.setItem(SECRET_TOKEN_KEY, identity.secretToken);
  return identity;
}

export function getFeedbackConversationIdentity(storage?: StorageLike): FeedbackConversationIdentity | null {
  const target = getStorage(storage);
  if (!target) return null;
  const conversationId = target.getItem(CONVERSATION_ID_KEY);
  const secretToken = target.getItem(SECRET_TOKEN_KEY);
  if (!conversationId || !secretToken) return null;
  return { conversationId, secretToken };
}

export function saveFeedbackConversationIdentity(identity: FeedbackConversationIdentity, storage?: StorageLike): void {
  const target = getStorage(storage);
  if (!target) return;
  target.setItem(CONVERSATION_ID_KEY, identity.conversationId);
  target.setItem(SECRET_TOKEN_KEY, identity.secretToken);
}

export function clearFeedbackConversationIdentity(storage?: StorageLike): void {
  const target = getStorage(storage);
  if (!target?.removeItem) return;
  target.removeItem(CONVERSATION_ID_KEY);
  target.removeItem(SECRET_TOKEN_KEY);
  target.removeItem(LAST_POLL_KEY);
  target.removeItem(HAS_UNREAD_DEVELOPER_REPLY_KEY);
  target.removeItem(LAST_UNREAD_CHECK_DATE_KEY);
  target.removeItem(ACTIVE_CONVERSATION_UNTIL_KEY);
  target.removeItem(LAST_UNREAD_ATTEMPT_AT_KEY);
  target.removeItem(LAST_NOTIFIED_REPLY_KEY);
  cachedImageSession = null;
}

export function getFeedbackConversationUnreadState(storage?: StorageLike): boolean {
  const target = getStorage(storage);
  if (!target) return false;
  return target.getItem(HAS_UNREAD_DEVELOPER_REPLY_KEY) === 'true';
}

export function setFeedbackConversationUnreadState(hasUnread: boolean, storage?: StorageLike): void {
  const target = getStorage(storage);
  if (!target) return;
  target.setItem(HAS_UNREAD_DEVELOPER_REPLY_KEY, hasUnread ? 'true' : 'false');
}

export function shouldPollFeedbackConversation(now = Date.now(), storage?: StorageLike): boolean {
  const target = getStorage(storage);
  if (!target) return false;
  const rawLastPollAt = target.getItem(LAST_POLL_KEY);
  if (!rawLastPollAt) return true;
  const lastPollAt = Number(rawLastPollAt);
  return !Number.isFinite(lastPollAt) || now - lastPollAt >= ONE_DAY_MS;
}

export function markFeedbackConversationPollAttempt(now = Date.now(), storage?: StorageLike): void {
  const target = getStorage(storage);
  if (!target) return;
  target.setItem(LAST_POLL_KEY, String(now));
}

function getJstDateParts(now: Date): { date: string; hour: number } {
  const shifted = new Date(now.getTime() + JST_OFFSET_MS);
  return {
    date: shifted.toISOString().slice(0, 10),
    hour: shifted.getUTCHours(),
  };
}

export function shouldRunDailyFeedbackUnreadCheck(now = new Date(), storage?: StorageLike): boolean {
  const target = getStorage(storage);
  if (!target) return false;
  const { date, hour } = getJstDateParts(now);
  if (hour < DAILY_UNREAD_CHECK_HOUR_JST) return false;
  return target.getItem(LAST_UNREAD_CHECK_DATE_KEY) !== date;
}

export function markDailyFeedbackUnreadCheck(now = new Date(), storage?: StorageLike): void {
  const target = getStorage(storage);
  if (!target) return;
  target.setItem(LAST_UNREAD_CHECK_DATE_KEY, getJstDateParts(now).date);
}

export function markFeedbackConversationActive(now = Date.now(), storage?: StorageLike): void {
  const target = getStorage(storage);
  target?.setItem(ACTIVE_CONVERSATION_UNTIL_KEY, String(now + ONE_DAY_MS));
}

export function shouldRunActiveFeedbackUnreadCheck(now = Date.now(), storage?: StorageLike): boolean {
  const target = getStorage(storage);
  if (!target) return false;
  const activeUntil = Number(target.getItem(ACTIVE_CONVERSATION_UNTIL_KEY));
  if (!Number.isFinite(activeUntil) || activeUntil <= now) return false;
  const rawLastAttempt = target.getItem(LAST_UNREAD_ATTEMPT_AT_KEY);
  const lastAttempt = Number(rawLastAttempt);
  return !rawLastAttempt || !Number.isFinite(lastAttempt) || now - lastAttempt >= ACTIVE_CHECK_INTERVAL_MS;
}

export function markFeedbackUnreadAttempt(now = Date.now(), storage?: StorageLike): void {
  getStorage(storage)?.setItem(LAST_UNREAD_ATTEMPT_AT_KEY, String(now));
}

export function shouldNotifyDeveloperReply(messageId: string, storage?: StorageLike): boolean {
  const target = getStorage(storage);
  return Boolean(target && messageId && target.getItem(LAST_NOTIFIED_REPLY_KEY) !== messageId);
}

export function markDeveloperReplyNotified(messageId: string, storage?: StorageLike): void {
  getStorage(storage)?.setItem(LAST_NOTIFIED_REPLY_KEY, messageId);
}

export function isFeedbackConversationBoardOpen(): boolean {
  return feedbackConversationBoardOpen;
}

export function setFeedbackConversationBoardOpen(isOpen: boolean): void {
  feedbackConversationBoardOpen = isOpen;
}

export function hasUnreadDeveloperReply(messages: FeedbackConversationMessage[]): boolean {
  return messages.some((message) => message.authorType === 'developer' && !message.readByUser);
}

export function getUnreadDeveloperReplyIds(messages: FeedbackConversationMessage[]): string[] {
  return messages
    .filter((message) => message.authorType === 'developer' && !message.readByUser)
    .map((message) => message.messageId);
}

export async function pollFeedbackConversationMessages(
  identity: FeedbackConversationIdentity,
  fetchImpl: typeof fetch = fetch,
): Promise<FeedbackConversationMessage[]> {
  const response = await fetchImpl(`${await resolveFeedbackApiBaseUrl()}/conversation/poll`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(identity),
  });
  if (!response.ok) throw new Error(`Server error: ${response.status}`);
  const data = await response.json().catch(() => null) as { messages?: FeedbackConversationMessage[] } | null;
  return data?.messages ?? [];
}

export async function ackFeedbackConversationMessages(
  identity: FeedbackConversationIdentity,
  messageIds: string[],
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (messageIds.length === 0) return true;
  const response = await fetchImpl(`${await resolveFeedbackApiBaseUrl()}/conversation/ack`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...identity, messageIds }),
  });
  if (!response.ok) return false;
  const data = await response.json().catch(() => null) as { success?: boolean } | null;
  return data?.success === true;
}

export async function deleteFeedbackConversation(
  identity: FeedbackConversationIdentity,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const response = await fetchImpl(`${await resolveFeedbackApiBaseUrl()}/conversation/delete`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(identity),
  });
  if (!response.ok) return false;
  const data = await response.json().catch(() => null) as { success?: boolean } | null;
  return data?.success === true;
}

export function getFeedbackApiBaseUrl(): string {
  if (process.env.NODE_ENV === 'development') {
    const previewApiBaseUrl = process.env.NEXT_PUBLIC_FEEDBACK_API_BASE_URL?.trim().replace(/\/$/, '');
    if (previewApiBaseUrl && /^https?:\/\//.test(previewApiBaseUrl)) return previewApiBaseUrl;
    return DEVELOP_FEEDBACK_API_BASE_URL;
  }

  if (typeof window !== 'undefined') {
    const isTauri = '__TAURI_INTERNALS__' in window || '__TAURI__' in window;
    const origin = window.location.origin;
    if (!isTauri && /^https?:\/\//.test(origin)) {
      return `${origin}/api/feedback`;
    }
  }

  return PRODUCTION_FEEDBACK_API_BASE_URL;
}

/** Use the installed package environment; never fall back to production when detection fails. */
export async function resolveFeedbackApiBaseUrl(): Promise<string> {
  if (typeof window !== 'undefined' && ('__TAURI_INTERNALS__' in window || '__TAURI__' in window)) {
    const { invoke } = await import('@tauri-apps/api/core');
    const environment = await invoke<string>('feedback_environment');
    if (environment === 'production') return PRODUCTION_FEEDBACK_API_BASE_URL;
    if (environment === 'development') {
      if (process.env.NODE_ENV === 'development') return getFeedbackApiBaseUrl();
      return DEVELOP_FEEDBACK_API_BASE_URL;
    }
    throw new Error('Feedback environment unavailable');
  }
  return getFeedbackApiBaseUrl();
}

export function getDeveloperFeedbackApiBaseUrl(): string {
  if (process.env.NODE_ENV === 'development') {
    return DEVELOP_FEEDBACK_API_BASE_URL;
  }

  if (typeof window !== 'undefined') {
    const origin = window.location.origin;
    if (/^https?:\/\/ore-no-fusen-[^.]+\.vercel\.app$/.test(origin)) {
      return `${origin}/api/feedback`;
    }
  }

  return PRODUCTION_FEEDBACK_API_BASE_URL;
}
