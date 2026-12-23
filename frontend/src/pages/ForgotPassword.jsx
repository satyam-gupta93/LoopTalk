import { useContext, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button, Stack, Text, TextInput, Title } from '@mantine/core';
import { IconArrowLeft, IconMail } from '@tabler/icons-react';
import { AuthContext } from '../contexts/AuthContext';
import AppScreen from '../components/AppScreen';

// Task 2.5: the same response is shown whether or not the account exists,
// with a spam-folder hint and a 1-minute resend countdown.
export default function ForgotPassword() {
  const { requestPasswordReset } = useContext(AuthContext);

  const [email, setEmail] = useState('');
  const [fieldError, setFieldError] = useState('');
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [cooldown, setCooldown] = useState(0);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const submittingRef = useRef(false);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldown]);

  const handleSubmit = async (event) => {
    event.preventDefault();
    if (submittingRef.current || cooldown > 0) return;

    const trimmed = email.trim();
    if (!trimmed) {
      setFieldError('Email is required');
      setError('');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setFieldError('Enter a valid email address');
      setError('');
      return;
    }

    submittingRef.current = true;
    setIsSubmitting(true);
    setFieldError('');
    setError('');

    try {
      const data = await requestPasswordReset(trimmed);
      setSuccessMessage(
        data?.message || "If an account exists for this email, we've sent a reset link."
      );
      setCooldown(data?.retryAfterSeconds || 60);
    } catch (err) {
      const data = err?.response?.data;
      if (data?.errors?.email) {
        setFieldError(data.errors.email);
      } else if (data?.code === 'RESEND_COOLDOWN' && typeof data.retryAfterSeconds === 'number') {
        setCooldown(Math.max(1, Math.ceil(data.retryAfterSeconds)));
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

  const buttonLabel = cooldown > 0
    ? `Resend in ${cooldown}s`
    : successMessage ? 'Resend link' : 'Continue';

  return (
    <AppScreen>
      <form onSubmit={handleSubmit} noValidate>
        <Stack gap="lg">
          <div>
            <Title order={2}>Forgot password?</Title>
            <Text size="sm" c="#78716C" mt={8}>
              Enter your email and we&apos;ll send you a reset link.
            </Text>
          </div>

          {successMessage && (
            <Text size="sm" c="green.8">
              {successMessage}{' '}
              <Text span inherit c="#78716C">Check your spam folder if you don&apos;t see it.</Text>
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
            <Text size="sm" c="red.7">{error}</Text>
          )}

          <Button
            type="submit"
            size="md"
            radius="xl"
            fullWidth
            loading={isSubmitting}
            disabled={cooldown > 0}
          >
            {buttonLabel}
          </Button>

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
        </Stack>
      </form>
    </AppScreen>
  );
}
