export type AccountMessage =
  | { kind: 'welcome' }
  | { kind: 'login' | 'changed'; at: number }
  | { kind: 'reset'; code: string }

export interface AccountMail {
  accepts(email: string): boolean
  send(email: string, message: AccountMessage): Promise<void>
}
