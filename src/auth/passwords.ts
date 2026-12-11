import { randomBytes } from 'node:crypto'
import argon2 from 'argon2'
import type { Passwords } from './authentication.ts'

const options = { type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const
let dummyHash: Promise<string> | undefined

export const passwords: Passwords = {
  hash: value => argon2.hash(value, options),
  verify: (hash, value) => argon2.verify(hash, value),
  async verifyMissing(value) {
    dummyHash ??= argon2.hash(randomBytes(32), options)
    await argon2.verify(await dummyHash, value)
  },
}
