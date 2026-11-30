import { fetchWithDeadline } from '@/app/api/feedback/lib/request-budget';
import { FeedbackRequestError, hashSecretToken, safeEqualHash } from './security';
import { feedbackEnvironment, feedbackFirestorePrefix } from './environment';
import type { FeedbackConversation, FeedbackConversationMessage } from './types';

type PollResult = { messages: FeedbackConversationMessage[]; revision?: string; unchanged?: boolean };

export interface FeedbackConversationStore {
  pollMessages(conversationId: string, secretToken: string, knownRevision?: string): Promise<PollResult>;
  createConversation(conversation: FeedbackConversation): Promise<void>;
  getConversation(conversationId: string): Promise<FeedbackConversation | null>;
  verifyConversationAccess(conversationId: string, secretToken: string): Promise<boolean>;
  getConversationIdByDiscordMessage(discordMessageId: string): Promise<string | null>;
  getConversationIdByDiscordThread(discordThreadId: string): Promise<string | null>;
  appendMessage(message: FeedbackConversationMessage): Promise<boolean>;
  hasDiscordMessage(discordMessageId: string): Promise<boolean>;
  listMessages(conversationId: string, secretToken: string): Promise<FeedbackConversationMessage[]>;
  listLatestMessages(conversationId: string, limit: number): Promise<FeedbackConversationMessage[]>;
  listUnreadDeveloperMessages(conversationId: string, secretToken: string): Promise<FeedbackConversationMessage[]>;
  markMessagesRead(conversationId: string, secretToken: string, messageIds: string[]): Promise<boolean>;
  deleteConversation(conversationId: string, secretToken: string): Promise<boolean>;
}

class MemoryFeedbackConversationStore implements FeedbackConversationStore {
  private conversations = new Map<string, FeedbackConversation>();
  private discordMessageToConversation = new Map<string, string>();
  private discordThreadToConversation = new Map<string, string>();
  private messages = new Map<string, FeedbackConversationMessage>();

  async createConversation(conversation: FeedbackConversation): Promise<void> {
    const existing = this.conversations.get(conversation.conversationId);
    if (existing && !safeEqualHash(existing.secretTokenHash, conversation.secretTokenHash)) {
      throw new FeedbackRequestError('Invalid conversation credentials', 403);
    }
    this.conversations.set(conversation.conversationId, {
      ...conversation,
      createdAt: existing?.createdAt ?? conversation.createdAt,
      secretTokenHash: existing?.secretTokenHash ?? conversation.secretTokenHash,
    });
    if (conversation.discordMessageId) {
      this.discordMessageToConversation.set(conversation.discordMessageId, conversation.conversationId);
    }
    if (conversation.discordThreadId) {
      this.discordThreadToConversation.set(conversation.discordThreadId, conversation.conversationId);
    }
  }

  async getConversation(conversationId: string): Promise<FeedbackConversation | null> {
    return this.conversations.get(conversationId) ?? null;
  }

  async verifyConversationAccess(conversationId: string, secretToken: string): Promise<boolean> {
    const conversation = this.conversations.get(conversationId);
    return Boolean(conversation && safeEqualHash(conversation.secretTokenHash, hashSecretToken(secretToken)));
  }

  async getConversationIdByDiscordMessage(discordMessageId: string): Promise<string | null> {
    return this.discordMessageToConversation.get(discordMessageId) ?? null;
  }

  async getConversationIdByDiscordThread(discordThreadId: string): Promise<string | null> {
    return this.discordThreadToConversation.get(discordThreadId) ?? null;
  }

  async appendMessage(message: FeedbackConversationMessage): Promise<boolean> {
    if (this.messages.has(message.messageId)) return false;
    if (message.discordMessageId) {
      const existingId = [...this.messages.values()].find(
        (stored) => stored.discordMessageId === message.discordMessageId,
      )?.messageId;
      if (existingId) return false;
    }
    this.messages.set(message.messageId, message);
    return true;
  }

  async hasDiscordMessage(discordMessageId: string): Promise<boolean> {
    return [...this.messages.values()].some((message) => message.discordMessageId === discordMessageId);
  }

