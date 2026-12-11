import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('https://hrms.quantumqlabs.com/login');
});

test('has title', async ({ page }) => {
  // Expect a title "to contain" a substring.
  await expect(page).toHaveTitle(/BSmartHR by BENIEVA/);
});

test('Signin', async ({ page }) => {
  // Expects page to have a heading with the name of Installation.
  await expect(page.getByRole('heading', { name: 'Signin' })).toBeVisible();
});