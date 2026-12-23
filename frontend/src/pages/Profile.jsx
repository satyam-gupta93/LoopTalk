import { useContext, useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import {
  Avatar,
  Badge,
  Box,
  Button,
  Container,
  Divider,
  Group,
  Image,
  Paper,
  PasswordInput,
  Progress,
  Stack,
  Text,
  Title,
} from '@mantine/core';
import {
  IconArrowLeft,
  IconBrandGoogleFilled,
  IconEye,
  IconEyeOff,
  IconLock,
} from '@tabler/icons-react';
import server from '../../environment';
import { AuthContext } from '../contexts/AuthContext';
import { getPasswordError, getPasswordStrength } from '../utils/password';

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

const OAUTH_FEEDBACK = {
  linked: { tone: 'green', text: 'Google account connected.' },
  cancelled: { tone: 'red', text: 'Sign-in was cancelled.' },
  linked_elsewhere: {
    tone: 'red',
    text: 'This Google account is linked to another LoopTalk account.',
  },
  failed: { tone: 'red', text: 'Could not connect Google. Please try again.' },
};

// Profile page: account overview, Connected accounts (Task 3.4), and Set password (Task 3.5).
export default function Profile() {
  const { userData, unlinkGoogle, setAccountPassword } = useContext(AuthContext);
  const location = useLocation();
  const navigate = useNavigate();

  const [feedback, setFeedback] = useState(() => {
    const code = new URLSearchParams(location.search).get('oauth');
    return OAUTH_FEEDBACK[code] || null;
  });
  const [isLinking, setIsLinking] = useState(false);
  const [isUnlinking, setIsUnlinking] = useState(false);

  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwFieldErrors, setPwFieldErrors] = useState({});
  const [pwFeedback, setPwFeedback] = useState(null);
  const [isSettingPassword, setIsSettingPassword] = useState(false);
  const submittingPwRef = useRef(false);

  // Strip ?oauth= from the URL so reloading doesn't repeat the banner.
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (!params.has('oauth')) return;
    params.delete('oauth');
    const query = params.toString();
    navigate(`${location.pathname}${query ? `?${query}` : ''}`, { replace: true });
  }, [location.pathname, location.search, navigate]);

  const isGoogleLinked = Boolean(userData?.providers?.google);
  const hasPassword = Boolean(userData?.hasPassword);

  const handleConnectGoogle = () => {
    setFeedback(null);
    setIsLinking(true);
    window.location.assign(`${server}/api/user/auth/google/link`);
  };

  const handleDisconnectGoogle = async () => {
    setFeedback(null);
    if (!hasPassword) {
      setFeedback({ tone: 'red', text: 'Set a password before unlinking.' });
      return;
    }

    setIsUnlinking(true);
    try {
      await unlinkGoogle();
      setFeedback({ tone: 'green', text: 'Google account disconnected.' });
    } catch (err) {
      const msg =
        err?.response?.data?.message || 'Could not disconnect Google. Please try again.';
      setFeedback({ tone: 'red', text: msg });
    } finally {
      setIsUnlinking(false);
    }
  };

  const clearPwError = (field) => {
    setPwFieldErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleSetPassword = async (event) => {
    event.preventDefault();
    if (submittingPwRef.current) return;

    const errors = {};
    const passwordError = getPasswordError(password, userData?.username || '');
    if (passwordError) errors.password = passwordError;
    if (!confirmPassword) {
      errors.confirmPassword = 'Please confirm your password';
    } else if (confirmPassword !== password) {
      errors.confirmPassword = 'Passwords do not match';
    }
    if (Object.keys(errors).length > 0) {
      setPwFieldErrors(errors);
      setPwFeedback(null);
      return;
    }

    submittingPwRef.current = true;
    setIsSettingPassword(true);
    setPwFieldErrors({});
    setPwFeedback(null);

    try {
      const res = await setAccountPassword(password, confirmPassword);
      setPassword('');
      setConfirmPassword('');
      setPwFeedback({
        tone: 'green',
        text: res?.message || 'Password set. You can now sign in with your password or Google.',
      });
    } catch (err) {
      const data = err?.response?.data;
      if (data?.errors) {
        setPwFieldErrors(data.errors);
      } else if (err?.request && !err?.response) {
        setPwFeedback({ tone: 'red', text: 'You appear to be offline. Please try again.' });
      } else {
        setPwFeedback({
          tone: 'red',
          text: data?.message || 'Could not set password. Please try again.',
        });
      }
    } finally {
      submittingPwRef.current = false;
      setIsSettingPassword(false);
    }
  };

  const initials = (userData?.name || userData?.username || 'U')
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  return (
    <Box
      mih="100vh"
      bg="#FAF9F6"
      c="#1C1917"
      ff="var(--mantine-font-family)"
      lh="var(--mantine-line-height)"
    >
      <Box
        px={{ base: 20, md: 40 }}
        py={20}
        style={{ borderBottom: '1px solid #E7E5E4', backgroundColor: '#FFFFFF' }}
      >
        <Container size="sm" px={0}>
          <Group justify="space-between">
            <Link to="/home" style={{ textDecoration: 'none' }}>
              <Group gap={10}>
                <Image src="/logo_2.svg" alt="" h={26} w="auto" />
                <Text fw={600} c="#1C1917">LoopTalk</Text>
              </Group>
            </Link>
            <Text
              component={Link}
              to="/home"
              size="sm"
              fw={500}
              c="#1C1917"
              td="none"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <IconArrowLeft size={16} stroke={1.6} />
              Back to Home
            </Text>
          </Group>
        </Container>
      </Box>

      <Container size="sm" py={40} px={{ base: 20, md: 0 }}>
        <Stack gap={24}>
          <div>
            <Title order={2}>Profile</Title>
            <Text size="sm" c="#78716C" mt={6}>
              Manage your account details and connected sign-in methods.
            </Text>
          </div>

          {/* Account summary */}
          <Paper p={24} radius="md" withBorder style={{ borderColor: '#E7E5E4' }}>
            <Group gap="md" wrap="nowrap">
              <Avatar
                src={userData?.avatar || undefined}
                size={56}
                radius="xl"
                color="brand"
              >
                {initials}
              </Avatar>
              <Box style={{ minWidth: 0 }}>
                <Text fw={600} size="md" truncate>
                  {userData?.name}
                </Text>
                <Text size="sm" c="#78716C" truncate>
                  @{userData?.username}
                </Text>
                {userData?.email && (
                  <Group gap={8} mt={4}>
                    <Text size="sm" c="#57534E" truncate>
                      {userData.email}
                    </Text>
                    {userData.emailVerified && (
                      <Badge size="xs" variant="light" color="brand">
                        Verified
                      </Badge>
                    )}
                  </Group>
                )}
              </Box>
            </Group>
          </Paper>

          {/* Connected accounts (Task 3.4) */}
          <Paper p={24} radius="md" withBorder style={{ borderColor: '#E7E5E4' }}>
            <Stack gap="md">
              <div>
                <Text fw={600} size="md">
                  Connected accounts
                </Text>
                <Text size="sm" c="#78716C" mt={4}>
                  Link a provider for one-click sign-in.
                </Text>
              </div>

              {feedback && (
                <Text
                  size="sm"
                  c={feedback.tone === 'green' ? 'green.8' : 'red.7'}
                  role="alert"
                >
                  {feedback.text}
                </Text>
              )}

              <Divider color="#F0EEEA" />

              <Group justify="space-between" align="center" wrap="nowrap">
                <Group gap="sm" wrap="nowrap">
                  <Box
                    w={38}
                    h={38}
                    style={{
                      borderRadius: 10,
                      border: '1px solid #E7E5E4',
                      display: 'grid',
                      placeItems: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <IconBrandGoogleFilled size={18} />
                  </Box>
                  <div>
                    <Group gap={8}>
                      <Text fw={500} size="sm">
                        Google
                      </Text>
                      <Badge
                        size="xs"
                        variant="light"
                        color={isGoogleLinked ? 'brand' : 'gray'}
                      >
                        {isGoogleLinked ? 'Connected' : 'Not connected'}
                      </Badge>
                    </Group>
                    <Text size="xs" c="#78716C" mt={2}>
                      {isGoogleLinked
                        ? hasPassword
                          ? 'You can sign in with Google or your password.'
                          : 'Set a password before unlinking.'
                        : 'Sign in faster with your Google account.'}
                    </Text>
                  </div>
                </Group>

                {isGoogleLinked ? (
                  <Button
                    variant="default"
                    size="sm"
                    radius="xl"
                    loading={isUnlinking}
                    onClick={handleDisconnectGoogle}
                  >
                    Disconnect
                  </Button>
                ) : (
                  <Button
                    size="sm"
                    radius="xl"
                    loading={isLinking}
                    onClick={handleConnectGoogle}
                  >
                    Connect
                  </Button>
                )}
              </Group>
            </Stack>
          </Paper>

          {/* Password (Task 3.5: provider-created accounts can set a password) */}
          <Paper p={24} radius="md" withBorder style={{ borderColor: '#E7E5E4' }}>
            <Stack gap="md">
              <Group justify="space-between" align="center">
                <div>
                  <Text fw={600} size="md">
                    Password
                  </Text>
                  <Text size="sm" c="#78716C" mt={4}>
                    {hasPassword
                      ? 'Password sign-in is enabled on your account.'
                      : 'Set a password so you can sign in with your username or email too.'}
                  </Text>
                </div>
                <Badge size="xs" variant="light" color={hasPassword ? 'brand' : 'gray'}>
                  {hasPassword ? 'Set' : 'Not set'}
                </Badge>
              </Group>

              {pwFeedback && (
                <Text
                  size="sm"
                  c={pwFeedback.tone === 'green' ? 'green.8' : 'red.7'}
                  role="alert"
                >
                  {pwFeedback.text}
                </Text>
              )}

              {!hasPassword && (
                <>
                  <Divider color="#F0EEEA" />
                  <form onSubmit={handleSetPassword} noValidate>
                    <Stack gap="md" maw={380}>
                      <div>
                        <PasswordInput
                          label="New password"
                          placeholder="At least 8 characters"
                          variant="filled"
                          size="md"
                          leftSection={<IconLock size={18} stroke={1.6} color="#78716C" />}
                          leftSectionWidth={42}
                          visibilityToggleIcon={visibilityIcon}
                          autoComplete="new-password"
                          value={password}
                          disabled={isSettingPassword}
                          error={pwFieldErrors.password}
                          onChange={(e) => {
                            setPassword(e.currentTarget.value);
                            clearPwError('password');
                          }}
                        />
                        <StrengthMeter
                          password={password}
                          username={userData?.username || ''}
                        />
                      </div>

                      <PasswordInput
                        label="Confirm password"
                        placeholder="Re-enter your password"
                        variant="filled"
                        size="md"
                        leftSection={<IconLock size={18} stroke={1.6} color="#78716C" />}
                        leftSectionWidth={42}
                        visibilityToggleIcon={visibilityIcon}
                        autoComplete="new-password"
                        value={confirmPassword}
                        disabled={isSettingPassword}
                        error={pwFieldErrors.confirmPassword}
                        onChange={(e) => {
                          setConfirmPassword(e.currentTarget.value);
                          clearPwError('confirmPassword');
                        }}
                      />

                      <Button
                        type="submit"
                        size="md"
                        radius="xl"
                        loading={isSettingPassword}
                        style={{ alignSelf: 'flex-start' }}
                      >
                        Set password
                      </Button>
                    </Stack>
                  </form>
                </>
              )}
            </Stack>
          </Paper>
        </Stack>
      </Container>
    </Box>
  );
}
