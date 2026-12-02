// Only synthetic messages cross these anonymous pipes. Keep live links and codes out of test logs.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createInterface } from 'node:readline';
import { chromium, expect } from '@playwright/test';

const input = createInterface({ input: process.stdin });
const messages = input[Symbol.asyncIterator]();
async function receive() {
  const { value, done } = await messages.next();
  if (done) throw new Error('Recette interrompue');
  return JSON.parse(value);
}

const { invitation, pin, digest } = await receive();
const browser = await chromium.launch({
  args: ['--ignore-certificate-errors-spki-list=' + pin],
  ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE } : {}),
});
try {
  const page = await browser.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(invitation);
  await page.getByRole('button', { name: 'Demander mon code' }).click();
  await expect(page.getByRole('status')).toContainText('Demande de code enregistrée');
  assert.equal(new URL(page.url()).hash, '');
  console.log('code');
  await page.getByLabel('Code reçu par e-mail').fill(await receive());
  await page.getByRole('button', { name: 'Ouvrir le dossier' }).click();
  const download = page.getByRole('button', { name: 'Télécharger' });
  const event = page.waitForEvent('download', { timeout: 15000 });
  await download.click();
  const file = await event;
  const hash = createHash('sha256');
  for await (const chunk of await file.createReadStream()) hash.update(chunk);
  assert.equal(hash.digest('hex'), digest);
  console.log('revoke');
  assert.equal(await receive(), 'revoked');
  const rejected = page.waitForResponse(r => new URL(r.url()).pathname === '/v1/guest-file');
  await download.click();
  assert.equal((await rejected).status(), 404);
  await expect(page.getByRole('alert')).toBeVisible();
} finally {
  await browser.close();
  input.close();
}
