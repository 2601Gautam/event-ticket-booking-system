export type AccountMessage =
  | { kind: 'welcome' }
  | { kind: 'login' | 'changed'; at: number }
  | { kind: 'reset'; code: string }

export interface AccountMail {
  accepts(email: string): boolean
  send(email: string, message: AccountMessage): Promise<void>
}

export function notify(mail: AccountMail | undefined, email: string, message: AccountMessage) {
  if (!mail) return
  void Promise.resolve().then(() => mail.send(email, message))
    .catch(() => console.warn('Account email unavailable', message.kind))
}
