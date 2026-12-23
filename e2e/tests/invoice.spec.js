import { test, expect } from '@playwright/test';
import { execSync } from 'node:child_process';
import fs from 'node:fs';

// The dev OTP is printed to the API console: read it from a log file or from docker compose logs.
function readCode(last3) {
  const log = process.env.API_LOG
    ? fs.readFileSync(process.env.API_LOG, 'utf8')
    : execSync('docker compose logs --no-color api', { cwd: '..' }).toString();
  const codes = [...log.matchAll(new RegExp(`\\[DEV OTP\\] \\*\\*\\*${last3} -> (\\d{6})`, 'g'))];
  return codes.at(-1)?.[1];
}

test('log in, speak a command (mock audio), confirm, see the invoice', async ({ page }) => {
  const phone = `030${String(Date.now()).slice(-8)}`;
  const tap = async (digits) => { for (const d of digits) await page.getByTestId(`key-${d}`).click(); };

  await page.goto('/');
  await tap(phone);
  await page.getByTestId('key-✔').click();
  await expect.poll(() => readCode(phone.slice(-3))).toBeTruthy();
  await tap(readCode(phone.slice(-3)));
  await page.getByTestId('key-✔').click();
  await page.getByTestId('lang-pnb').click();

  const speak = async (sentence) => {
    await page.getByTestId('mock-text').fill(sentence);
    await page.getByTestId('mic').click();
    await page.waitForTimeout(1000);
    await page.getByTestId('mic').click();
  };
  await speak('Riaz Store'); // onboarding: business name
  await expect(page.locator('header')).toContainText('Riaz Store');

  await speak('Send an invoice of Rs. 12,000 to Mr. Ahmed for the sewing machine he bought');
  const card = page.getByTestId('current');
  await expect(card).toHaveAttribute('data-status', 'needs_choice');
  await page.getByTestId('new-customer').click();
  await page.getByTestId('confirm').click();
  await expect(card).toHaveAttribute('data-status', 'done');
  await expect(card).toContainText('#1');
  await expect(card).toContainText('12,000');
});
