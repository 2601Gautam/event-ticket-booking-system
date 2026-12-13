import assert from 'node:assert/strict'
import test from 'node:test'
import { Authentication, credentials } from '../../src/auth/authentication.ts'

const email = 'reader@example.test'

test('registration rejects predictable secrets before hashing or persistence', async () => {
  const auth = new Authentication({}, {}, {})
  for (const password of ['River!7', 'river!67', 'River 67', 'river!lowercaseonly', 'RiverWithoutSpecial', 'fourteen chars', 'Password123456!', '123456789012345',
    'abcabcabcabcabc', 'abcdefghijklmnop', 'Qwertyuiop123456!', 'Reader@example.test',
    'reader123456789!', '                ', '😀'.repeat(8), 'a'.repeat(16)]) {
    await assert.rejects(auth.register(credentials(email, password)), {code:'INVALID_INPUT'})
  }
})

test('registration preserves an eight-character password and login accepts legacy lengths', async () => {
  const auth = new Authentication({
    register: (_, address, hash) => ({address, hash}),
    credentials: () => ({id:'user',passwordHash:'hash'}),
  }, {hash: value => value, verify: (_, value) => ['twelve chars','River!67'].includes(value)}, {issue: id => id})
  const input = credentials(email, 'River!67')
  assert.equal((await auth.register(input)).hash, input.password)
  assert.equal(await auth.login(input), 'user')
  assert.equal(await auth.login(credentials(email, 'twelve chars')), 'user')
})
