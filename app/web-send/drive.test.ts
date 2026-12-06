// @vitest-environment node
import { afterEach, expect, it, vi } from 'vitest';
import { MAX_FILE_BYTES, uploadFile } from './drive';

afterEach(() => vi.unstubAllGlobals());

const target = { pcId: '9114e86c-93df-4e11-abea-323cb6a1cabc', folder: 'folder' };
const session = 'https://www.googleapis.com/upload/drive/v3/files?upload_id=test';

it('resumes a 10 MB upload at the last confirmed byte with the same Drive ID', async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response(null, { headers: { Location: session } }))
    .mockRejectedValueOnce(new TypeError('offline'))
    .mockResolvedValueOnce(new Response(null, { status: 308, headers: { Range: 'bytes=0-524287' } }))
    .mockResolvedValueOnce(Response.json({ id: 'retry' }));
  vi.stubGlobal('fetch', fetch);
  const file = new File([new Uint8Array(MAX_FILE_BYTES)], 'large.pdf');
  await expect(uploadFile('token', target, 'retry', file, '')).rejects.toThrow('offline');
  await uploadFile('token', target, 'retry', file, '');
  expect(fetch.mock.calls[0][0]).toContain('uploadType=resumable');
  expect(JSON.parse(fetch.mock.calls[0][1].body).id).toBe('retry');
  expect(fetch.mock.calls[2][1].headers.get('Content-Range')).toBe('bytes */10000000');
  expect(fetch.mock.calls[3][0]).toBe(session);
  expect(fetch.mock.calls[3][1].headers.get('Content-Range')).toBe('bytes 524288-9999999/10000000');
  expect(fetch.mock.calls[3][1].body.size).toBe(9475712);
  expect(fetch).toHaveBeenCalledTimes(4);
});

it('rejects one byte over the limit before making any Drive request', async () => {
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const file = new File([new Uint8Array(MAX_FILE_BYTES + 1)], 'too-large.pdf');
  await expect(uploadFile('token', target, 'large', file, '')).rejects.toThrow('Invalid file');
  expect(fetch).not.toHaveBeenCalled();
});
