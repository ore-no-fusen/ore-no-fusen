import { expect, test } from '@playwright/test';
import { mockTauriAPI } from './mock-tauri';

test('送信済み画像と開発者からの画像だけの返信を会話に表示する', async ({ page }, testInfo) => {
  await mockTauriAPI(page);
  const fileId = 'r_' + 'a'.repeat(32);
  const sentImageId = 'b_' + 'b'.repeat(32);
  await page.route('**/conversation/poll', route => route.fulfill({ json: { messages: [{
    messageId: 'developer-image', authorType: 'developer', body: '',
    replyImageIds: [fileId], createdAt: '2026-11-23T00:00:00Z', readByUser: true,
  }, {
    messageId: 'user-image', authorType: 'user', body: '画像付きお便り',
    sentImageIds: [sentImageId], createdAt: '2026-11-22T23:59:00Z', readByUser: true,
  }] } }));
  await page.goto('/');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 480;
    canvas.height = 150;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#2563eb';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.fillStyle = '#ffffff';
    context.font = '27px sans-serif';
    context.fillText('Discord reply image test', 28, 82);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.route('**/conversation/reply-image', route => {
    const body = route.request().postDataJSON();
    expect([fileId, sentImageId]).toContain(body.fileId);
    expect(body).toMatchObject({ conversationId: expect.any(String), secretToken: expect.any(String) });
    return route.fulfill({ contentType: 'image/png', body: Buffer.from(png, 'base64') });
  });
  await page.waitForFunction(() => (window as any).__MOCK_HAS_LISTENER__('fusen:open_settings'));
  await page.evaluate(() => (window as any).__MOCK_EMIT__('fusen:open_settings', { tab: 'conversation' }));
  const image = page.getByRole('img', { name: '開発者からの画像' });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBe(480);
  const sent = page.locator('[data-conversation-message="user-image"]');
  await expect(sent.getByText('画像付きお便り')).toBeVisible();
  await expect(sent.getByRole('img', { name: '送信した画像' })).toBeVisible();
  await sent.screenshot({ path: testInfo.outputPath('sent-feedback.png') });
});

test('画像の準備が失敗しても本文を送信し画像未送信を知らせる', async ({ page }) => {
  await mockTauriAPI(page);
  await page.route('**/conversation/poll', route => route.fulfill({ json: { messages: [] } }));
  let uploads = 0;
  await page.route('**/conversation/image', route => {
    uploads++;
    return route.fulfill({ status: 503, json: { error: 'unavailable' } });
  });
  let sent: any;
  await page.route('**/conversation/messages', route => {
    sent = route.request().postDataJSON();
    return route.fulfill({ json: { success: true } });
  });
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__MOCK_HAS_LISTENER__('fusen:open_settings'));
  await page.evaluate(() => (window as any).__MOCK_EMIT__('fusen:open_settings', { tab: 'conversation' }));
  await page.getByPlaceholder('開発者に伝えたいことを書いてください').fill('本文を届ける');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 8;
    const context = canvas.getContext('2d')!;
    context.fillStyle = '#2563eb';
    context.fillRect(0, 0, 8, 8);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await page.getByLabel('画像を添付').setInputFiles({ name: 'test.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') });
  await page.getByRole('button', { name: '送信', exact: true }).click();
  await expect(page.getByText('本文は送信しましたが、画像は送信できませんでした。画像は選択したまま残っています。')).toBeVisible();
  expect(sent.content).toBe('本文を届ける');
  expect(sent.fileIds).toEqual([]);
  expect(uploads).toBe(1);
  await expect(page.getByText('test.png', { exact: false })).toBeVisible();
});

test('本文送信の結果が不明なときは再送せず入力を保持する', async ({ page }) => {
  await mockTauriAPI(page);
  await page.route('**/conversation/poll', route => route.fulfill({ json: { messages: [] } }));
  let attempts = 0;
  await page.route('**/conversation/messages', route => { attempts++; return route.abort('failed'); });
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__MOCK_HAS_LISTENER__('fusen:open_settings'));
  await page.evaluate(() => (window as any).__MOCK_EMIT__('fusen:open_settings', { tab: 'conversation' }));
  const draft = page.getByPlaceholder('開発者に伝えたいことを書いてください');
  await draft.fill('結果を確認できない本文');
  await page.getByRole('button', { name: '送信', exact: true }).click();
  await expect(page.getByText('通信に失敗しました。時間をおいて再試行してください。')).toBeVisible();
  await expect(draft).toHaveValue('結果を確認できない本文');
  expect(attempts).toBe(1);
});

