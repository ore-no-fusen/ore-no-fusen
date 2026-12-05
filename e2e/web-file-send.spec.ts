import { createHash } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const PC = '9114e86c-93df-4e11-abea-323cb6a1cabc';
const DRIVE = 'https://www.googleapis.com';
const FILE_ID = 'driveGeneratedId';
const folderKey = createHash('sha256').update('myFolder').digest('hex');
const FLOW = '/web-send#pc=' + PC + '&drive=' + folderKey;

async function mockDrive(page: Page, folder = 'myFolder') {
  const requests = { allocations: 0, uploads: 0 };
  let record: { id: string; name: string; description: string; parents: string[] } | undefined;
  await page.addInitScript(() => {
    sessionStorage.setItem('web-send:session', JSON.stringify({ token: 'test', expiresAt: Date.now() + 60_000 }));
  });
  await page.route(DRIVE + '/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (path.endsWith('/files/generateIds')) {
      requests.allocations++;
      return route.fulfill({ json: { ids: [FILE_ID] } });
    }
    if (path.endsWith('/files/marker')) {
      return route.fulfill({ json: { version: 1, pcId: PC } });
    }
    if (path.endsWith('/files/' + FILE_ID)) {
      return route.fulfill({ json: { ...record, size: '8', trashed: true } });
    }
    if (path === '/upload/drive/v3/files') {
      requests.uploads++;
      const data = route.request().postData()!;
      if (!record) {
        record = JSON.parse(data.split('\r\n\r\n')[1].split('\r\n--')[0]);
        expect(record?.id).toBe(FILE_ID);
        expect(record?.name).toBe('web-send-' + PC + '-' + FILE_ID);
        expect(record?.parents).toEqual(['myFolder']);
        expect(data).toContain('%PDF-303');
        return route.abort('connectionreset');
      }
      return route.fulfill({ status: 409, json: {} });
    }
    if (path === '/drive/v3/files') {
      return route.fulfill({ json: { files: [{ id: 'marker', parents: [folder] }] } });
    }
    return route.abort();
  });
  return requests;
}

test('wrong account cannot upload or register a file', async ({ page }) => {
  const calls = await mockDrive(page, 'otherAccountsFolder');
  await page.goto(FLOW);
  await expect(page.getByRole('button', { name: 'アカウントを切り替える' })).toBeVisible();
  await expect(page.locator('input[type=file]')).toHaveCount(0);
  expect(calls.uploads).toBe(0);
});

test('retries a lost upload response using the same ID and retains the selected PDF and memo', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 768, height: 820 });
  const calls = await mockDrive(page);
  await page.goto(FLOW);
  await page.locator('input[type=file]').setInputFiles({ name: '資料.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-303') });
  await page.getByRole('textbox', { name: 'メモ（任意）' }).fill('帰宅後に確認');
  if (process.env.WEB_SEND_CAPTURE) await page.screenshot({ path: testInfo.outputPath('303-file-selected.png') });
  await page.getByRole('button', { name: 'PCへ送る' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'もう一度' })).toBeVisible();
  await expect(page.getByText('資料.pdf')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'メモ（任意）' })).toHaveValue('帰宅後に確認');
  await page.getByRole('button', { name: 'もう一度送信' }).click();
  await expect(page.getByRole('status')).toHaveText('送信しました');
  await expect(page.getByText('PCでの受信待ちです。')).toBeVisible();
  expect(calls).toEqual({ allocations: 1, uploads: 2 });
  if (process.env.WEB_SEND_CAPTURE) await page.screenshot({ path: testInfo.outputPath('303-queued.png') });
});

test('Google callback uses the existing viewer URL and checks state before exchanging the code', async ({ page }) => {
  await mockDrive(page);
  const state = 'web-send-1a4c40b7-ef89-4329-91f0-759de4a5c2f2';
  await page.addInitScript(({ state, pcId, driveKey }) => {
    if (location.pathname === '/viewer') {
      sessionStorage.setItem('web-send:login', JSON.stringify({ state, pcId, driveKey, verifier: 'test-verifier' }));
    }
  }, { state, pcId: PC, driveKey: folderKey });
  let exchanges = 0;
  await page.route('**/api/auth/token', async route => {
    exchanges++;
    expect(route.request().postDataJSON()).toMatchObject({ code: 'test-code', code_verifier: 'test-verifier' });
    expect(new URL(route.request().postDataJSON().redirect_uri).pathname).toBe('/viewer');
    return route.fulfill({ json: { access_token: 'new-test-token', expires_in: 3600 } });
  });
  await page.goto('/viewer?code=test-code&state=' + state.replace('1a4c', '2a4c'));
  await expect(page.getByText('送信用QRを読み取ってください。')).toBeVisible();
  expect(exchanges).toBe(0);
  await page.goto('/viewer?code=test-code&state=' + state);
  await expect(page).toHaveURL(url => url.pathname === '/web-send' && url.hash.includes(PC));
  await expect(page.getByText('家のPCを確認済み')).toBeVisible();
  expect(exchanges).toBe(1);
});
