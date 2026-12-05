const API = 'https://www.googleapis.com/drive/v3/files';
const UPLOAD = 'https://www.googleapis.com/upload/drive/v3/files';
export const MAX_FILE_BYTES = 5_000_000;
export const MAX_MEMO_LENGTH = 1000;
export const pcIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const driveKeyPattern = /^[0-9a-f]{64}$/;
export async function sha256(data: BufferSource) {
  const hash = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}
export const fileIdPattern = /^[A-Za-z0-9_-]{1,150}$/;
export const loginKey = 'web-send:login';
export const sessionKey = 'web-send:session';

export class DriveError extends Error {
  constructor(readonly status: number) {
    super('Drive request failed (' + status + ')');
  }
}

async function drive(token: string, url: string, init?: RequestInit) {
  const headers = new Headers(init?.headers);
  headers.set('Authorization', 'Bearer ' + token);
  return fetch(url, { ...init, headers, cache: 'no-store', signal: AbortSignal.timeout(60_000) });
}

async function json<T>(response: Response): Promise<T> {
  if (!response.ok) throw new DriveError(response.status);
  return response.json();
}

export async function findTarget(token: string, pcId: string, driveKey: string) {
  if (!pcIdPattern.test(pcId)) return null;
  const params = new URLSearchParams({
    q: "name='web-send-target-" + pcId + ".json' and trashed=false and 'me' in owners",
    fields: 'nextPageToken,files(id,parents)',
    pageSize: '2',
  });
  const { files, nextPageToken } = await json<{ files: { id: string; parents?: string[] }[]; nextPageToken?: string }>(
    await drive(token, API + '?' + params),
  );
  if (files.length !== 1 || nextPageToken) return null;
  const marker = files[0];
  const folder = marker.parents?.[0];
  if (!folder || !fileIdPattern.test(folder) || !fileIdPattern.test(marker.id)) return null;
  if (await sha256(new TextEncoder().encode(folder)) !== driveKey) return null;
  const contents = await json<{ version: number; pcId: string }>(
    await drive(token, API + '/' + marker.id + '?alt=media'),
  );
  return contents.version === 1 && contents.pcId === pcId ? folder : null;
}

export async function allocateId(token: string) {
  const { ids } = await json<{ ids: string[] }>(await drive(token, API + '/generateIds?count=1&space=drive'));
  if (!ids[0] || !fileIdPattern.test(ids[0])) throw new Error('Missing Drive ID');
  return ids[0];
}

export async function uploadFile(token: string, target: { pcId: string; folder: string }, id: string, file: File, memo: string) {
  if (!fileIdPattern.test(id) || !pcIdPattern.test(target.pcId) || !fileIdPattern.test(target.folder)) {
    throw new Error('Invalid destination');
  }
  if (!file.size || file.size > MAX_FILE_BYTES || memo.length > MAX_MEMO_LENGTH) {
    throw new Error('Invalid file or memo');
  }
  const boundary = 'fusen-' + crypto.randomUUID();
  const name = 'web-send-' + target.pcId + '-' + id;
  const metadata = {
    id, name, parents: [target.folder],
    mimeType: 'application/octet-stream',
    description: JSON.stringify({ version: 1, pcId: target.pcId, originalName: file.name, memo, size: file.size }),
  };
  const body = new Blob([
    '--' + boundary + '\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n',
    JSON.stringify(metadata),
    '\r\n--' + boundary + '\r\nContent-Type: application/octet-stream\r\n\r\n',
    file,
    '\r\n--' + boundary + '--\r\n',
  ]);
  const response = await drive(token, UPLOAD + '?uploadType=multipart&fields=id', {
    method: 'POST', headers: { 'Content-Type': 'multipart/related; boundary=' + boundary }, body,
  });
  if (response.status === 409) {
    const existing = await json<{ id: string; name: string; description: string; size: string; parents?: string[] }>(
      await drive(token, API + '/' + id + '?fields=id,name,description,size,parents'),
    );
    if (existing.id === id && existing.name === name && existing.description === metadata.description
      && existing.size === String(file.size) && existing.parents?.includes(target.folder)) return;
    throw new Error('The existing upload does not match');
  }
  const created = await json<{ id: string }>(response);
  if (created.id !== id) throw new Error('Drive ID mismatch');
}
