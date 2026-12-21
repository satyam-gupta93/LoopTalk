import React, { useState, useContext, useRef } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { Video, LockKeyhole, User, Mail, AtSign, Eye, EyeOff, Loader2 } from 'lucide-react';
import { AuthContext } from '../contexts/AuthContext';
import SessionLoader from '../components/SessionLoader';
import { getSafeRedirect } from '../utils/redirect';

// Same common-password blocklist as the server (Task 1.1). The server
// remains authoritative; this only powers instant feedback and the meter.
const COMMON_PASSWORDS = new Set([
  'password', 'password1', 'password123', 'passw0rd', 'p@ssw0rd',
  '123456', '1234567', '12345678', '123456789', '1234567890', '12345',
  '123123', '111111', '11111111', '000000', '654321', '987654321',
  'qwerty', 'qwerty123', 'qwertyuiop', '1q2w3e4r', '1qaz2wsx',
  'abc123', 'abcd1234', 'iloveyou', 'iloveyou1', 'football', 'football1',
  'baseball', 'monkey', 'dragon', 'letmein', 'admin123', 'welcome1',
  'welcome123', 'login123', 'user123', 'test1234', 'hello123',
  'sunshine', 'master123', 'shadow123', 'superman', 'batman123',
  'charlie1', 'thomas1', 'computer1', 'michelle1', 'jessica1',
  'pepper123', '1111111', '123qwe', 'qazwsx123', 'zxcvbnm1',
]);

// Strength is display-only feedback; the hard rules are enforced in
// validateRegisterForm below and again on the server.
const getPasswordStrength = (pwd, user) => {
  if (!pwd) return null;
  const trimmedUser = user.trim();
  if (
    COMMON_PASSWORDS.has(pwd.toLowerCase()) ||
    (trimmedUser && pwd.toLowerCase() === trimmedUser.toLowerCase())
  ) {
    return { label: 'Weak', score: 1, bar: 'bg-red-500', text: 'text-red-400' };
  }
  let score = 0;
  if (pwd.length >= 8) score += 1;
  if (pwd.length >= 12) score += 1;
  if (/[a-z]/.test(pwd) && /[A-Z]/.test(pwd)) score += 1;
  if (/\d/.test(pwd)) score += 1;
  if (/[^A-Za-z0-9]/.test(pwd)) score += 1;
  score = Math.min(score, 4);
  if (score >= 4) return { label: 'Strong', score, bar: 'bg-emerald-500', text: 'text-emerald-400' };
  if (score === 3) return { label: 'Good', score, bar: 'bg-teal-400', text: 'text-teal-400' };
  if (score === 2) return { label: 'Fair', score, bar: 'bg-amber-400', text: 'text-amber-400' };
  return { label: 'Weak', score: 1, bar: 'bg-red-500', text: 'text-red-400' };
};