  async pollMessages(conversationId: string, secretToken: string): Promise<PollResult> {
    return { messages: await this.listMessages(conversationId, secretToken) };
  }

  async listMessages(conversationId: string, secretToken: string): Promise<FeedbackConversationMessage[]> {
    if (!await this.verifyConversationAccess(conversationId, secretToken)) return [];
    return this.listConversationMessages(conversationId);
  }

  async listLatestMessages(conversationId: string, limit: number): Promise<FeedbackConversationMessage[]> {
    return this.listConversationMessages(conversationId).slice(-Math.max(0, limit));
  }

  async listUnreadDeveloperMessages(
    conversationId: string,
    secretToken: string,
  ): Promise<FeedbackConversationMessage[]> {
    const messages = await this.listMessages(conversationId, secretToken);
    return messages.filter(
      (message) => message.authorType === 'developer' && !message.readByUser && !message.shadowOnly,
    );
  }

  async markMessagesRead(conversationId: string, secretToken: string, messageIds: string[]): Promise<boolean> {
    const conversation = this.conversations.get(conversationId);
    if (!conversation || !safeEqualHash(conversation.secretTokenHash, hashSecretToken(secretToken))) return false;
    const ids = new Set(messageIds);
    for (const [messageId, message] of this.messages.entries()) {
      if (message.conversationId === conversationId && ids.has(messageId)) {
        this.messages.set(messageId, { ...message, readByUser: true });
      }
    }
    return true;
  }

  async deleteConversation(conversationId: string, secretToken: string): Promise<boolean> {
    const conversation = this.conversations.get(conversationId);
    if (!conversation || !safeEqualHash(conversation.secretTokenHash, hashSecretToken(secretToken))) return false;

    if (conversation.discordMessageId) this.discordMessageToConversation.delete(conversation.discordMessageId);
    if (conversation.discordThreadId) this.discordThreadToConversation.delete(conversation.discordThreadId);
    for (const [messageId, message] of this.messages.entries()) {
      if (message.conversationId !== conversationId) continue;
      if (message.discordMessageId) this.discordMessageToConversation.delete(message.discordMessageId);
      this.messages.delete(messageId);
    }
    this.conversations.delete(conversationId);
    return true;
  }

  private listConversationMessages(conversationId: string): FeedbackConversationMessage[] {
    return [...this.messages.values()]
      .filter((message) => message.conversationId === conversationId)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }
}

type FirestoreValue =
  | { stringValue: string }
  | { booleanValue: boolean }
  | { nullValue: null };

type FirestoreDocument = {
  updateTime?: string;
  name?: string;
  fields?: Record<string, FirestoreValue>;
};

type FirestoreRunQueryRow = {
  document?: FirestoreDocument;
};

let cachedAccessToken: { token: string; expiresAt: number } | null = null;

function toFirestoreFields(input: Record<string, string | boolean | null | undefined>): Record<string, FirestoreValue> {
  const fields: Record<string, FirestoreValue> = {};
  for (const [key, value] of Object.entries(input)) {
    if (typeof value === 'string') fields[key] = { stringValue: value };
    else if (typeof value === 'boolean') fields[key] = { booleanValue: value };
    else if (value === null) fields[key] = { nullValue: null };
  }
  return fields;
}

function readString(fields: Record<string, FirestoreValue> | undefined, key: string): string | undefined {
  const value = fields?.[key];
  return value && 'stringValue' in value ? value.stringValue : undefined;
}

function readBoolean(fields: Record<string, FirestoreValue> | undefined, key: string, fallback: boolean): boolean {
  const value = fields?.[key];
  return value && 'booleanValue' in value ? value.booleanValue : fallback;
}

