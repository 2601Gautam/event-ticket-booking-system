// Run from the repository root against disposable loopback PostgreSQL and the production build.
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { once } from 'node:events'
import { createRequire } from 'node:module'
import { test } from 'node:test'
import { resolve } from 'node:path'
import express from 'express'
import { chromium } from '@playwright/test'
import { isolatedDatabase, migrate } from '../../tests/postgres/database.mjs'
import { createAuthenticatedApi } from '../../src/http/authenticated-api.ts'
import { accountEmail } from '../../src/infrastructure/brevo.ts'
import { accountLetter, confirmation } from '../../src/infrastructure/email-templates.ts'

const axe = createRequire(import.meta.url).resolve('axe-core/axe.min.js')

test('recover through a browser and a local capture of the actual email payload', async t => {
  const pool = await isolatedDatabase(t)
  await migrate(pool)
  const inbox = []
  const accountMail = accountEmail({
    BOOKING_EMAIL_ENABLED: 'true', BOOKING_EMAIL_FROM: 'boxoffice@example.test',
    BOOKING_EMAIL_TEST_RECIPIENT: 'buyer@example.test', BREVO_API_KEY: 'fixture',
  }, async (_, init) => {
    inbox.push(JSON.parse(init.body))
    return new Response('{}', { status: 201 })
  })
  const app = express()
  app.use(express.static('frontend/dist'))
  app.get(['/login', '/forgot-password', '/register', '/events'], (_, res) => res.sendFile(resolve('frontend/dist/index.html')))
  const server = app.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const base = 'http://127.0.0.1:' + server.address().port
  app.use(createAuthenticatedApi(pool, { signingKey: randomBytes(32), accountMail, origins: [base] }))
  const browser = await chromium.launch({ channel: process.env.PLAYWRIGHT_CHANNEL })
  t.after(() => browser.close())
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  await page.route('**/*', route => route.request().url().startsWith(base + '/') ? route.continue() : route.abort())
  page.on('response', r => {
    if (r.status() >= 400 && !r.url().endsWith('/api/auth/session')) console.log('Error loading', new URL(r.url()).pathname, r.status())
  })
  page.setDefaultTimeout(8000)
  async function inspect(name, width, audit = false) {
    await page.setViewportSize({ width, height: 844 })
    await page.evaluate(() => document.fonts.ready)
    if (audit) {
      await page.addScriptTag({ path: axe })
      const issues = await page.evaluate(async () => (await window.axe.run(document)).violations.map(v => [v.id, v.impact]))
      assert.deepEqual(issues.filter(([, impact]) => ['serious', 'critical'].includes(impact)), [], name + ' ' + JSON.stringify(issues))
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), name + ' overflow')
    if (!audit) {
      const splitLabels = await page.locator('tr > td:first-child:nth-last-child(2)').evaluateAll(labels => labels.filter(label => {
        const range = document.createRange()
        range.selectNodeContents(label)
        return range.getClientRects().length > 1
      }).length)
      assert.equal(splitLabels, 0, 'Keep email labels intact at ' + width)
    }
    await page.screenshot({ path: 'frontend/test-results/mail/' + name + '-' + width + '.png', fullPage: true })
  }
  const click = name => page.getByRole('button', { name, exact: true }).click()
  const fill = (name, value) => page.getByLabel(name, { exact: true }).fill(value)
  await page.goto(base + '/register')
  await fill('Email', 'buyer@example.test')
  await fill('Password', 'Concert! Autumn 63')
  await click('Create account')
  await page.getByText('Account created.', { exact: false }).waitFor()
  await inspect('login', 1440, true)
  await page.getByRole('link', { name: 'Forgot password?' }).click()
  await inspect('request', 390, true)
  await click('Send code')
  await page.getByLabel('Six-digit code').waitFor()
  for (const width of [390, 768, 1440]) await inspect('reset', width, true)
  const code = inbox[1].textContent.match(/\b[0-9]{6}\b/)?.[0]
  assert.ok(code && inbox[1].htmlContent.includes(code))
  await fill('Six-digit code', code)
  await fill('New password', 'Night! Market 73')
  await click('Reset password')
  await page.getByText('Password updated.', { exact: false }).waitFor()
  await fill('Password', 'Night! Market 73')
  await click('Sign in')
  await page.getByRole('heading', { name: 'Upcoming events' }).waitFor()
  assert.deepEqual(inbox.map(m => m.subject), ['Welcome to House List', 'Reset your password', 'Password changed', 'New sign-in'].map(s => 'House List | ' + s))
  const ticket = confirmation({
    name: 'Midnight Jazz Ensemble', venue: 'The Opera House, Mumbai', tickets: 2, totalPrice: 240000,
    reference: 'ab9350de-d389-4392-a83e-1fdaf60281b0', startsAt: Date.UTC(2030, 0, 12, 14),
  }, 'INR')
  const samples = { ticket, welcome: inbox[0], loginMail: inbox[3], updated: inbox[2], otp: accountLetter({ kind: 'reset', code: '123456' }) }
  for (const [name, sample] of Object.entries(samples)) {
    await page.setContent(sample.htmlContent)
    for (const width of [320, 390, 768]) await inspect(name, width)
  }
})