for (const environment of ['production', 'development'] as const) {
  test(`お便り送信は${environment}環境に対応したサーバーへ届く`, async ({ page }) => {
    await mockTauriAPI(page, { feedbackEnvironment: environment });
    let destination = '';
    await page.route('**/conversation/poll', route => route.fulfill({ json: { messages: [] } }));
    await page.route('**/conversation/messages', route => {
      destination = route.request().url();
      return route.fulfill({ json: { success: true } });
    });
    await page.goto('/');
    await page.waitForFunction(() => (window as any).__MOCK_HAS_LISTENER__('fusen:open_settings'));
    await page.evaluate(() => (window as any).__MOCK_EMIT__('fusen:open_settings', { tab: 'conversation' }));
    await page.getByPlaceholder('開発者に伝えたいことを書いてください').fill('接続先の確認');
    await page.getByRole('button', { name: '送信', exact: true }).click();
    const host = environment === 'production' ? 'ore-no-fusen.vercel.app' : 'ore-no-fusen-git-develop-uch54s-projects.vercel.app';
    await expect.poll(() => destination).toBe(`https://${host}/api/feedback/conversation/messages`);
  });
}

test('作者の開発版から本番へ手動取り込みでき、切替時にsecretと自動設定を解除する', async ({ page }) => {
  await mockTauriAPI(page, { language: 'en' });
  const requests: string[] = [];
  await page.route('**/discord/ingest', route => {
    requests.push(route.request().url());
    return route.fulfill({ json: { ingested: 1, rejected: [] } });
  });
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__MOCK_HAS_LISTENER__('fusen:open_settings'));
  await page.evaluate(() => (window as any).__MOCK_EMIT__('fusen:open_settings', {}));
  await page.locator('aside button').filter({ hasText: 'Admin Tools' }).click();
  await page.locator('summary').filter({ hasText: 'Developer Only' }).click();
  await page.getByLabel('Reply destination').selectOption('production');
  await page.locator('#discord-ingest-secret').fill('test-author-secret');
  await page.getByLabel('Save the ingest secret on this PC', { exact: true }).check();
  await page.getByRole('button', { name: 'Run Import', exact: true }).click();
  await expect(page.getByText('Imported: 1', { exact: true })).toBeVisible();
  expect(requests).toEqual(['https://ore-no-fusen.vercel.app/api/feedback/discord/ingest']);
  await page.getByLabel('Import Discord replies automatically every minute while this PC app is running').check();
  await page.getByLabel('Reply destination').selectOption('development');
  await expect(page.locator('#discord-ingest-secret')).toHaveValue('');
  await expect(page.getByLabel('Save the ingest secret on this PC', { exact: true })).not.toBeChecked();
  await expect(page.getByLabel('Import Discord replies automatically every minute while this PC app is running')).not.toBeChecked();
  const stored = await page.evaluate(() => ({
    secret: localStorage.getItem('ore-no-fusen.feedback.discord_ingest_secret'),
    enabled: localStorage.getItem('ore-no-fusen.feedback.discord_auto_ingest'),
    target: localStorage.getItem('ore-no-fusen.feedback.discord_ingest_target'),
  }));
  expect(stored).toEqual({ secret: null, enabled: null, target: 'development' });
  await page.getByRole('button', { name: 'Run Import', exact: true }).click();
  await expect(page.getByText('Enter the ingest secret.', { exact: true })).toBeVisible();
  expect(requests).toHaveLength(1);
});

