import { expect, test } from '@playwright/test';

test('placeholder page loads and switches between English and Hindi', async ({ page }) => {
  await page.goto('/');

  await expect(page.getByRole('heading', { name: 'Hospital Management System' })).toBeVisible();

  await page.getByRole('button', { name: 'हिन्दी' }).click();
  await expect(page.getByRole('heading', { name: 'अस्पताल प्रबंधन प्रणाली' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'hi');

  // the choice survives a reload
  await page.reload();
  await expect(page.getByRole('heading', { name: 'अस्पताल प्रबंधन प्रणाली' })).toBeVisible();

  await page.getByRole('button', { name: 'English' }).click();
  await expect(page.getByRole('heading', { name: 'Hospital Management System' })).toBeVisible();
});
