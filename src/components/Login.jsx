import { useEffect, useMemo, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { FiEye, FiEyeOff } from 'react-icons/fi'
import {
  isTenantAuthenticated,
  requireTenantSlugOrMessage,
  saveTenantAuthSession,
  tenantLoginWithOtp,
  tenantLoginWithPassword,
  tenantRequestLoginOtp,
  tenantRequestPasswordResetOtp,
  tenantResetPassword,
  tenantSignupCustomer,
} from '../api/tenantAuth'
import './Login.css'

const emptySignup = {
  first_name: '',
  middle_name: '',
  last_name: '',
  email: '',
  mobile_number: '',
  city: '',
  password: '',
  confirm_password: '',
}

function friendlyError(err, fallback) {
  const data = err?.response?.data
  if (!data) return err?.message || fallback
  if (typeof data === 'string' && data.trim()) return data.trim()
  if (typeof data.detail === 'string') return data.detail
  if (typeof data.message === 'string') return data.message
  if (typeof data.error === 'string') return data.error
  if (typeof data === 'object') {
    const key = Object.keys(data)[0]
    const val = data[key]
    if (Array.isArray(val) && val[0]) return String(val[0])
    if (typeof val === 'string') return val
  }
  return fallback
}

const Login = () => {
  const navigate = useNavigate()
  const location = useLocation()
  const tenantCheck = useMemo(() => requireTenantSlugOrMessage(), [])

  const initialView =
    location.pathname === '/signup' || location.state?.authMode === 'signup' ? 'signup' : 'login'

  const [view, setView] = useState(initialView)
  const [method, setMethod] = useState('password')
  const [status, setStatus] = useState({ type: '', message: '' })
  const [isLoading, setIsLoading] = useState(false)

  const [passwordForm, setPasswordForm] = useState({ email: '', password: '' })
  const [showLoginPassword, setShowLoginPassword] = useState(false)

  const [otpForm, setOtpForm] = useState({ contact: '', otp: '' })
  const [otpSent, setOtpSent] = useState(false)

  const [signupForm, setSignupForm] = useState(emptySignup)
  const [showSignupPassword, setShowSignupPassword] = useState(false)
  const [showSignupConfirm, setShowSignupConfirm] = useState(false)

  const [forgotForm, setForgotForm] = useState({
    username: '',
    otp: '',
    new_password: '',
    confirm_password: '',
  })
  const [forgotOtpSent, setForgotOtpSent] = useState(false)
  const [showForgotPassword, setShowForgotPassword] = useState(false)
  const [showForgotConfirm, setShowForgotConfirm] = useState(false)

  const [showTokenPanel, setShowTokenPanel] = useState(false)
  const [tokenValue, setTokenValue] = useState('')

  const resumeAfterAuth = () => {
    const from = location.state?.from
    const bookingState = location.state?.bookingState
    if (typeof from === 'string' && from.startsWith('/') && from !== '/login' && from !== '/signup') {
      navigate(from, { replace: true, state: bookingState || undefined })
      return
    }
    navigate('/', { replace: true })
  }

  useEffect(() => {
    if (isTenantAuthenticated()) resumeAfterAuth()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only redirect once when already authed on mount
  }, [])

  useEffect(() => {
    if (location.pathname === '/signup') setView('signup')
    else if (location.state?.authMode === 'signup') setView('signup')
    else if (location.state?.authMode === 'login') setView('login')
  }, [location.pathname, location.state?.authMode])

  const disabled = isLoading || !tenantCheck.ok

  const setError = (message) => setStatus({ type: 'error', message })
  const setInfo = (message) => setStatus({ type: '', message })

  const openLogin = () => {
    setView('login')
    setStatus({ type: '', message: '' })
    setMethod('password')
    navigate('/login', { replace: true, state: location.state })
  }

  const openSignup = () => {
    setView('signup')
    setStatus({ type: '', message: '' })
    navigate('/signup', { replace: true, state: location.state })
  }

  const openForgot = () => {
    setView('forgot')
    setForgotOtpSent(false)
    setStatus({ type: '', message: '' })
  }

  const switchMethod = (next) => {
    setMethod(next)
    setStatus({ type: '', message: '' })
    if (next === 'otp') setOtpSent(false)
  }

  const handlePasswordLogin = async (e) => {
    e.preventDefault()
    if (!passwordForm.email || !passwordForm.password) {
      setError('Email and password are required.')
      return
    }
    setIsLoading(true)
    setStatus({ type: '', message: '' })
    try {
      const data = await tenantLoginWithPassword({
        username: passwordForm.email.trim(),
        password: passwordForm.password,
      })
      saveTenantAuthSession(data)
      resumeAfterAuth()
    } catch (err) {
      setError(friendlyError(err, 'Invalid email or password.'))
    } finally {
      setIsLoading(false)
    }
  }

  const handleSendOtp = async (e) => {
    e.preventDefault()
    if (!otpForm.contact.trim()) {
      setError('Email or phone is required.')
      return
    }
    setIsLoading(true)
    setStatus({ type: '', message: '' })
    try {
      await tenantRequestLoginOtp({ username: otpForm.contact.trim() })
      setOtpSent(true)
      setInfo(`OTP sent to ${otpForm.contact.trim()}`)
    } catch (err) {
      setError(friendlyError(err, 'Could not send OTP. Please try again.'))
    } finally {
      setIsLoading(false)
    }
  }

  const handleVerifyOtp = async (e) => {
    e.preventDefault()
    if (!otpForm.otp.trim()) {
      setError('Enter the OTP.')
      return
    }
    setIsLoading(true)
    setStatus({ type: '', message: '' })
    try {
      const data = await tenantLoginWithOtp({
        username: otpForm.contact.trim(),
        otp: otpForm.otp.trim(),
      })
      saveTenantAuthSession(data)
      resumeAfterAuth()
    } catch (err) {
      setError(friendlyError(err, 'OTP verification failed.'))
    } finally {
      setIsLoading(false)
    }
  }

  const handleSignup = async (e) => {
    e.preventDefault()
    if (!signupForm.first_name.trim() || !signupForm.last_name.trim()) {
      setError('First and last name are required.')
      return
    }
    if (!signupForm.email.trim() || !signupForm.mobile_number.trim()) {
      setError('Email and mobile are required.')
      return
    }
    if (!signupForm.password || signupForm.password.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }
    if (signupForm.password !== signupForm.confirm_password) {
      setError('Passwords do not match.')
      return
    }
    setIsLoading(true)
    setStatus({ type: '', message: '' })
    try {
      const data = await tenantSignupCustomer({
        email: signupForm.email.trim(),
        password: signupForm.password,
        confirm_password: signupForm.confirm_password,
        first_name: signupForm.first_name.trim(),
        middle_name: signupForm.middle_name.trim(),
        last_name: signupForm.last_name.trim(),
        mobile_number: signupForm.mobile_number.trim(),
        city: signupForm.city.trim(),
      })
      if (data?.tokens?.access || data?.access) {
        saveTenantAuthSession(data)
        resumeAfterAuth()
        return
      }
      setPasswordForm((p) => ({ ...p, email: signupForm.email.trim() }))
      setSignupForm(emptySignup)
      setView('login')
      setMethod('password')
      setInfo('Account created successfully! Please sign in.')
      navigate('/login', { replace: true, state: location.state })
    } catch (err) {
      setError(friendlyError(err, 'Registration failed. Please try again.'))
    } finally {
      setIsLoading(false)
    }
  }

  const handleSendResetOtp = async (e) => {
    e.preventDefault()
    if (!forgotForm.username.trim()) {
      setError('Email or phone is required.')
      return
    }
    setIsLoading(true)
    setStatus({ type: '', message: '' })
    try {
      await tenantRequestPasswordResetOtp({ username: forgotForm.username.trim() })
      setForgotOtpSent(true)
      setInfo(`OTP sent to ${forgotForm.username.trim()}`)
    } catch (err) {
      setError(friendlyError(err, 'Could not send reset OTP.'))
    } finally {
      setIsLoading(false)
    }
  }

  const handleResetPassword = async (e) => {
    e.preventDefault()
    if (!forgotForm.otp.trim() || !forgotForm.new_password) {
      setError('OTP and new password are required.')
      return
    }
    if (forgotForm.new_password.length < 6) {
      setError('Password must be at least 6 characters.')
      return
    }
    if (forgotForm.new_password !== forgotForm.confirm_password) {
      setError('Passwords do not match.')
      return
    }
    setIsLoading(true)
    setStatus({ type: '', message: '' })
    try {
      await tenantResetPassword({
        username: forgotForm.username.trim(),
        otp: forgotForm.otp.trim(),
        new_password: forgotForm.new_password,
      })
      setForgotForm({ username: '', otp: '', new_password: '', confirm_password: '' })
      setForgotOtpSent(false)
      setView('login')
      setInfo('Password updated. Please sign in.')
    } catch (err) {
      setError(friendlyError(err, 'Could not reset password.'))
    } finally {
      setIsLoading(false)
    }
  }

  const handleTokenLogin = (e) => {
    e.preventDefault()
    setStatus({
      type: 'error',
      message: 'Token login API / backend is under progress…',
    })
  }

  const title =
    view === 'signup' ? 'Create account' : view === 'forgot' ? 'Reset password' : 'Sign in'
  const lead =
    view === 'signup'
      ? 'Register as a customer for this care site.'
      : view === 'forgot'
        ? 'Verify with OTP, then choose a new password.'
        : 'Sign in with password or OTP.'

  return (
    <div className="tenant-login-page">
      <div className={`tenant-login-card ${view === 'signup' ? 'is-signup' : ''}`}>
        <p className="tenant-login-eyebrow">Vaishnavi Medicare</p>
        <h1>{title}</h1>
        <p className="tenant-login-lead">{lead}</p>

        {!tenantCheck.ok ? (
          <div className="tenant-login-status is-error" role="alert">
            {tenantCheck.message}
          </div>
        ) : null}

        {status.message ? (
          <div
            className={`tenant-login-status ${status.type === 'error' ? 'is-error' : ''}`}
            role="status"
          >
            {status.message}
          </div>
        ) : null}

        {view === 'login' ? (
          <>
            <div className="tenant-login-tabs" role="tablist" aria-label="Sign-in method">
              <button
                type="button"
                role="tab"
                aria-selected={method === 'password'}
                className={method === 'password' ? 'is-active' : ''}
                onClick={() => switchMethod('password')}
              >
                Password
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={method === 'otp'}
                className={method === 'otp' ? 'is-active' : ''}
                onClick={() => switchMethod('otp')}
              >
                OTP
              </button>
            </div>

            {method === 'password' ? (
              <form className="tenant-login-form" onSubmit={handlePasswordLogin}>
                <label className="tenant-login-label" htmlFor="login-email">
                  Email
                </label>
                <input
                  id="login-email"
                  type="email"
                  required
                  autoComplete="username"
                  value={passwordForm.email}
                  onChange={(e) => setPasswordForm((p) => ({ ...p, email: e.target.value }))}
                  className="tenant-login-input"
                />
                <div className="tenant-login-label-row">
                  <label className="tenant-login-label" htmlFor="login-password">
                    Password
                  </label>
                  <button type="button" className="tenant-login-linkish" onClick={openForgot}>
                    Forgot?
                  </button>
                </div>
                <div className="tenant-login-password-wrap">
                  <input
                    id="login-password"
                    type={showLoginPassword ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    value={passwordForm.password}
                    onChange={(e) => setPasswordForm((p) => ({ ...p, password: e.target.value }))}
                    className="tenant-login-input"
                  />
                  <button
                    type="button"
                    className="tenant-login-eye"
                    onClick={() => setShowLoginPassword((v) => !v)}
                    aria-label={showLoginPassword ? 'Hide password' : 'Show password'}
                  >
                    {showLoginPassword ? <FiEyeOff /> : <FiEye />}
                  </button>
                </div>
                <button type="submit" className="tenant-login-submit" disabled={disabled}>
                  {isLoading ? 'Signing in…' : 'Sign in'}
                </button>
              </form>
            ) : (
              <form
                className="tenant-login-form"
                onSubmit={otpSent ? handleVerifyOtp : handleSendOtp}
              >
                <label className="tenant-login-label" htmlFor="otp-contact">
                  Email / phone
                </label>
                <input
                  id="otp-contact"
                  type="text"
                  required
                  disabled={otpSent || disabled}
                  value={otpForm.contact}
                  onChange={(e) => setOtpForm((p) => ({ ...p, contact: e.target.value }))}
                  className="tenant-login-input"
                />
                {otpSent ? (
                  <>
                    <label className="tenant-login-label" htmlFor="otp-code">
                      OTP
                    </label>
                    <input
                      id="otp-code"
                      inputMode="numeric"
                      required
                      value={otpForm.otp}
                      onChange={(e) => setOtpForm((p) => ({ ...p, otp: e.target.value }))}
                      className="tenant-login-input"
                    />
                    <button type="submit" className="tenant-login-submit" disabled={disabled}>
                      {isLoading ? 'Verifying…' : 'Verify & sign in'}
                    </button>
                    <button
                      type="button"
                      className="tenant-login-secondary"
                      disabled={disabled}
                      onClick={() => {
                        setOtpSent(false)
                        setOtpForm((p) => ({ ...p, otp: '' }))
                        setStatus({ type: '', message: '' })
                      }}
                    >
                      Change contact
                    </button>
                  </>
                ) : (
                  <button type="submit" className="tenant-login-submit" disabled={disabled}>
                    {isLoading ? 'Sending…' : 'Send OTP'}
                  </button>
                )}
              </form>
            )}

            <div className="tenant-login-footer-links">
              <button type="button" className="tenant-login-linkish" onClick={openSignup}>
                New customer? Create account
              </button>
              <button
                type="button"
                className="tenant-login-linkish"
                onClick={() => setShowTokenPanel((v) => !v)}
              >
                {showTokenPanel ? 'Hide token login' : 'Have an access token?'}
              </button>
            </div>
            {showTokenPanel ? (
              <form className="tenant-login-form tenant-login-token" onSubmit={handleTokenLogin}>
                <label className="tenant-login-label" htmlFor="token-login">
                  Access token
                </label>
                <textarea
                  id="token-login"
                  rows={3}
                  value={tokenValue}
                  onChange={(e) => setTokenValue(e.target.value)}
                  className="tenant-login-input"
                />
                <button type="submit" className="tenant-login-secondary" disabled={disabled}>
                  Sign in with token
                </button>
              </form>
            ) : null}
          </>
        ) : null}

        {view === 'signup' ? (
          <form className="tenant-login-form" onSubmit={handleSignup}>
            <div className="tenant-login-grid-3">
              <div>
                <label className="tenant-login-label" htmlFor="su-first">
                  First name
                </label>
                <input
                  id="su-first"
                  required
                  value={signupForm.first_name}
                  onChange={(e) => setSignupForm((p) => ({ ...p, first_name: e.target.value }))}
                  className="tenant-login-input"
                />
              </div>
              <div>
                <label className="tenant-login-label" htmlFor="su-middle">
                  Middle name
                </label>
                <input
                  id="su-middle"
                  value={signupForm.middle_name}
                  onChange={(e) => setSignupForm((p) => ({ ...p, middle_name: e.target.value }))}
                  className="tenant-login-input"
                />
              </div>
              <div>
                <label className="tenant-login-label" htmlFor="su-last">
                  Last name
                </label>
                <input
                  id="su-last"
                  required
                  value={signupForm.last_name}
                  onChange={(e) => setSignupForm((p) => ({ ...p, last_name: e.target.value }))}
                  className="tenant-login-input"
                />
              </div>
            </div>
            <div className="tenant-login-grid-3">
              <div>
                <label className="tenant-login-label" htmlFor="su-email">
                  Email
                </label>
                <input
                  id="su-email"
                  type="email"
                  required
                  value={signupForm.email}
                  onChange={(e) => setSignupForm((p) => ({ ...p, email: e.target.value }))}
                  className="tenant-login-input"
                />
              </div>
              <div>
                <label className="tenant-login-label" htmlFor="su-mobile">
                  Mobile
                </label>
                <input
                  id="su-mobile"
                  required
                  value={signupForm.mobile_number}
                  onChange={(e) => setSignupForm((p) => ({ ...p, mobile_number: e.target.value }))}
                  className="tenant-login-input"
                />
              </div>
              <div>
                <label className="tenant-login-label" htmlFor="su-city">
                  City
                </label>
                <input
                  id="su-city"
                  value={signupForm.city}
                  onChange={(e) => setSignupForm((p) => ({ ...p, city: e.target.value }))}
                  className="tenant-login-input"
                />
              </div>
            </div>
            <div className="tenant-login-grid-2">
              <div>
                <label className="tenant-login-label" htmlFor="su-pass">
                  Password
                </label>
                <div className="tenant-login-password-wrap">
                  <input
                    id="su-pass"
                    type={showSignupPassword ? 'text' : 'password'}
                    required
                    value={signupForm.password}
                    onChange={(e) => setSignupForm((p) => ({ ...p, password: e.target.value }))}
                    className="tenant-login-input"
                  />
                  <button
                    type="button"
                    className="tenant-login-eye"
                    onClick={() => setShowSignupPassword((v) => !v)}
                    aria-label={showSignupPassword ? 'Hide password' : 'Show password'}
                  >
                    {showSignupPassword ? <FiEyeOff /> : <FiEye />}
                  </button>
                </div>
              </div>
              <div>
                <label className="tenant-login-label" htmlFor="su-confirm">
                  Confirm
                </label>
                <div className="tenant-login-password-wrap">
                  <input
                    id="su-confirm"
                    type={showSignupConfirm ? 'text' : 'password'}
                    required
                    value={signupForm.confirm_password}
                    onChange={(e) =>
                      setSignupForm((p) => ({ ...p, confirm_password: e.target.value }))
                    }
                    className="tenant-login-input"
                  />
                  <button
                    type="button"
                    className="tenant-login-eye"
                    onClick={() => setShowSignupConfirm((v) => !v)}
                    aria-label={showSignupConfirm ? 'Hide password' : 'Show password'}
                  >
                    {showSignupConfirm ? <FiEyeOff /> : <FiEye />}
                  </button>
                </div>
              </div>
            </div>
            <button type="submit" className="tenant-login-submit" disabled={disabled}>
              {isLoading ? 'Creating…' : 'Create account'}
            </button>
            <button type="button" className="tenant-login-linkish" onClick={openLogin}>
              Already have an account? Sign in
            </button>
          </form>
        ) : null}

        {view === 'forgot' ? (
          <form
            className="tenant-login-form"
            onSubmit={forgotOtpSent ? handleResetPassword : handleSendResetOtp}
          >
            <label className="tenant-login-label" htmlFor="fg-user">
              Email / phone
            </label>
            <input
              id="fg-user"
              required
              disabled={forgotOtpSent || disabled}
              value={forgotForm.username}
              onChange={(e) => setForgotForm((p) => ({ ...p, username: e.target.value }))}
              className="tenant-login-input"
            />
            {forgotOtpSent ? (
              <>
                <label className="tenant-login-label" htmlFor="fg-otp">
                  OTP
                </label>
                <input
                  id="fg-otp"
                  inputMode="numeric"
                  required
                  value={forgotForm.otp}
                  onChange={(e) => setForgotForm((p) => ({ ...p, otp: e.target.value }))}
                  className="tenant-login-input"
                />
                <label className="tenant-login-label" htmlFor="fg-new">
                  New password
                </label>
                <div className="tenant-login-password-wrap">
                  <input
                    id="fg-new"
                    type={showForgotPassword ? 'text' : 'password'}
                    required
                    value={forgotForm.new_password}
                    onChange={(e) => setForgotForm((p) => ({ ...p, new_password: e.target.value }))}
                    className="tenant-login-input"
                  />
                  <button
                    type="button"
                    className="tenant-login-eye"
                    onClick={() => setShowForgotPassword((v) => !v)}
                    aria-label={showForgotPassword ? 'Hide password' : 'Show password'}
                  >
                    {showForgotPassword ? <FiEyeOff /> : <FiEye />}
                  </button>
                </div>
                <label className="tenant-login-label" htmlFor="fg-confirm">
                  Confirm password
                </label>
                <div className="tenant-login-password-wrap">
                  <input
                    id="fg-confirm"
                    type={showForgotConfirm ? 'text' : 'password'}
                    required
                    value={forgotForm.confirm_password}
                    onChange={(e) =>
                      setForgotForm((p) => ({ ...p, confirm_password: e.target.value }))
                    }
                    className="tenant-login-input"
                  />
                  <button
                    type="button"
                    className="tenant-login-eye"
                    onClick={() => setShowForgotConfirm((v) => !v)}
                    aria-label={showForgotConfirm ? 'Hide password' : 'Show password'}
                  >
                    {showForgotConfirm ? <FiEyeOff /> : <FiEye />}
                  </button>
                </div>
                <button type="submit" className="tenant-login-submit" disabled={disabled}>
                  {isLoading ? 'Updating…' : 'Update password'}
                </button>
              </>
            ) : (
              <button type="submit" className="tenant-login-submit" disabled={disabled}>
                {isLoading ? 'Sending…' : 'Send OTP'}
              </button>
            )}
            <button type="button" className="tenant-login-linkish" onClick={openLogin}>
              Back to sign in
            </button>
          </form>
        ) : null}

        <Link to="/" className="tenant-login-home">
          Back to home
        </Link>
      </div>
    </div>
  )
}

export default Login