test('お便りと返信を古い順に表示し、開いたときは最新が見える', async ({ page }) => {
  await mockTauriAPI(page, { announcements: [
    { id: 'new', title: '新しいお便り', body: '新しい本文', createdAt: '2026-09-26T10:00:00Z' },
    { id: 'old', title: '古いお便り', body: '古い本文', createdAt: '2026-09-25T10:00:00Z' },
  ] });
  await page.route('**/conversation/poll', route => route.fulfill({ json: { messages: [
    { messageId: 'latest', authorType: 'user', body: 'お便り「新しいお便り」（ID: new）への返信:\n最新の返事', createdAt: '2026-09-26T11:00:00Z', readByUser: true },
    { messageId: 'middle', authorType: 'developer', body: '途中の返事', createdAt: '2026-09-25T11:00:00Z', readByUser: true },
  ] } }));
  await page.goto('/');
  await page.waitForLoadState('networkidle');
  await page.waitForFunction(() => (window as any).__MOCK_HAS_LISTENER__('fusen:open_settings'));
  await page.evaluate(() => (window as any).__MOCK_EMIT__('fusen:open_settings', { tab: 'conversation' }));
  const history = page.locator('[data-conversation-history]');
  await expect(history.getByText('最新の返事')).toBeVisible();
  const order = await history.locator('article, [data-conversation-message]').allTextContents();
  expect(order[0]).toContain('古いお便り');
  expect(order[1]).toContain('途中の返事');
  expect(order[2]).toContain('新しいお便り');
  expect(order[3]).toContain('最新の返事');
  expect(order[3]).toContain('↳ このお便りへの返信');
  expect(order[3]).not.toContain('ID: new');
  await expect(history.locator('article').filter({ hasText: '新しいお便り' }).locator('[data-conversation-message="latest"]')).toBeVisible();
  await expect.poll(() => history.evaluate(element => element.scrollHeight - element.scrollTop - element.clientHeight)).toBeLessThan(2);
});

test('会話を開いている間の新着返信を入力欄の上で知らせる', async ({ page }) => {
  await page.clock.install({ time: new Date('2026-09-28T00:00:00Z') });
  await mockTauriAPI(page);
  let newReply = false;
  let acknowledge: (() => Promise<void>) | undefined;
  const previous = {
    messageId: 'sent-1', authorType: 'user', body: '以前に送ったお便り', createdAt: '2026-09-28T00:00:00Z', readByUser: true,
  };
  let unchangedChecks = 0;
  await page.route('**/conversation/poll', route => {
    if (newReply) {
      return route.fulfill({ json: { revision: 'after-reply', messages: [previous, {
        messageId: 'reply-1', authorType: 'developer', body: 'Discordからの返信です', createdAt: '2026-09-27T23:59:00Z', readByUser: false,
      }] } });
    }
    if (route.request().postDataJSON().knownRevision === 'before-reply') {
      unchangedChecks++;
      return route.fulfill({ json: { unchanged: true } });
    }
    return route.fulfill({ json: { revision: 'before-reply', messages: [previous] } });
  });
  await page.route('**/conversation/ack', route => new Promise<void>(resolve => {
    acknowledge=async()=>{await route.fulfill({json:{success:true}});resolve();};
  }));
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__MOCK_HAS_LISTENER__('fusen:open_settings'));
  await page.evaluate(() => (window as any).__MOCK_EMIT__('fusen:open_settings', { tab: 'conversation' }));
  await expect(page.locator('[data-conversation-history]')).toBeVisible();
  await expect(page.getByText('以前に送ったお便り')).toBeVisible();
  await page.clock.fastForward(60_000);
  await expect.poll(() => unchangedChecks).toBe(1);
  await expect(page.getByText('以前に送ったお便り')).toBeVisible();
  newReply = true;
  await page.clock.fastForward(60_000);
  await expect(page.getByText('開発者から新しい返信が届きました。')).toBeVisible();
  await expect(page.locator('[data-conversation-history]').getByText('Discordからの返信です')).toBeVisible();
  // Current behavior scrolls to the received message and acknowledges it
  // automatically. Keep the response pending to observe the transient notice.
  await page.clock.runFor(32);
  await expect.poll(()=>Boolean(acknowledge)).toBe(true);
  await acknowledge!();
  await expect(page.locator('[data-conversation-history]').getByText('Discordからの返信です')).toBeVisible();
  await expect(page.getByText('開発者から新しい返信が届きました。')).toHaveCount(0);
});
