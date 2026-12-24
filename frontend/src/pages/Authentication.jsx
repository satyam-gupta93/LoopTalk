import { useState, useContext, useRef, useEffect } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import {
  Button,
  Checkbox,
  Divider,
  Group,
  PasswordInput,
  Progress,
  Stack,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import {
  IconAt,
  IconBrandGoogleFilled,
  IconEye,
  IconEyeOff,
  IconLock,
  IconMail,
  IconUser,
} from '@tabler/icons-react';
import server from '../../environment';
import { AuthContext } from '../contexts/AuthContext';
import AppScreen from '../components/AppScreen';
import SessionLoader from '../components/SessionLoader';
import { getSafeRedirect } from '../utils/redirect';
import { getPasswordError, getPasswordStrength } from '../utils/password';

// Messages for ?oauth= set by the backend after a Google sign-in attempt.
const OAUTH_MESSAGES = {
  cancelled: 'Sign-in was cancelled.',
  failed: 'Sign-in failed, please try again.',
  linked_elsewhere: 'This Google account is linked to another LoopTalk account.',
  other_google:
    'This LoopTalk account is already linked to a different Google account.',
  email_unverified:
    'An account with this email exists but isn’t verified yet. Sign in with your password and verify your email first.',
};

const visibilityIcon = ({ reveal }) =>
  reveal ? <IconEyeOff size={18} stroke={1.5} /> : <IconEye size={18} stroke={1.5} />;

function StrengthMeter({ password, username }) {
  const strength = getPasswordStrength(password, username);
  if (!strength) return null;

  return (
    <Stack gap={6} mt={8}>
      <Group gap={4} grow>
        {[1, 2, 3, 4].map((level) => (
          <Progress
            key={level}
            size={4}
            value={level <= strength.score ? 100 : 0}
            color={strength.color}
            transitionDuration={0}
          />
        ))}
      </Group>
      <Text size="xs" c="#78716C">
        Password strength:{' '}
        <Text span inherit c={`${strength.color}.8`} fw={500}>
          {strength.label}
        </Text>
      </Text>
    </Stack>
  );
}

export default function Authentication() {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [rememberMe, setRememberMe] = useState(true);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [lockoutSeconds, setLockoutSeconds] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  // State updates are async, so two clicks in the same frame could both see
  // isSubmitting === false. The ref blocks the second one immediately.
  const submittingRef = useRef(false);
  // 0 = login, 1 = register (?mode=signup opens the register form)
  const [formState, setFormState] = useState(() =>
    new URLSearchParams(window.location.search).get('mode') === 'signup' ? 1 : 0
  );

  const location = useLocation();
  const navigate = useNavigate();
  const searchParams = new URLSearchParams(location.search);
  const nextParam = searchParams.get('next');
  const redirectTo = getSafeRedirect(nextParam || location.state?.from);
  const [oauthError, setOauthError] = useState(
    () => OAUTH_MESSAGES[searchParams.get('oauth')] || ''
  );
  const [isRedirectingToGoogle, setIsRedirectingToGoogle] = useState(false);

  const { handleRegister, handleLogin, isLoading, isAuthenticated, authNotice } =
    useContext(AuthContext);

  // Drop ?oauth= from the address bar so a reload doesn't show it again.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (!params.has('oauth')) return;
    params.delete('oauth');
    const query = params.toString();
    navigate(`${location.pathname}${query ? `?${query}` : ''}`, { replace: true });
  }, [location.pathname, location.search, navigate]);

  // Pressing Back from Google can restore this page from the browser cache
  // with the button still spinning.
  useEffect(() => {
    const handlePageShow = (event) => {
      if (event.persisted) setIsRedirectingToGoogle(false);
    };
    window.addEventListener('pageshow', handlePageShow);
    return () => window.removeEventListener('pageshow', handlePageShow);
  }, []);

  const continueWithGoogle = () => {
    setOauthError('');
    setIsRedirectingToGoogle(true);
    const params = new URLSearchParams({ next: redirectTo });
    window.location.assign(`${server}/api/user/auth/google/start?${params.toString()}`);
  };

  useEffect(() => {
    if (lockoutSeconds <= 0) return undefined;
    const timer = setInterval(() => {
      setLockoutSeconds((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [lockoutSeconds]);

  const formatCountdown = (totalSeconds) => {
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins}:${String(secs).padStart(2, '0')}`;
  };

  const clearFieldError = (field) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const switchMode = (nextMode) => {
    setFormState(nextMode);
    setError('');
    setOauthError('');
    setFieldErrors({});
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
      errors.username =
        'Username must be 3 to 30 characters (letters, numbers, and underscores only)';
    }

    if (!trimmedEmail) {
      errors.email = 'Email is required';
    } else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      errors.email = 'Enter a valid email address';
    }

    const passwordError = getPasswordError(password, trimmedUsername);
    if (passwordError) {
      errors.password = passwordError;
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

  const handleAuth = async (event) => {
    event.preventDefault();
    // Guard against double-clicks / repeated Enter presses.
    if (submittingRef.current) return;
    if (formState === 0 && lockoutSeconds > 0) return;

    const errors = formState === 0 ? validateLoginForm() : validateRegisterForm();
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setError('');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setError('');
    setOauthError('');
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
      if (data?.code === 'LOGIN_LOCKED' && typeof data.retryAfterSeconds === 'number') {
        setLockoutSeconds(Math.max(1, Math.ceil(data.retryAfterSeconds)));
        setError('');
      } else if (err?.request && !err?.response) {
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

  // While the session is being checked, show the loader instead of the form,
  // and send already signed-in users straight to where they were going.
  if (isLoading) {
    return <SessionLoader />;
  }
  if (isAuthenticated && !isSubmitting) {
    return <Navigate to={redirectTo} replace />;
  }

  return (
    <AppScreen>
      <form onSubmit={handleAuth} noValidate>
        <Stack gap="md">
          <div>
            <Title order={2}>
              {formState === 0 ? 'Welcome back' : 'Create an account'}
            </Title>
            <Text size="sm" c="#78716C" mt={8}>
              {formState === 0
                ? 'Sign in to start or join a meeting.'
                : 'Get started with LoopTalk in a minute.'}
            </Text>
          </div>

          {authNotice && !error && !oauthError && (
            <Text size="sm" c="orange.8" role="alert">
              {authNotice}
            </Text>
          )}

          {oauthError && (
            <Text size="sm" c="red.7" role="alert">
              {oauthError}
            </Text>
          )}

          <Button
            type="button"
            variant="default"
            size="md"
            radius="xl"
            fullWidth
            leftSection={<IconBrandGoogleFilled size={18} />}
            loading={isRedirectingToGoogle}
            disabled={isSubmitting}
            onClick={continueWithGoogle}
          >
            Continue with Google
          </Button>

          <Divider label="or" labelPosition="center" color="#D8DDD8" />

          {formState === 1 && (
            <TextInput
              label="Full name"
              placeholder="Enter your full name"
              variant="filled"
              size="md"
              leftSection={<IconUser size={18} stroke={1.6} color="#78716C" />}
              leftSectionWidth={42}
              autoComplete="name"
              value={name}
              disabled={isSubmitting}
              error={fieldErrors.name}
              onChange={(e) => {
                setName(e.currentTarget.value);
                clearFieldError('name');
              }}
            />
          )}

          <TextInput
            label={formState === 0 ? 'Username or email' : 'Username'}
            placeholder={
              formState === 0 ? 'Enter your username or email' : 'Choose a username'
            }
            variant="filled"
            size="md"
            leftSection={<IconAt size={18} stroke={1.6} color="#78716C" />}
            leftSectionWidth={42}
            autoComplete="username"
            value={username}
            disabled={isSubmitting}
            error={fieldErrors.identifier || fieldErrors.username}
            onChange={(e) => {
              setUsername(e.currentTarget.value);
              clearFieldError('username');
              clearFieldError('identifier');
            }}
          />

          {formState === 1 && (
            <TextInput
              label="Email address"
              placeholder="you@example.com"
              type="email"
              variant="filled"
              size="md"
              leftSection={<IconMail size={18} stroke={1.6} color="#78716C" />}
              leftSectionWidth={42}
              autoComplete="email"
              value={email}
              disabled={isSubmitting}
              error={fieldErrors.email}
              onChange={(e) => {
                setEmail(e.currentTarget.value);
                clearFieldError('email');
              }}
            />
          )}

          <div>
            <PasswordInput
              label="Password"
              placeholder={
                formState === 0 ? 'Enter your password' : 'At least 8 characters'
              }
              variant="filled"
              size="md"
              leftSection={<IconLock size={18} stroke={1.6} color="#78716C" />}
              leftSectionWidth={42}
              autoComplete={formState === 1 ? 'new-password' : 'current-password'}
              visibilityToggleIcon={visibilityIcon}
              value={password}
              disabled={isSubmitting}
              error={fieldErrors.password}
              onChange={(e) => {
                setPassword(e.currentTarget.value);
                clearFieldError('password');
              }}
            />
            {formState === 1 && (
              <StrengthMeter password={password} username={username} />
            )}
          </div>

          {formState === 0 && (
            <Group justify="space-between" align="center">
              <Checkbox
                label="Remember me"
                size="sm"
                checked={rememberMe}
                disabled={isSubmitting}
                onChange={(e) => setRememberMe(e.currentTarget.checked)}
              />
              <Text
                component={Link}
                to="/forgot-password"
                size="sm"
                fw={500}
                c="#1C1917"
                td="none"
              >
                Forgot password?
              </Text>
            </Group>
          )}

          {formState === 0 && lockoutSeconds > 0 ? (
            <Text size="sm" c="red.7" role="alert">
              Too many attempts. Try again in {formatCountdown(lockoutSeconds)}
            </Text>
          ) : (
            error && (
              <Text size="sm" c="red.7" role="alert">
                {error}
              </Text>
            )
          )}

          <Button
            type="submit"
            size="md"
            radius="xl"
            fullWidth
            loading={isSubmitting}
            disabled={formState === 0 && lockoutSeconds > 0}
          >
            {formState === 0 ? 'Sign in' : 'Create account'}
          </Button>

          <Text size="sm" c="#78716C">
            {formState === 0 ? (
              <>
                Don&apos;t have an account?{' '}
                <Text
                  component="button"
                  type="button"
                  inherit
                  fw={500}
                  c="#1C1917"
                  onClick={() => switchMode(1)}
                  style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }}
                >
                  Sign up
                </Text>
              </>
            ) : (
              <>
                Already have an account?{' '}
                <Text
                  component="button"
                  type="button"
                  inherit
                  fw={500}
                  c="#1C1917"
                  onClick={() => switchMode(0)}
                  style={{ background: 'none', border: 0, padding: 0, cursor: 'pointer' }}
                >
                  Sign in
                </Text>
              </>
            )}
          </Text>
        </Stack>
      </form>
    </AppScreen>
  );
}
