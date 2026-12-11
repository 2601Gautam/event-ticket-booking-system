import { accessTokens } from '../../src/auth/access-tokens.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { accessTokens } from '../../src/auth/access-tokens.ts'

test('the JWT adapter keeps the configured key stable when the input buffer changes', async () => {
  const key = Buffer.alloc(32, 109)
  const id = '20000000-0000-4000-8000-000000000001'
  const tokens = accessTokens(key, () => 0)
  const { accessToken } = await tokens.issue(id)
  key.fill(1)
  assert.equal(await tokens.verify(accessToken), id)
  const next = await tokens.issue(id)
  assert.equal(next.accessToken, accessToken)
})
