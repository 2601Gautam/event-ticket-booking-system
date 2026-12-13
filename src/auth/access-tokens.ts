import { SignJWT, jwtVerify } from 'jose'
import { EngineError } from '../shared/engine-error.ts'
import type { AccessTokens } from './authentication.ts'

const issuer = 'event-ticket-booking'
const audience = 'event-ticket-api'
const ttl = 900

export function accessTokens(key: Uint8Array, clock = Date.now): AccessTokens {
  if (key.byteLength < 32) throw new Error('JWT signing key must contain at least 32 bytes')
  const keyBytes = Uint8Array.from(key)
  let imported: Promise<CryptoKey> | undefined
  const signingKey = () => {
    imported ??= crypto.subtle.importKey('raw', keyBytes, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify'])
    return imported
  }
  return {
    async issue(id, version = 0) {
      const now = Math.floor(clock() / 1000)
      const accessToken = await new SignJWT(version ? { ver: version } : {})
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setSubject(id).setIssuer(issuer).setAudience(audience)
        .setIssuedAt(now).setExpirationTime(now + ttl).sign(await signingKey())
      return { accessToken, tokenType: 'Bearer', expiresIn: ttl }
    },
    async verify(token) {
      try {
        const now = clock()
        const { payload } = await jwtVerify(token, await signingKey(), {
          algorithms: ['HS256'], typ: 'JWT', issuer, audience,
          requiredClaims: ['sub', 'iat', 'exp'], maxTokenAge: ttl, currentDate: new Date(now),
        })
        if (!payload.sub || !/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(payload.sub)) throw new Error()
        if (typeof payload.exp !== 'number') throw new Error()
        const version = payload.ver ?? 0
        if (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 0) throw new Error()
        return { id: payload.sub, ...(version ? { version } : {}), expiresIn: (payload.exp * 1000 - now) / 1000 }
      } catch {
        throw new EngineError('UNAUTHENTICATED', 'Authentication required')
      }
    },
  }
}