function conversationFromDocument(document: FirestoreDocument): FeedbackConversation | null {
  const fields = document.fields;
  const conversationId = readString(fields, 'conversation_id');
  const secretTokenHash = readString(fields, 'secret_token_hash');
  const createdAt = readString(fields, 'created_at');
  const updatedAt = readString(fields, 'updated_at');
  if (!conversationId || !secretTokenHash || !createdAt || !updatedAt) return null;

  return {
    conversationId,
    secretTokenHash,
    discordChannelId: readString(fields, 'discord_channel_id'),
    appwriteUserId: readString(fields, 'appwrite_user_id'),
    discordMessageId: readString(fields, 'discord_message_id'),
    discordThreadId: readString(fields, 'discord_thread_id'),
    deliveryEnabled: readBoolean(fields, 'delivery_enabled', true),
    shadowOnly: readBoolean(fields, 'shadow_only', false),
    createdAt,
    updatedAt,
  };
}

function messageFromDocument(document: FirestoreDocument): FeedbackConversationMessage | null {
  const fields = document.fields;
  const messageId = readString(fields, 'message_id');
  const conversationId = readString(fields, 'conversation_id');
  const authorType = readString(fields, 'author_type');
  const body = readString(fields, 'body');
  const createdAt = readString(fields, 'created_at');
  if (
    !messageId ||
    !conversationId ||
    (authorType !== 'user' && authorType !== 'developer') ||
    body === undefined ||
    !createdAt
  ) {
    return null;
  }

  return {
    messageId,
    conversationId,
    authorType,
    body,
    sentImageIds: readString(fields, 'sent_image_ids')?.split(',').filter(id => /^b_[a-f0-9]{32}$/.test(id)),
    replyImageIds: readString(fields, 'reply_image_ids')?.split(',').filter(id => /^r_[a-f0-9]{32}$/.test(id)),
    createdAt,
    discordMessageId: readString(fields, 'discord_message_id'),
    readByUser: readBoolean(fields, 'read_by_user', false),
    shadowOnly: readBoolean(fields, 'shadow_only', false),
  };
}

function base64Url(input: Buffer | string): string {
  return Buffer.from(input).toString('base64url');
}

