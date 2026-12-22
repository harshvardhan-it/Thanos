import { useState, type FormEvent } from 'react'
import { AlertCircle, Eye, EyeOff, KeyRound, Loader2, User } from 'lucide-react'
import { loginUser, registerUser, setAuthToken } from '../lib/api'
import type { AuthUser } from '../types/thanos'

interface LoginPageProps {
  onAuthenticated: (token: string, user: AuthUser) => void
}

type AuthMode = 'login' | 'register'

export function LoginPage({ onAuthenticated }: LoginPageProps) {
  const [mode, setMode] = useState<AuthMode>('login')
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleModeSwitch = (nextMode: AuthMode) => {
    setMode(nextMode)
    setError(null)
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const cleanUsername = username.trim()
    if (cleanUsername.length < 3) {
      setError('Username must be at least 3 characters.')
      return
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }

    setSubmitting(true)
    setError(null)
    try {
      const response =
        mode === 'login'
          ? await loginUser(cleanUsername, password)
          : await registerUser(cleanUsername, password)
      setAuthToken(response.access_token)
      onAuthenticated(response.access_token, response.user)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Authentication failed.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="thanos-atmosphere relative flex min-h-dvh w-full flex-col items-center justify-center px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-[#C6A15B]/25 bg-[#0b0a0c]/90 p-6 shadow-[0_24px_80px_rgba(0,0,0,0.75)] backdrop-blur-xl sm:p-8">
        {/* Atelier Emblem & Title */}
        <div className="flex flex-col items-center text-center">
          <img
            src="/assets/logo-gauntlet.png"
            alt="THANOS Infinity Gauntlet Emblem"
            draggable={false}
            className="h-14 w-14 rounded-2xl object-contain drop-shadow-[0_0_24px_rgba(198,161,91,0.32)]"
          />
          <h1 className="mt-4 font-serif-editorial text-2xl font-medium tracking-[0.28em] text-[#F8EFE4]">
            THANOS
          </h1>
          <p className="mt-1 text-xs tracking-wide text-[#F8EFE4]/60">
            Harness Every Intelligence · Private Orchestration Vault
          </p>
        </div>

        {/* Sign In / Create Account Switcher */}
        <div
          role="tablist"
          aria-label="Authentication mode"
          className="mt-6 grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-white/[0.03] p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'login'}
            onClick={() => handleModeSwitch('login')}
            className={`min-h-10 rounded-lg px-3 py-2 text-xs font-medium transition ${
              mode === 'login'
                ? 'border border-[#C6A15B]/45 bg-[#C6A15B]/15 text-[#F8EFE4]'
                : 'border border-transparent text-[#F8EFE4]/55 hover:text-[#F8EFE4]'
            }`}
          >
            Sign In
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'register'}
            onClick={() => handleModeSwitch('register')}
            className={`min-h-10 rounded-lg px-3 py-2 text-xs font-medium transition ${
              mode === 'register'
                ? 'border border-[#C6A15B]/45 bg-[#C6A15B]/15 text-[#F8EFE4]'
                : 'border border-transparent text-[#F8EFE4]/55 hover:text-[#F8EFE4]'
            }`}
          >
            Create Account
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <div>
            <label
              htmlFor="thanos-auth-username"
              className="mb-1.5 block font-mono-code text-[11px] uppercase tracking-[0.14em] text-[#F8EFE4]/65"
            >
              Username
            </label>
            <div className="relative">
              <User className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#C6A15B]/70" />
              <input
                id="thanos-auth-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                placeholder="e.g. tony.stark"
                aria-label="Username"
                disabled={submitting}
                className="min-h-11 w-full rounded-xl border border-white/12 bg-white/[0.03] py-2.5 pl-10 pr-3.5 text-sm text-[#F8EFE4] placeholder:text-neutral-500 focus:border-[#C6A15B]/55 focus:outline-none disabled:opacity-60"
              />
            </div>
          </div>

          <div>
            <label
              htmlFor="thanos-auth-password"
              className="mb-1.5 block font-mono-code text-[11px] uppercase tracking-[0.14em] text-[#F8EFE4]/65"
            >
              Password
            </label>
            <div className="relative">
              <KeyRound className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#C6A15B]/70" />
              <input
                id="thanos-auth-password"
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                placeholder="At least 6 characters"
                aria-label="Password"
                disabled={submitting}
                className="min-h-11 w-full rounded-xl border border-white/12 bg-white/[0.03] py-2.5 pl-10 pr-11 text-sm text-[#F8EFE4] placeholder:text-neutral-500 focus:border-[#C6A15B]/55 focus:outline-none disabled:opacity-60"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg text-neutral-400 transition hover:bg-white/5 hover:text-[#F8EFE4]"
              >
                {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-red-500/35 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-200"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#C6A15B]/50 bg-[#C6A15B]/20 px-4 py-2.5 text-sm font-medium text-[#F8EFE4] transition hover:bg-[#C6A15B]/30 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin text-[#C6A15B]" />
                {mode === 'login' ? 'Signing in…' : 'Creating account…'}
              </>
            ) : mode === 'login' ? (
              'Sign In'
            ) : (
              'Create Account'
            )}
          </button>
        </form>

        <p className="mt-5 text-center text-[11px] text-[#F8EFE4]/45">
          {mode === 'login'
            ? 'Each account preserves its own isolated Infinity Stone conversation history.'
            : 'Usernames support 3–32 characters (letters, numbers, ., _, @, -).'}
        </p>
      </div>
    </div>
  )
}