export default function Authentication() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  // State updates are async, so two clicks in the same frame could both see
  // isSubmitting === false. The ref blocks the second one immediately.
  const submittingRef = useRef(false);
  const [formState, setFormState] = useState(0); // 0 = login, 1 = register
  const [showPassword, setShowPassword] = useState(false);

  const location = useLocation();
  const nextParam = new URLSearchParams(location.search).get('next');
  const redirectTo = getSafeRedirect(nextParam || location.state?.from);

  const { handleRegister, handleLogin, isLoading, isAuthenticated, authNotice } = useContext(AuthContext);

  const clearFieldError = (field) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  // Mirrors the server rules for Task 1.1 so problems show next to their
  // fields instantly. The server checks again and also owns uniqueness.
  const validateRegisterForm = () => {
    const errors = {};
    const trimmedName = name.trim();
    const trimmedUsername = username.trim();
    const trimmedEmail = email.trim();

    if (!trimmedName) {
      errors.name = 'Full name is required';
    } else if (trimmedName.length < 2 || trimmedName.length > 50) {
      errors.name = 'Full name must be 2 to 50 characters';
    }

    if (!trimmedUsername) {
      errors.username = 'Username is required';
    } else if (!/^[A-Za-z0-9_]{3,30}$/.test(trimmedUsername)) {
      errors.username = 'Username must be 3 to 30 characters (letters, numbers, and underscores only)';
    }

    if (!trimmedEmail) {
      errors.email = 'Email is required';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.email = 'Enter a valid email address';
    }

    if (!password) {
      errors.password = 'Password is required';
    } else if (password.length < 8 || password.length > 128) {
      errors.password = 'Password must be 8 to 128 characters';
    } else if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
      errors.password = 'Password must include at least one letter and one number';
    } else if (COMMON_PASSWORDS.has(password.toLowerCase())) {
      errors.password = 'Password is too common. Choose a less common password.';
    } else if (trimmedUsername && password.toLowerCase() === trimmedUsername.toLowerCase()) {
      errors.password = 'Password must not be the same as your username';
    }

    return errors;
  };

  const validateLoginForm = () => {
    const errors = {};
    if (!username.trim()) {
      errors.identifier = 'Username or email is required';
    }
    if (!password) {
      errors.password = 'Password is required';
    }
    return errors;
  };

  const handleAuth = async () => {
    // Guard against double-clicks / repeated Enter presses.
    if (submittingRef.current) return;

    if (formState === 0) {
      const errors = validateLoginForm();
      if (Object.keys(errors).length > 0) {
        setFieldErrors(errors);
        setError('');
        return;
      }
    } else if (formState === 1) {
      const errors = validateRegisterForm();
      if (Object.keys(errors).length > 0) {
        setFieldErrors(errors);
        setError('');
        return;
      }
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setError('');
    setFieldErrors({});

    try {
      if (formState === 0) {
        await handleLogin(username.trim(), password, rememberMe, redirectTo);
      } else {
        // On success handleRegister signs the user in and goes to Home.
        await handleRegister(
          name.trim(),
          username.trim(),
          email.trim().toLowerCase(),
          password
        );
      }
    } catch (err) {
      const data = err?.response?.data;
      if (data?.errors) {
        setFieldErrors(data.errors);
      }
      // Only server-written messages for 4xx are shown; anything else gets a
      // generic message so technical details never reach the user.
      if (err?.request && !err?.response) {
        setError('You appear to be offline. Please try again.');
      } else if (!err?.response || err.response.status >= 500) {
        setError('Something went wrong. Please try again shortly.');
      } else {
        setError(data?.message || 'Something went wrong. Please try again shortly.');
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const passwordStrength = formState === 1 ? getPasswordStrength(password, username) : null;

  const handleKeyPress = (e) => {
    if (e.key === 'Enter') {
      handleAuth();
    }
  };

  // While the session is being checked, show the loader instead of the form,
  // and send already signed-in users straight to where they were going.
  if (isLoading) {
    return <SessionLoader />;
  }
  if (isAuthenticated && !isSubmitting) {
    return <Navigate to={redirectTo} replace />;
  }

  return (
    <div className="min-h-screen bg-slate-950 flex">
      {/* Left Side - Image */}
      <div className="hidden lg:block lg:w-1/2 relative overflow-hidden">
        <div 
          className="absolute inset-0 bg-cover bg-center"
          style={{
            backgroundImage: 'url(https://images.unsplash.com/photo-1557426272-fc759fdf7a8d?q=80&w=2070)',
          }}
        />
        <div className="absolute inset-0 bg-gradient-to-br from-emerald-600/80 to-slate-950/90" />
        
        {/* Overlay Content */}
        <div className="relative z-10 h-full flex flex-col justify-center px-16 text-white">
          <div className="flex items-center gap-3 mb-8">
            <div className="w-12 h-12 rounded-lg bg-emerald-600 flex items-center justify-center">
              <Video className="w-7 h-7 text-white" />
            </div>
            <h2 className="text-3xl font-bold">Loop Talk</h2>
          </div>
          <h1 className="text-5xl font-bold mb-6 leading-tight">
            Connect with your team,<br />anywhere, anytime.
          </h1>
          <p className="text-xl text-slate-200 leading-relaxed">
            Secure, reliable video conferencing for modern teams.
          </p>
        </div>
      </div>

      {/* Right Side - Form */}
      <div className="w-full lg:w-1/2 flex items-center justify-center p-8">
        <div className="w-full max-w-md">
          {/* Logo for mobile */}
          <div className="lg:hidden flex items-center gap-3 mb-8 justify-center">
            <div className="w-10 h-10 rounded-lg bg-emerald-600 flex items-center justify-center">
              <Video className="w-6 h-6 text-white" />
            </div>
            <h2 className="text-2xl font-bold text-white">Loop Talk</h2>
          </div>

          {/* Avatar Icon */}
          <div className="flex justify-center mb-6">
            <div className="w-16 h-16 rounded-full bg-emerald-950 border-2 border-emerald-600 flex items-center justify-center">
              <LockKeyhole className="w-8 h-8 text-emerald-400" />
            </div>
          </div>

          {/* Toggle Buttons */}
          <div className="flex gap-2 mb-8 bg-slate-900 p-1 rounded-lg border border-slate-800">
            <button
              onClick={() => {
                setFormState(0);
                setError('');
                setFieldErrors({});
              }}
              className={`flex-1 py-3 px-6 rounded-md cursor-pointer font-medium transition ${
                formState === 0
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign In
            </button>
            <button
              onClick={() => {
                setFormState(1);
                setError('');
                setFieldErrors({});
              }}
              className={`flex-1 py-3 px-6 cursor-pointer rounded-md font-medium transition ${
                formState === 1
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              Sign Up
            </button>
          </div>

          {authNotice && !error && (
            <div className="mb-5 p-3 bg-amber-950/50 border border-amber-700 rounded-lg" role="alert">
              <p className="text-amber-300 text-sm">{authNotice}</p>
            </div>
          )}

          {/* Form */}
          <div className="space-y-5">
            {/* Full Name (Register only) */}
            {formState === 1 && (
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-2">
                  Full Name
                </label>
                <div className="relative">
                  <User className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-slate-500" />
                  <input
                    type="text"
                    value={name}
                    disabled={isSubmitting}
                    onChange={(e) => { setName(e.target.value); clearFieldError('name'); }}
                    onKeyPress={handleKeyPress}
                    placeholder="Enter your full name"
                    className="w-full pl-11 pr-4 py-3 bg-slate-900 border border-slate-800 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 transition disabled:opacity-60"
                  />
                </div>
                {fieldErrors.name && (
                  <p className="mt-2 text-sm text-red-400">{fieldErrors.name}</p>
                )}
              </div>
            )}

            {/* Username (or Email on Sign In) */}
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                {formState === 0 ? 'Username or Email' : 'Username'}
              </label>
              <div className="relative">
                <AtSign className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-slate-500" />
                <input
                  type="text"
                  value={username}
                  disabled={isSubmitting}
                  onChange={(e) => {
                    setUsername(e.target.value);
                    clearFieldError('username');
                    clearFieldError('identifier');
                  }}
                  onKeyPress={handleKeyPress}
                  placeholder={formState === 0 ? 'Enter your username or email' : 'Enter your username'}
                  autoComplete="username"
                  className="w-full pl-11 pr-4 py-3 bg-slate-900 border border-slate-800 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 transition disabled:opacity-60"
                />
              </div>
              {(fieldErrors.identifier || fieldErrors.username) && (
                <p className="mt-2 text-sm text-red-400">
                  {fieldErrors.identifier || fieldErrors.username}
                </p>
              )}
            </div>

            {/* Email (Register only) */}
            {formState === 1 && (
              <div>
                <label className="block text-sm font-medium text-slate-300 mb-2">
                  Email
                </label>
                <div className="relative">
                  <Mail className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-slate-500" />
                  <input
                    type="email"
                    value={email}
                    disabled={isSubmitting}
                    onChange={(e) => { setEmail(e.target.value); clearFieldError('email'); }}
                    onKeyPress={handleKeyPress}
                    placeholder="Enter your email"
                    autoComplete="email"
                    className="w-full pl-11 pr-4 py-3 bg-slate-900 border border-slate-800 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 transition disabled:opacity-60"
                  />
                </div>
                {fieldErrors.email && (
                  <p className="mt-2 text-sm text-red-400">{fieldErrors.email}</p>
                )}
              </div>
            )}

            {/* Password */}
            <div>
              <label className="block text-sm font-medium text-slate-300 mb-2">
                Password
              </label>
              <div className="relative">
                <LockKeyhole className="absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 text-slate-500" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  disabled={isSubmitting}
                  onChange={(e) => { setPassword(e.target.value); clearFieldError('password'); }}
                  onKeyPress={handleKeyPress}
                  placeholder="Enter your password"
                  autoComplete={formState === 1 ? 'new-password' : 'current-password'}
                  className="w-full pl-11 pr-12 py-3 bg-slate-900 border border-slate-800 rounded-lg text-white placeholder-slate-500 focus:outline-none focus:border-emerald-600 focus:ring-1 focus:ring-emerald-600 transition disabled:opacity-60"
                />
                <button
                  type="button"
                  disabled={isSubmitting}
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 transform -translate-y-1/2 text-slate-500 hover:text-slate-300 transition disabled:opacity-60"
                >
                  {showPassword ? <EyeOff className="w-5 h-5" /> : <Eye className="w-5 h-5" />}
                </button>
              </div>
              {/* Strength meter (Register only, updates while typing) */}
              {formState === 1 && passwordStrength && (
                <div className="mt-2">
                  <div className="flex gap-1">
                    {[1, 2, 3, 4].map((level) => (
                      <span
                        key={level}
                        className={`h-1.5 flex-1 rounded-full transition-colors ${level <= passwordStrength.score ? passwordStrength.bar : 'bg-slate-800'}`}
                      />
                    ))}
                  </div>
                  <p className={`mt-1.5 text-xs font-medium ${passwordStrength.text}`}>
                    Password strength: {passwordStrength.label}
                  </p>
                </div>
              )}
              {fieldErrors.password && (
                <p className="mt-2 text-sm text-red-400">{fieldErrors.password}</p>
              )}
            </div>

            {/* Remember Me (Sign In only) */}
            {formState === 0 && (
              <div className="flex items-center justify-between">
                <label className="inline-flex items-center gap-2 text-sm text-slate-300 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    disabled={isSubmitting}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-700 bg-slate-900 text-emerald-600 focus:ring-emerald-500 focus:ring-offset-slate-950 accent-emerald-600"
                  />
                  Remember me
                </label>
              </div>
            )}

            {/* Error Message */}
            {error && (
              <div className="p-3 bg-red-950/50 border border-red-800 rounded-lg">
                <p className="text-red-400 text-sm">{error}</p>
              </div>
            )}

            {/* Submit Button */}
            <button
              onClick={handleAuth}
              disabled={isSubmitting}
              className="w-full py-3 px-6 cursor-pointer bg-emerald-600 hover:bg-emerald-700 disabled:opacity-70 disabled:cursor-not-allowed text-white font-medium rounded-lg transition focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:ring-offset-2 focus:ring-offset-slate-950"
            >
              {isSubmitting ? (
                <span className="inline-flex items-center justify-center gap-2">
                  <Loader2 className="w-5 h-5 animate-spin" />
                  {formState === 0 ? 'Signing in...' : 'Creating account...'}
                </span>
              ) : (
                formState === 0 ? 'Sign In' : 'Create Account'
              )}
            </button>

            {/* Additional Links */}
            {formState === 0 && (
              <div className="text-center">
                <a href="#" className="text-sm text-emerald-400 hover:text-emerald-300 transition">
                  Forgot password?
                </a>
              </div>
            )}
          </div>

          {/* Terms (Register only) */}
          {formState === 1 && (
            <p className="mt-6 text-xs text-center text-slate-500">
              By signing up, you agree to our{' '}
              <a href="#" className="text-emerald-400 hover:text-emerald-300">
                Terms of Service
              </a>{' '}
              and{' '}
              <a href="#" className="text-emerald-400 hover:text-emerald-300">
                Privacy Policy
              </a>
            </p>
          )}
        </div>
      </div>

    </div>
  );
}