export async function getFirestoreAccessToken(clientEmail: string, privateKey: string): Promise<string> {
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (cachedAccessToken && cachedAccessToken.expiresAt > nowSeconds + 60) {
    return cachedAccessToken.token;
  }

  const { createSign } = await import('crypto');
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = base64Url(JSON.stringify({
    iss: clientEmail,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: nowSeconds,
    exp: nowSeconds + 3600,
  }));
  const unsigned = `${header}.${claim}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const normalizedPrivateKey = privateKey.replace(/\\n/g, '\n');
  const signature = signer.sign(normalizedPrivateKey).toString('base64url');
  const assertion = `${unsigned}.${signature}`;

  const response = await fetchWithDeadline('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!response.ok) {
    throw new Error(`Firebase auth error: ${response.status}`);
  }

  const data = await response.json() as { access_token: string; expires_in?: number };
  cachedAccessToken = {
    token: data.access_token,
    expiresAt: nowSeconds + (data.expires_in ?? 3600),
  };
  return data.access_token;
}

class FirestoreFeedbackConversationStore implements FeedbackConversationStore {
  private readonly rootUrl: string;
  private readonly databaseRoot: string;
  private readonly documentsRoot: string;

  constructor(
    private readonly projectId: string,
    private readonly clientEmail: string,
    private readonly privateKey: string,
    databaseId = '(default)',
  ) {
    this.databaseRoot = `projects/${projectId}/databases/${databaseId}`;
    this.documentsRoot = `${this.databaseRoot}/documents${feedbackFirestorePrefix()}`;
    this.rootUrl = `https://firestore.googleapis.com/v1/${this.documentsRoot}`;
  }

  private async request<T>(path: string, init?: RequestInit): Promise<T> {
    const token = await getFirestoreAccessToken(this.clientEmail, this.privateKey);
    const response = await fetchWithDeadline(`${this.rootUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        ...(init?.headers ?? {}),
      },
    });
    if (response.status === 404) return null as T;
    if (!response.ok) {
      throw new Error(`Firestore error: ${response.status}`);
    }
    return await response.json() as T;
  }

  async createConversation(conversation: FeedbackConversation): Promise<void> {
    const existing = await this.getConversation(conversation.conversationId);
    if (existing && !safeEqualHash(existing.secretTokenHash, conversation.secretTokenHash)) {
      throw new FeedbackRequestError('Invalid conversation credentials', 403);
    }
    const mutable = ['appwrite_user_id', 'discord_channel_id', 'discord_message_id', 'discord_thread_id',
      'delivery_enabled', 'shadow_only', 'updated_at'];
    const query = existing
      ? `currentDocument.exists=true&${mutable.map((key) => `updateMask.fieldPaths=${key}`).join('&')}`
      : 'currentDocument.exists=false';
    await this.request(`/feedback_conversations/${conversation.conversationId}?${query}`, {
      method: 'PATCH',
      body: JSON.stringify({
        fields: toFirestoreFields({
          conversation_id: conversation.conversationId,
          secret_token_hash: conversation.secretTokenHash,
          appwrite_user_id: conversation.appwriteUserId,
          discord_channel_id: conversation.discordChannelId,
          discord_message_id: conversation.discordMessageId,
          discord_thread_id: conversation.discordThreadId,
          delivery_enabled: conversation.deliveryEnabled,
          shadow_only: conversation.shadowOnly,
          created_at: conversation.createdAt,
          updated_at: conversation.updatedAt,
        }),
      }),
    });

    if (conversation.discordMessageId) {
      await this.writeDiscordIndex(conversation.discordMessageId, conversation.conversationId, 'message');
    }
    if (conversation.discordThreadId) {
      await this.writeDiscordIndex(conversation.discordThreadId, conversation.conversationId, 'thread');
    }
  }

  async getConversation(conversationId: string): Promise<FeedbackConversation | null> {
    const document = await this.request<FirestoreDocument | null>(`/feedback_conversations/${conversationId}`);
    return document ? conversationFromDocument(document) : null;
  }

  async verifyConversationAccess(conversationId: string, secretToken: string): Promise<boolean> {
    const conversation = await this.getConversation(conversationId);
    return Boolean(conversation && safeEqualHash(conversation.secretTokenHash, hashSecretToken(secretToken)));
  }

  async getConversationIdByDiscordMessage(discordMessageId: string): Promise<string | null> {
    return await this.readDiscordIndex(discordMessageId);
  }

  async getConversationIdByDiscordThread(discordThreadId: string): Promise<string | null> {
    return await this.readDiscordIndex(discordThreadId);
  }

  async appendMessage(message: FeedbackConversationMessage): Promise<boolean> {
    if (message.discordMessageId && message.authorType === 'developer') {
      return await this.appendDiscordDeveloperReply(message);
    }

    const conversationName = this.conversationName(message.conversationId);
    const fields = toFirestoreFields({
      message_id: message.messageId,
      conversation_id: message.conversationId,
      author_type: message.authorType,
      body: message.body,
      sent_image_ids: message.sentImageIds?.join(','),
      created_at: message.createdAt,
      discord_message_id: message.discordMessageId,
      read_by_user: message.readByUser,
      shadow_only: message.shadowOnly,
    });
    const response = await this.commit([
      { update: { name: `${conversationName}/messages/${message.messageId}`, fields } },
      this.touchConversation(conversationName),
    ]);
    if (!response.ok) throw new Error(`Firestore message commit failed: ${response.status}`);

    if (message.discordMessageId) {
      await this.writeDiscordIndex(message.discordMessageId, message.conversationId, 'developer_message');
    }
    return true;
  }

  private async appendDiscordDeveloperReply(message: FeedbackConversationMessage): Promise<boolean> {
    const discordMessageId = message.discordMessageId!;
    if (!/^\d{15,25}$/.test(discordMessageId)) throw new Error('Invalid Discord message ID');
    if (await this.hasDiscordMessage(discordMessageId)) return false;

    const conversationName = this.conversationName(message.conversationId);
    const messageName = `${conversationName}/messages/discord_${discordMessageId}`;
    const mappingName = `${this.documentsRoot}/feedback_discord_mappings/${discordMessageId}`;
    const fields = toFirestoreFields({
      message_id: `discord_${discordMessageId}`,
      conversation_id: message.conversationId,
      author_type: 'developer',
      body: message.body,
      reply_image_ids: message.replyImageIds?.join(','),
      created_at: message.createdAt,
      discord_message_id: discordMessageId,
      read_by_user: message.readByUser,
      shadow_only: message.shadowOnly,
    });
    const response = await this.commit([
          { update: { name: messageName, fields }, currentDocument: { exists: false } },
          { update: { name: mappingName, fields: toFirestoreFields({
            discord_id: discordMessageId,
            conversation_id: message.conversationId,
            kind: 'developer_message',
          }) }, currentDocument: { exists: false } },
          this.touchConversation(conversationName),
    ]);
    if (response.ok) return true;

    // Firestore Commit is atomic. A failed exists=false precondition means a
    // concurrent event/recovery path already stored this Discord message.
    if (response.status === 400 || response.status === 409) {
      if (await this.hasDiscordMessage(discordMessageId)) return false;
    }
    throw new Error(`Firestore atomic Discord reply commit failed: ${response.status}`);
  }

  async hasDiscordMessage(discordMessageId: string): Promise<boolean> {
    return (await this.readDiscordIndex(discordMessageId)) !== null;
  }

  private conversationName(conversationId: string): string {
    return `${this.documentsRoot}/feedback_conversations/${conversationId}`;
  }

  private touchConversation(name: string) {
    return {
      transform: {
        document: name,
        fieldTransforms: [{ fieldPath: 'history_updated_at', setToServerValue: 'REQUEST_TIME' }],
      },
      currentDocument: { exists: true },
    };
  }

  private async commit(writes: object[]): Promise<Response> {
    const token = await getFirestoreAccessToken(this.clientEmail, this.privateKey);
    return fetchWithDeadline(`https://firestore.googleapis.com/v1/${this.databaseRoot}/documents:commit`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ writes }),
    });
  }

  async pollMessages(conversationId: string, secretToken: string, knownRevision?: string): Promise<PollResult> {
    const document = await this.request<FirestoreDocument | null>(`/feedback_conversations/${conversationId}`);
    const conversation = document && conversationFromDocument(document);
    if (!conversation || !safeEqualHash(conversation.secretTokenHash, hashSecretToken(secretToken))) {
      return { messages: [] };
    }
    // Read the revision before the history. A concurrent commit will cause
    // another refresh, never a revision newer than the returned history.
    const revision = document?.updateTime;
    if (revision && revision === knownRevision) return { messages: [], revision, unchanged: true };
    return { messages: await this.listConversationMessages(conversationId), revision };
  }

  async listMessages(conversationId: string, secretToken: string): Promise<FeedbackConversationMessage[]> {
    if (!await this.verifyConversationAccess(conversationId, secretToken)) return [];
    return await this.listConversationMessages(conversationId);
  }

  async listLatestMessages(conversationId: string, limit: number): Promise<FeedbackConversationMessage[]> {
    if (!Number.isSafeInteger(limit) || limit <= 0) return [];
    const rows = await this.request<FirestoreRunQueryRow[] | null>(
      `/feedback_conversations/${conversationId}:runQuery`,
      {
        method: 'POST',
        body: JSON.stringify({
          structuredQuery: {
            from: [{ collectionId: 'messages' }],
            orderBy: [
              { field: { fieldPath: 'created_at' }, direction: 'DESCENDING' },
              { field: { fieldPath: '__name__' }, direction: 'DESCENDING' },
            ],
            limit,
          },
        }),
      },
    );
    return (rows ?? [])
      .flatMap(row => {
        const message = row.document && messageFromDocument(row.document);
        return message ? [message] : [];
      })
      .reverse();
  }

  async listUnreadDeveloperMessages(
    conversationId: string,
    secretToken: string,
  ): Promise<FeedbackConversationMessage[]> {
    const messages = await this.listMessages(conversationId, secretToken);
    return messages.filter(
      (message) => message.authorType === 'developer' && !message.readByUser && !message.shadowOnly,
    );
  }

  async markMessagesRead(conversationId: string, secretToken: string, messageIds: string[]): Promise<boolean> {
    const conversation = await this.getConversation(conversationId);
    if (!conversation || !safeEqualHash(conversation.secretTokenHash, hashSecretToken(secretToken))) return false;
    const ids = new Set(messageIds);
    const conversationName = this.conversationName(conversationId);
    const messages = await this.listConversationMessages(conversationId);
    const writes = messages.filter(message => ids.has(message.messageId) && !message.readByUser).map(message => ({
      update: {
        name: `${conversationName}/messages/${message.messageId}`,
        fields: toFirestoreFields({ read_by_user: true }),
      },
      updateMask: { fieldPaths: ['read_by_user'] },
      currentDocument: { exists: true },
    }));
    if (writes.length > 0) {
      const response = await this.commit([...writes, this.touchConversation(conversationName)]);
      if (!response.ok) throw new Error(`Firestore read receipt commit failed: ${response.status}`);
    }
    return true;
  }

  async deleteConversation(conversationId: string, secretToken: string): Promise<boolean> {
    const conversation = await this.getConversation(conversationId);
    if (!conversation || !safeEqualHash(conversation.secretTokenHash, hashSecretToken(secretToken))) return false;

    const messages = await this.listConversationMessages(conversationId);
    const mappingIds = new Set([
      conversation.discordMessageId,
      conversation.discordThreadId,
      ...messages.map((message) => message.discordMessageId),
    ].filter((id): id is string => Boolean(id)));

    for (const message of messages) {
      await this.request(`/feedback_conversations/${conversationId}/messages/${message.messageId}`, {
        method: 'DELETE',
      });
    }
    for (const mappingId of mappingIds) {
      await this.request(`/feedback_discord_mappings/${mappingId}`, { method: 'DELETE' });
    }
    await this.request(`/feedback_conversations/${conversationId}`, { method: 'DELETE' });
    return true;
  }

  private async listConversationMessages(conversationId: string): Promise<FeedbackConversationMessage[]> {
    const data = await this.request<{ documents?: FirestoreDocument[] } | null>(
      `/feedback_conversations/${conversationId}/messages`,
    );
    const documents = data?.documents ?? [];
    return documents
      .map(messageFromDocument)
      .filter((message): message is FeedbackConversationMessage => message !== null)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  private async writeDiscordIndex(
    discordId: string,
    conversationId: string,
    kind: string,
  ): Promise<void> {
    await this.request(`/feedback_discord_mappings/${discordId}`, {
      method: 'PATCH',
      body: JSON.stringify({
        fields: toFirestoreFields({
          discord_id: discordId,
          conversation_id: conversationId,
          kind,
        }),
      }),
    });
  }

  private async readDiscordIndex(discordId: string): Promise<string | null> {
    const document = await this.request<FirestoreDocument | null>(`/feedback_discord_mappings/${discordId}`);
    return readString(document?.fields, 'conversation_id') ?? null;
  }
}

const globalStore = globalThis as typeof globalThis & {
  __feedbackConversationMemoryStores?: Partial<Record<'production' | 'development', FeedbackConversationStore>>;
};

export function createFeedbackConversationStore(): FeedbackConversationStore {
  const projectId = process.env.FIREBASE_PROJECT_ID;
  const clientEmail = process.env.FIREBASE_CLIENT_EMAIL;
  const privateKey = process.env.FIREBASE_PRIVATE_KEY;
  if (projectId && clientEmail && privateKey) {
    return new FirestoreFeedbackConversationStore(
      projectId,
      clientEmail,
      privateKey,
      process.env.FIREBASE_DATABASE_ID || '(default)',
    );
  }

  if (!globalStore.__feedbackConversationMemoryStores) {
    globalStore.__feedbackConversationMemoryStores = {};
  }
  const environment = feedbackEnvironment();
  if (!globalStore.__feedbackConversationMemoryStores[environment]) {
    globalStore.__feedbackConversationMemoryStores[environment] = new MemoryFeedbackConversationStore();
  }
  return globalStore.__feedbackConversationMemoryStores[environment]!;
}

export function createMemoryFeedbackConversationStore(): FeedbackConversationStore {
  return new MemoryFeedbackConversationStore();
}
