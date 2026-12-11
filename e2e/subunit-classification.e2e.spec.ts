import { expect, test } from '@playwright/test';
import path from 'node:path';
import fs from 'node:fs/promises';
import { nativeClippingLaunchOptions } from './helpers/native-clipping';

test.use({ launchOptions: nativeClippingLaunchOptions });

test('reviewing assignments updates subunit selections and survives Save All', async ({ page }) => {
    test.setTimeout(240000);
    await page.addInitScript(() => Object.defineProperty(window, 'showSaveFilePicker', { value: undefined, configurable: true }));
    await page.goto('/');
    await page.locator('#viewer-column-A-alignedto-file-input').setInputFiles(path.resolve('data/input/6XU6.cif'));
    await expect(page.getByRole('button', { name: /Hide 6XU6/i })).toBeVisible({ timeout: 120000 });
    const diagnostics = () => page.evaluate(() => (window as any).__ribocodeTestApi.getSubunitDiagnostics().alignedTo.subunitToChainIds as Record<string, string[]>);
    await expect.poll(async () => (await diagnostics()).Small?.includes('B2'), { timeout: 60000 }).toBe(true);
    expect((await diagnostics()).Large).toContain('A5');
    expect((await diagnostics()).Other).toContain('A9');
    const openReview = async () => {
        await page.locator('#viewer-column-A-select-zoom-controls-toggle-btn').click();
        await page.locator('#viewer-column-A-alignedto-subunit-controls-toggle-btn').click();
        await page.getByText(/^Review AlignedTo subunit assignments/).click();
    };
    await expect(page.getByText(/^Review AlignedTo subunit assignments/)).toHaveCount(0);
    await openReview();
    const subunitSelect = page.locator('#viewer-column-A-alignedto-subunit-select');
    await expect(subunitSelect).toHaveValue('');
    await expect(subunitSelect.locator('option[value="All"]')).toHaveCount(0);
    for (const action of ['zoom', 'highlight', 'inspect']) {
        await expect(page.locator(`#viewer-column-A-alignedto-${action}-subunit-btn`)).toBeDisabled();
    }
    await subunitSelect.selectOption('Small');
    await expect(page.locator('#viewer-column-A-alignedto-zoom-subunit-btn')).toBeEnabled();
    await expect(page.locator('#viewer-column-A-alignedto-inspect-subunit-btn').locator('..').locator('..')
        .getByText(/^Review AlignedTo subunit assignments/)).toBeVisible();
    const search = page.getByLabel('AlignedTo subunit assignment search');
    await search.fill('B2');
    await expect(page.getByLabel('AlignedTo chain B2 subunit assignment')).toBeVisible();
    await expect(page.getByLabel('AlignedTo chain A9 subunit assignment')).toHaveCount(0);
    await search.fill('no matching chain xyz');
    await expect(page.getByText('No matching chains.')).toBeVisible();
    await search.fill('');
    const rna = page.getByLabel('AlignedTo chain B2 subunit assignment');
    const ambiguous = page.getByLabel('AlignedTo chain A9 subunit assignment');
    await expect(rna).toHaveValue('auto');
    await expect(rna.locator('option:checked')).toHaveText('Automatic: Small');
    await ambiguous.selectOption('Small');
    await rna.selectOption('Other');
    await expect.poll(async () => (await diagnostics()).Small.includes('A9')).toBe(true);
    expect((await diagnostics()).Other).toContain('B2');

    await page.click('#session-menu-btn');
    const plainDownload = page.waitForEvent('download');
    await page.locator('#session-menu-dropdown .session-menu-item:text-is("Save")').click();
    const plainPath = await (await plainDownload).path();
    expect(plainPath).toBeTruthy();
    const session = JSON.parse(await fs.readFile(plainPath!, 'utf8'));
    expect(session.uiState.subunitOverrides.alignedTo).toEqual(expect.arrayContaining([
        { chainId: 'A9', assignment: 'Small' }, { chainId: 'B2', assignment: 'Other' },
    ]));

    await page.click('#session-menu-btn');
    const download = page.waitForEvent('download');
    await page.locator('#session-menu-dropdown .session-menu-item:text-is("Save All")').click();
    const savedPath = await (await download).path();
    expect(savedPath).toBeTruthy();
    await page.reload();
    await page.locator('#session-menu-file-input-all').setInputFiles(savedPath!);
    await expect(page.getByRole('button', { name: /Hide 6XU6/i })).toBeVisible({ timeout: 120000 });
    await expect.poll(async () => (await diagnostics()).Small?.includes('A9'), { timeout: 60000 }).toBe(true);
    expect((await diagnostics()).Other).toContain('B2');
    await openReview();
    await expect(subunitSelect).toHaveValue('Small');
    await expect(page.getByLabel('AlignedTo chain B2 subunit assignment')).toHaveValue('Other');
    await page.getByLabel('AlignedTo chain B2 subunit assignment').selectOption('auto');
    await expect.poll(async () => (await diagnostics()).Small.includes('B2')).toBe(true);
});
