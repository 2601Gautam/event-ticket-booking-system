import { minimumPasswordLength, newPasswordIssue } from './new-password.ts'
import { notify, type AccountMail } from './account-mail.ts'
import { randomUUID } from 'node:crypto'
import { EngineError } from '../shared/engine-error.ts'

export type Role = 'USER' | 'ADMIN'
export type Account = Readonly<{ id: string; email: string; role: Role }>
export type Credentials = Readonly<{ email: string; password: string }>
export type Login = Readonly<{ accessToken: string; tokenType: 'Bearer'; expiresIn: number }>

export interface Accounts {
  register(id: string, email: string, hash: string): Promise<Account>
  credentials(email: string): Promise<(Account & { passwordHash: string | null; version: number }) | undefined>
  actor(id: string, version: number): Promise<Account | undefined>
}

export interface Passwords {
  hash(value: string): Promise<string>
  verify(hash: string, value: string): Promise<boolean>
  verifyMissing(value: string): Promise<void>
}

export interface AccessTokens {
  issue(id: string, version?: number): Promise<Login>
  verify(value: string): Promise<{ id: string; expiresIn: number; version?: number }>
}

export function normalizedEmail(email: unknown) {
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : ''
  if (normalized.length > 254 || !/^[^\s@\x00-\x1f\x7f]+@[^\s@\x00-\x1f\x7f]+\.[^\s@\x00-\x1f\x7f]+$/u.test(normalized)) {
    throw new EngineError('INVALID_INPUT', 'Invalid email or password')
  }
  return normalized
}

export function credentials(email: unknown, password: unknown): Credentials {
  const normalized = normalizedEmail(email)
  if (typeof password !== 'string' || password.length < minimumPasswordLength || Buffer.byteLength(password) > 256 || password.includes('\0')) {
    throw new EngineError('INVALID_INPUT', 'Invalid email or password')
  }
  return { email: normalized, password }
}

export function requireNewPassword(input: Credentials) {
  const issue = newPasswordIssue(input.password, input.email)
  if (issue) throw new EngineError('INVALID_INPUT', issue)
}

export class Authentication {
  private readonly accounts: Accounts
  private readonly passwords: Passwords
  private readonly tokens: AccessTokens

  private readonly mail?: AccountMail
  private readonly clock: () => number

  constructor(accounts: Accounts, passwords: Passwords, tokens: AccessTokens, mail?: AccountMail, clock = Date.now) {
    this.mail = mail
    this.clock = clock
    this.accounts = accounts
    this.passwords = passwords
    this.tokens = tokens
  }

  async register(input: Credentials): Promise<Account> {
    requireNewPassword(input)
    const account = await this.accounts.register(randomUUID(), input.email, await this.passwords.hash(input.password))
    notify(this.mail, input.email, { kind: 'welcome' })
    return account
  }

  async login(input: Credentials): Promise<Login> {
    const account = await this.accounts.credentials(input.email)
    if (!account?.passwordHash) {
      await this.passwords.verifyMissing(input.password)
      throw new EngineError('INVALID_CREDENTIALS', 'Invalid email or password')
    }
    if (!await this.passwords.verify(account.passwordHash, input.password)) {
      throw new EngineError('INVALID_CREDENTIALS', 'Invalid email or password')
    }
    const session = await this.tokens.issue(account.id, account.version)
    notify(this.mail, input.email, { kind: 'login', at: this.clock() })
    return session
  }

  async authenticate(token: string): Promise<Account> {
    return (await this.session(token)).actor
  }

  async session(token: string): Promise<{ actor: Account; expiresIn: number }> {
    const { id, expiresIn, version = 0 } = await this.tokens.verify(token)
    const actor = await this.accounts.actor(id, version)
    if (!actor) throw new EngineError('UNAUTHENTICATED', 'Authentication required')
    return { actor, expiresIn }
  }
}
