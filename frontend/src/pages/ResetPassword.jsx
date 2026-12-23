import { useContext, useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  Button,
  Center,
  Group,
  Loader,
  PasswordInput,
  Progress,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import { IconArrowLeft, IconEye, IconEyeOff, IconLock } from '@tabler/icons-react';
import { AuthContext } from '../contexts/AuthContext';
import AppScreen from '../components/AppScreen';
import { getPasswordError, getPasswordStrength } from '../utils/password';

const LINK_EXPIRED_MESSAGE = 'This link has expired or was already used';

const visibilityIcon = ({ reveal }) =>
  reveal ? <IconEyeOff size={18} stroke={1.5} /> : <IconEye size={18} stroke={1.5} />;

function Heading({ title, children }) {
  return (
    <div>
      <Title order={2}>{title}</Title>
      {children && (
        <Text size="sm" c="#78716C" mt={8}>{children}</Text>
      )}
    </div>
  );
}

function BackToSignIn() {
  return (
    <Text
      component={Link}
      to="/auth"
      size="sm"
      fw={500}
      c="#1C1917"
      td="none"
      style={{ display: 'inline-flex', alignItems: 'center', gap: 6, alignSelf: 'flex-start' }}
    >
      <IconArrowLeft size={15} stroke={1.5} />
      Back to sign in
    </Text>
  );
}

function StrengthMeter({ password }) {
  const strength = getPasswordStrength(password);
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

// Task 2.6: set a new password from the emailed link.
export default function ResetPassword() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token') || '';
  const { checkResetToken, resetPassword } = useContext(AuthContext);

  // "checking" | "form" | "invalid" | "done"
  const [status, setStatus] = useState(token ? 'checking' : 'invalid');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [fieldErrors, setFieldErrors] = useState({});
  const [error, setError] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    checkResetToken(token)
      .then(() => {
        if (!cancelled) setStatus('form');
      })
      .catch((err) => {
        if (cancelled) return;
        if (err?.response?.status === 400) {
          setStatus('invalid');
        } else {
          // Let the user try anyway; the server re-checks on submit.
          setStatus('form');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [token, checkResetToken]);

  const clearFieldError = (field) => {
    setFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submittingRef.current) return;

    const errors = {};
    const passwordError = getPasswordError(password);
    if (passwordError) errors.password = passwordError;
    if (!confirmPassword) {
      errors.confirmPassword = 'Please confirm your password';
    } else if (confirmPassword !== password) {
      errors.confirmPassword = 'Passwords do not match';
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setError('');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setFieldErrors({});
    setError('');

    try {
      await resetPassword(token, password, confirmPassword);
      setStatus('done');
    } catch (err) {
      const data = err?.response?.data;
      if (data?.code === 'INVALID_TOKEN') {
        setStatus('invalid');
      } else if (data?.errors) {
        setFieldErrors(data.errors);
      } else if (err?.request && !err?.response) {
        setError('You appear to be offline. Please try again.');
      } else {
        setError('Something went wrong. Please try again shortly.');
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <AppScreen>
      {status === 'checking' && (
        <Center py={80}>
          <Loader size="sm" />
        </Center>
      )}

      {status === 'invalid' && (
        <Stack gap="lg" align="stretch">
          <Heading title="Link expired">
            {LINK_EXPIRED_MESSAGE}. Reset links work once and expire after 30 minutes.
          </Heading>
          <Button component={Link} to="/forgot-password" size="md" radius="xl" fullWidth>
            Request a new link
          </Button>
          <BackToSignIn />
        </Stack>
      )}

      {status === 'done' && (
        <Stack gap="lg">
          <Heading title="Password updated">
            You&apos;ve been signed out on all devices. Sign in with your new password.
          </Heading>
          <Button component={Link} to="/auth" size="md" radius="xl" fullWidth>
            Sign in
          </Button>
        </Stack>
      )}

      {status === 'form' && (
        <form onSubmit={handleSubmit} noValidate>
          <Stack gap="lg">
            <Heading title="Set a new password">
              Use at least 8 characters with a letter and a number.
            </Heading>

            <div>
              <PasswordInput
                size="md"
                variant="filled"
                label="New password"
                placeholder="Enter a new password"
                leftSection={<IconLock size={18} stroke={1.6} color="#78716C" />}
                leftSectionWidth={42}
                autoComplete="new-password"
                visibilityToggleIcon={visibilityIcon}
                value={password}
                disabled={isSubmitting}
                error={fieldErrors.password}
                onChange={(e) => {
                  setPassword(e.currentTarget.value);
                  clearFieldError('password');
                }}
              />
              <StrengthMeter password={password} />
            </div>

            <PasswordInput
              size="md"
              variant="filled"
              label="Confirm password"
              placeholder="Re-enter your new password"
              leftSection={<IconLock size={18} stroke={1.6} color="#78716C" />}
              leftSectionWidth={42}
              autoComplete="new-password"
              visibilityToggleIcon={visibilityIcon}
              value={confirmPassword}
              disabled={isSubmitting}
              error={fieldErrors.confirmPassword}
              onChange={(e) => {
                setConfirmPassword(e.currentTarget.value);
                clearFieldError('confirmPassword');
              }}
            />

            {error && (
              <Text size="sm" c="red.7">{error}</Text>
            )}

            <Button type="submit" size="md" radius="xl" fullWidth loading={isSubmitting}>
              Reset password
            </Button>

            <BackToSignIn />
          </Stack>
        </form>
      )}
    </AppScreen>
  );
}
