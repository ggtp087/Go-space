import { useEffect } from 'react'
import { ApiError } from './api/client'
import { useAuth } from '../state/AuthContext'

/** A signed-in request answered 401 (session expired or ended): drop to signed out, so RequireAuth sends the user to /login. */
export function useSessionEndedOn401(error: Error | null): void {
  const { sessionEnded } = useAuth()
  const ended = error instanceof ApiError && error.status === 401
  useEffect(() => {
    if (ended) sessionEnded()
  }, [ended, sessionEnded])
}
