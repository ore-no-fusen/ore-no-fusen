import { expect, test } from '@playwright/test';
import { mockTauriAPI } from './mock-tauri';

test('旧設定が有効でも自動取り込みせず、手動取り込みはできる', async ({ page }) => {
  await mockTauriAPI(page);
  await page.addInitScript(() => {
    localStorage.setItem('ore-no-fusen.feedback.discord_auto_ingest', 'true');
    localStorage.setItem('ore-no-fusen.feedback.discord_ingest_secret', 'author-secret');
    localStorage.setItem('ore-no-fusen.feedback.discord_ingest_target', 'development');
  });
  const requests: { url: string; body: string | null }[] = [];
  await page.route('**/api/feedback/discord/ingest', async (route) => {
    requests.push({ url: route.request().url(), body: route.request().postData() });
    await route.fulfill({ json: { ingested: 0, rejected: [] } });
  });
  await page.clock.install();
  await page.goto('/');
  await page.waitForFunction(() => (window as any).__MOCK_HAS_LISTENER__('fusen:open_settings'));
  await page.evaluate(() => (window as any).__MOCK_EMIT__('fusen:open_settings', { tab: 'advanced' }));
  await page.locator('summary').filter({ hasText: '開発者専用' }).click();
  await expect(page.getByRole('checkbox', { name: 'このPCにingest secretを保存する' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: /約1分ごとに自動取り込み/ })).toHaveCount(0);
  await page.clock.fastForward(125_000);
  expect(requests).toEqual([]);

  await page.getByRole('button', { name: '取り込み実行' }).click();
  await expect(page.getByText('取り込み: 0 件')).toBeVisible();
  expect(requests).toEqual([{
    url: 'https://ore-no-fusen-git-develop-uch54s-projects.vercel.app/api/feedback/discord/ingest',
    body: '{}',
  }]);
});
