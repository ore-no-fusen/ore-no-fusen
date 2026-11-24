// @vitest-environment node
import { expect, it, vi } from 'vitest';
import { POST } from './route';

const mocks = vi.hoisted(() => ({ listMessages: vi.fn(), readFeedbackImage: vi.fn() }));
vi.mock('../../lib/store', () => ({ createFeedbackConversationStore: () => mocks }));
vi.mock('../../lib/blob-storage', () => ({ readFeedbackImage: mocks.readFeedbackImage }));

it.each(['developer', 'user'] as const)('only reads images linked to a visible %s message in the authenticated conversation', async authorType => {
  mocks.readFeedbackImage.mockReset();
  const fileId = (authorType === 'developer' ? 'r_' : 'b_') + 'a'.repeat(32);
  const message = authorType === 'developer' ? { authorType, replyImageIds: [fileId] } : { authorType, sentImageIds: [fileId] };
  mocks.listMessages.mockImplementation(async (id: string, token: string) =>
    id === 'recipient' && token === 'correct' ? [message] : []);
  mocks.readFeedbackImage.mockResolvedValue({ file: new Blob(['image'], { type: 'image/png' }) });
  const request = (conversationId: string, secretToken: string) => new Request('http://localhost', {
    method: 'POST', body: JSON.stringify({ fileId, conversationId, secretToken }),
  });
  expect((await POST(request('recipient', 'wrong'))).status).toBe(404);
  expect((await POST(request('other-conversation', 'correct'))).status).toBe(404);
  expect(mocks.readFeedbackImage).not.toHaveBeenCalled();
  const response = await POST(request('recipient', 'correct'));
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(await response.text()).toBe('image');
  mocks.readFeedbackImage.mockResolvedValueOnce(null);
  expect((await POST(request('recipient', 'correct'))).status).toBe(404);
});
