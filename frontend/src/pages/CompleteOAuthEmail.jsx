import { useContext, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Button, Center, Loader, Stack, Text, TextInput, Title } from '@mantine/core';
import { IconArrowLeft, IconMail } from '@tabler/icons-react';
import { AuthContext } from '../contexts/AuthContext';
import AppScreen from '../components/AppScreen';
import { getSafeRedirect } from '../utils/redirect';

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Task 3.6: when a provider returns no email or an unverified email, ask the
// user to enter and verify an email before linking or creating an account.
export default function CompleteOAuthEmail() {
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { sendOAuthCompletionEmail, verifyOAuthCompletionEmail } = useContext(AuthContext);

  const pendingToken = searchParams.get('token') || '';
  const verifyToken = searchParams.get('verify') || '';
  const suggestedEmail = searchParams.get('email') || '';

  // "verifying" | "form" | "error"
  const [status, setStatus] = useState(
    verifyToken ? 'verifying' : pendingToken ? 'form' : 'error'
  );
  const [email, setEmail] = useState(suggestedEmail);
  const [fieldError, setFieldError] = useState('');
  const [error, setError] = useState(
    !verifyToken && !pendingToken
      ? 'Sign-in session expired. Please sign in with Google again.'
      : ''
  );
  const [successMessage, setSuccessMessage] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const verifiedRef = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  // If the user arrived via the emailed ?verify= link, finish sign-in.
  useEffect(() => {
    if (!verifyToken || verifiedRef.current) return;
    verifiedRef.current = true;
    verifyOAuthCompletionEmail(verifyToken)
      .then((data) => {
        navigate(getSafeRedirect(data?.next), { replace: true });
      })
      .catch((err) => {
        const msg =
          err?.response?.data?.message ||
          'This verification link has expired or was already used.';
        setError(msg);
        setStatus('error');
      });
  }, [verifyToken, verifyOAuthCompletionEmail, navigate]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submittingRef.current || cooldown > 0) return;

    const trimmed = email.trim();
    if (!trimmed) {
      setFieldError('Email is required');
      setError('');
      return;
    }
    if (!EMAIL_REGEX.test(trimmed)) {
      setFieldError('Enter a valid email address');
      setError('');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setFieldError('');
    setError('');

    try {
      const data = await sendOAuthCompletionEmail(pendingToken, trimmed);
      setSuccessMessage(
        data?.message || `We sent a verification link to ${trimmed}. Click it to finish signing in.`
      );
      setCooldown(60);
    } catch (err) {
      const data = err?.response?.data;
      if (data?.errors?.email) {
        setFieldError(data.errors.email);
      } else if (data?.code === 'INVALID_TOKEN') {
        setError(data.message);
        setStatus('error');
      } else if (err?.request && !err?.response) {
        setError('You appear to be offline. Please try again.');
      } else {
        setError(data?.message || 'Could not send verification email. Please try again.');
      }
    } finally {
      submittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <AppScreen>
      {status === 'verifying' && (
        <Stack gap="md" py={40} align="center">
          <Loader size="sm" />
          <Text size="sm" c="#78716C">
            Verifying your email and finishing sign-in…
          </Text>
        </Stack>
      )}

      {status === 'error' && (
        <Stack gap="lg">
          <div>
            <Title order={2}>Could not complete sign-in</Title>
            <Text size="sm" c="#78716C" mt={8}>
              {error}
            </Text>
          </div>
          <Button component={Link} to="/auth" size="md" radius="xl" fullWidth>
            Back to sign in
          </Button>
        </Stack>
      )}

      {status === 'form' && (
        <form onSubmit={handleSubmit} noValidate>
          <Stack gap="lg">
            <div>
              <Title order={2}>Verify your email</Title>
              <Text size="sm" c="#78716C" mt={8}>
                Your Google account didn&apos;t provide a verified email. Enter your email
                address so we can verify it and finish signing you in.
              </Text>
            </div>

            {successMessage && (
              <Text size="sm" c="green.8" role="status">
                {successMessage}{' '}
                <Text span inherit c="#78716C">
                  Check your spam folder if you don&apos;t see it.
                </Text>
              </Text>
            )}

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
              error={fieldError}
              onChange={(e) => {
                setEmail(e.currentTarget.value);
                if (fieldError) setFieldError('');
              }}
            />

            {error && (
              <Text size="sm" c="red.7" role="alert">
                {error}
              </Text>
            )}

            <Button
              type="submit"
              size="md"
              radius="xl"
              fullWidth
              loading={isSubmitting}
              disabled={cooldown > 0}
            >
              {cooldown > 0
                ? `Resend in ${cooldown}s`
                : successMessage
                  ? 'Resend verification link'
                  : 'Send verification link'}
            </Button>

            <Center>
              <Text
                component={Link}
                to="/auth"
                size="sm"
                fw={500}
                c="#1C1917"
                td="none"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <IconArrowLeft size={15} stroke={1.5} />
                Back to sign in
              </Text>
            </Center>
          </Stack>
        </form>
      )}
    </AppScreen>
  );
}
