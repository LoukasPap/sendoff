import { CognitoJwtVerifier } from 'aws-jwt-verify'
import type { RequestHandler } from 'express'
import type { Config } from './config.ts'
import { HttpError } from './errors.ts'

declare global {
  namespace Express {
    interface Request {
      /** The signed-in user: the `sub` claim of a verified Cognito token. */
      userId: string
    }
  }
}

/**
 * Sets `req.userId` from the credentials, or rejects with 401.
 * The user id never comes from the request body or URL.
 */
export function createAuthMiddleware(config: Config): RequestHandler {
  if (config.AUTH_MODE === 'dev') {
    return (req, _res, next) => {
      const userId = req.header('x-dev-user-id')
      if (!userId) return next(new HttpError(401, 'Missing x-dev-user-id header (AUTH_MODE=dev).'))
      req.userId = userId
      next()
    }
  }

  const verifier = CognitoJwtVerifier.create({
    userPoolId: config.COGNITO_USER_POOL_ID!,
    clientId: config.COGNITO_CLIENT_ID!,
    tokenUse: 'access',
  })

  return async (req, _res, next) => {
    const [scheme, token] = (req.header('authorization') ?? '').split(' ')
    if (scheme?.toLowerCase() !== 'bearer' || !token) {
      return next(new HttpError(401, 'Missing bearer token.'))
    }
    try {
      const payload = await verifier.verify(token)
      req.userId = payload.sub
      next()
    } catch {
      next(new HttpError(401, 'Invalid or expired token.'))
    }
  }
}
