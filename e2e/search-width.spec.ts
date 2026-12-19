import { expect, test } from '@playwright/test';
import { mockTauriAPI } from './mock-tauri';

for (const language of ['ja', 'en'] as const) {
    test(`検索欄とボタンが狭い画面でも収まる (${language})`, async ({ page }) => {
        await mockTauriAPI(page, { language });
        await page.goto('/');
        await page.waitForFunction(() => (window as any).__MOCK_HAS_LISTENER__?.('fusen:open_search'));
        await page.evaluate(() => (window as any).__MOCK_EMIT__('fusen:open_search', { sourceLabel: 'test' }));
        const input = page.getByPlaceholder(language === 'ja' ? '全付箋を検索...' : 'Search all notes...');
        const button = page.getByRole('button', { name: language === 'ja' ? '検索' : 'Search', exact: true });
        await input.fill('QA1219-no-hit');
        const status = page.getByRole('status').filter({ hasText: /Enter|検索結果がありません|No results found/ });
        await expect(status).toHaveText(language === 'ja' ? 'Enterで検索' : 'Press Enter to search');
        await input.press('Enter');
        await expect(status).toHaveText(language === 'ja' ? '検索結果がありません' : 'No results found');
        await input.clear();
        await expect(status).toHaveCount(0);
        for (const width of [240, 320, 360, 600]) {
            await page.setViewportSize({ width, height: width === 600 ? 450 : 300 });
            await input.fill('テスト');
            await expect(button).toBeInViewport({ ratio: 1 });
            await expect(input).toBeInViewport({ ratio: 1 });
            const field = await input.boundingBox();
            const action = await button.boundingBox();
            expect(field!.x + field!.width).toBeLessThanOrEqual(action!.x);
            expect(field!.width).toBeGreaterThan(100);
            await button.click();
            await expect(page.getByRole('button', { name: /note.md/ }).first()).toBeVisible();
            await expect(page.getByTitle(/次へ|Next/)).toBeInViewport({ ratio: 1 });
            await page.screenshot({ path: `tmp/verify1219/search-${language}-${width}.png` });
            await input.fill('');
        }
    });
}
