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
  Loader,
  Modal,
  Paper,
  PasswordInput,
  Progress,
  Stack,
  Switch,
  Tabs,
  Text,
  TextInput,
  Title,
} from '@mantine/core';
import {
  IconAdjustmentsHorizontal,
  IconArrowLeft,
  IconAt,
  IconBrandGoogleFilled,
  IconDeviceDesktop,
  IconDeviceMobile,
  IconDeviceTablet,
  IconDevices,
  IconEye,
  IconEyeOff,
  IconLock,
  IconMail,
  IconShieldLock,
  IconTrash,
  IconUpload,
  IconUser,
} from '@tabler/icons-react';
import server from '../../environment';
import { AuthContext } from '../contexts/AuthContext';
import UserMenu from '../components/UserMenu';
import AvatarCropModal from '../components/AvatarCropModal';
import { getPasswordError, getPasswordStrength } from '../utils/password';

const ALLOWED_AVATAR_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_AVATAR_BYTES = 2 * 1024 * 1024;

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

// Profile page: edit name/username (Task 4.1), avatar (Task 4.2), Connected accounts (Task 3.4), and Set password (Task 3.5).
export default function Profile() {
  const {
    userData,
    getSessions,
    revokeSession,
    revokeOtherSessions,
    updateProfile,
    updateMeetingPreferences,
    deleteAccount,
    requestEmailChange,
    updateAvatar,
    removeAvatar,
    unlinkGoogle,
    setAccountPassword,
    changePassword,
  } = useContext(AuthContext);
  const location = useLocation();
  const navigate = useNavigate();

  const [activeTab, setActiveTab] = useState(() =>
    new URLSearchParams(location.search).has('oauth') ? 'security' : 'profile'
  );

  const [fullName, setFullName] = useState(userData?.name || '');
  const [username, setUsername] = useState(userData?.username || '');
  const [profileErrors, setProfileErrors] = useState({});
  const [profileFeedback, setProfileFeedback] = useState(null);
  const [isSavingProfile, setIsSavingProfile] = useState(false);
  const savingProfileRef = useRef(false);

  // Avatar upload / crop / remove state (Task 4.2)
  const fileInputRef = useRef(null);
  const [cropImageSrc, setCropImageSrc] = useState(null);
  const [avatarFeedback, setAvatarFeedback] = useState(null);
  const [failedAvatarDataUrl, setFailedAvatarDataUrl] = useState(null);
  const [isUploadingAvatar, setIsUploadingAvatar] = useState(false);
  const [isRemovingAvatar, setIsRemovingAvatar] = useState(false);

  // Change email state (Task 4.3)
  const [newEmail, setNewEmail] = useState('');
  const [emailError, setEmailError] = useState('');
  const [emailFeedback, setEmailFeedback] = useState(null);
  const [isChangingEmail, setIsChangingEmail] = useState(false);
  const changingEmailRef = useRef(false);

  const [feedback, setFeedback] = useState(() => {
    const code = new URLSearchParams(location.search).get('oauth');
    return OAUTH_FEEDBACK[code] || null;
  });
  const [isLinking, setIsLinking] = useState(false);
  const [isUnlinking, setIsUnlinking] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwFieldErrors, setPwFieldErrors] = useState({});
  const [pwFeedback, setPwFeedback] = useState(null);
  const [isSettingPassword, setIsSettingPassword] = useState(false);
  const submittingPwRef = useRef(false);

  // Sessions list & remote sign-out state (Tasks 4.5, 4.6)
  const [sessions, setSessions] = useState([]);
  const [sessionsLoading, setSessionsLoading] = useState(false);
  const [sessionsError, setSessionsError] = useState('');
  const [sessionsFeedback, setSessionsFeedback] = useState('');
  const [revokingId, setRevokingId] = useState(null);
  const [revokingAll, setRevokingAll] = useState(false);

  // Meeting preferences state (Task 4.7)
  const [defaultDisplayName, setDefaultDisplayName] = useState(
    userData?.meetingPreferences?.defaultDisplayName || ''
  );
  const [joinMuted, setJoinMuted] = useState(
    Boolean(userData?.meetingPreferences?.joinMuted)
  );
  const [joinCameraOff, setJoinCameraOff] = useState(
    Boolean(userData?.meetingPreferences?.joinCameraOff)
  );
  const [prefError, setPrefError] = useState('');
  const [prefFeedback, setPrefFeedback] = useState(null);
  const [isSavingPrefs, setIsSavingPrefs] = useState(false);
  const savingPrefsRef = useRef(false);

  // Delete account modal state (Task 4.8)
  const [deleteModalOpen, setDeleteModalOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteConfirm, setDeleteConfirm] = useState('');
  const [deleteErrors, setDeleteErrors] = useState({});
  const [deleteError, setDeleteError] = useState('');
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const deletingRef = useRef(false);

  const handleDeleteAccount = async (event) => {
    event.preventDefault();
    if (deletingRef.current) return;

    const errors = {};
    if (hasPassword && !deletePassword) {
      errors.password = 'Password is required';
    }
    if (deleteConfirm.trim() !== 'DELETE') {
      errors.confirmation = 'Type DELETE to confirm';
    }
    if (Object.keys(errors).length > 0) {
      setDeleteErrors(errors);
      setDeleteError('');
      return;
    }

    deletingRef.current = true;
    setIsDeletingAccount(true);
    setDeleteErrors({});
    setDeleteError('');

    try {
      await deleteAccount({
        password: deletePassword,
        confirmation: deleteConfirm.trim(),
      });
    } catch (err) {
      const data = err?.response?.data;
      if (data?.errors) {
        setDeleteErrors(data.errors);
        if (data.errors.reauth) setDeleteError(data.errors.reauth);
      } else if (err?.request && !err?.response) {
        setDeleteError('You appear to be offline. Please try again.');
      } else {
        setDeleteError(data?.message || 'Could not delete account. Please try again.');
      }
    } finally {
      deletingRef.current = false;
      setIsDeletingAccount(false);
    }
  };

  const handleSavePreferences = async (event) => {
    event.preventDefault();
    if (savingPrefsRef.current) return;

    const trimmed = defaultDisplayName.trim();
    if (trimmed && (trimmed.length < 2 || trimmed.length > 50)) {
      setPrefError('Display name must be 2 to 50 characters');
      setPrefFeedback(null);
      return;
    }

    savingPrefsRef.current = true;
    setIsSavingPrefs(true);
    setPrefError('');
    setPrefFeedback(null);

    try {
      const res = await updateMeetingPreferences({
        defaultDisplayName: trimmed,
        joinMuted,
        joinCameraOff,
      });
      setDefaultDisplayName(res?.user?.meetingPreferences?.defaultDisplayName || '');
      setPrefFeedback({ tone: 'green', text: res?.message || 'Meeting preferences saved.' });
    } catch (err) {
      const data = err?.response?.data;
      if (data?.errors?.defaultDisplayName) {
        setPrefError(data.errors.defaultDisplayName);
      } else if (err?.request && !err?.response) {
        setPrefFeedback({ tone: 'red', text: 'You appear to be offline. Please try again.' });
      } else {
        setPrefFeedback({
          tone: 'red',
          text: data?.message || 'Could not save meeting preferences. Please try again.',
        });
      }
    } finally {
      savingPrefsRef.current = false;
      setIsSavingPrefs(false);
    }
  };

  const handleRevokeSession = async (sessionId) => {
    setRevokingId(sessionId);
    setSessionsError('');
    setSessionsFeedback('');
    try {
      await revokeSession(sessionId);
      setSessions((prev) => prev.filter((s) => s.id !== sessionId));
      setSessionsFeedback('Session signed out.');
    } catch (err) {
      if (err?.sessionEnded) return;
      setSessionsError(
        err?.response?.data?.message || 'Could not sign out that session. Please try again.'
      );
    } finally {
      setRevokingId(null);
    }
  };

  const handleRevokeOtherSessions = async () => {
    setRevokingAll(true);
    setSessionsError('');
    setSessionsFeedback('');
    try {
      await revokeOtherSessions();
      setSessions((prev) => prev.filter((s) => s.isCurrent));
      setSessionsFeedback('Signed out of all other devices.');
    } catch (err) {
      if (err?.sessionEnded) return;
      setSessionsError(
        err?.response?.data?.message || 'Could not sign out of other devices. Please try again.'
      );
    } finally {
      setRevokingAll(false);
    }
  };

  useEffect(() => {
    if (activeTab !== 'sessions') return undefined;
    let cancelled = false;

    const loadSessions = async (showSpinner = false) => {
      if (showSpinner) setSessionsLoading(true);
      try {
        const list = await getSessions();
        if (!cancelled) {
          setSessions(list);
          setSessionsError('');
        }
      } catch (err) {
        if (err?.sessionEnded || cancelled) return;
        setSessionsError('Could not load sessions. Please try again.');
      } finally {
        if (!cancelled && showSpinner) setSessionsLoading(false);
      }
    };

    loadSessions(true);
    const interval = setInterval(() => loadSessions(false), 15000);
    const handleRefresh = () => {
      if (document.visibilityState === 'visible') loadSessions(false);
    };
    window.addEventListener('focus', handleRefresh);
    document.addEventListener('visibilitychange', handleRefresh);

    return () => {
      cancelled = true;
      clearInterval(interval);
      window.removeEventListener('focus', handleRefresh);
      document.removeEventListener('visibilitychange', handleRefresh);
    };
  }, [activeTab, getSessions]);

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
  const hasUnsavedChanges =
    fullName.trim() !== (userData?.name || '') ||
    username.trim() !== (userData?.username || '');

  // Warn before closing or refreshing the tab with unsaved profile edits.
  useEffect(() => {
    if (!hasUnsavedChanges) return undefined;
    const handleBeforeUnload = (event) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [hasUnsavedChanges]);

  const confirmLeaveIfDirty = () => {
    if (!hasUnsavedChanges) return true;
    return window.confirm('Discard changes?');
  };

  const guardedNavigate = (path) => (event) => {
    event.preventDefault();
    if (!confirmLeaveIfDirty()) return;
    navigate(path);
  };

  const clearProfileError = (field) => {
    setProfileErrors((prev) => {
      if (!prev[field]) return prev;
      const next = { ...prev };
      delete next[field];
      return next;
    });
  };

  const handleSaveProfile = async (event) => {
    event.preventDefault();
    if (savingProfileRef.current || !hasUnsavedChanges) return;

    const trimmedName = fullName.trim();
    const trimmedUsername = username.trim();
    const errors = {};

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

    if (Object.keys(errors).length > 0) {
      setProfileErrors(errors);
      setProfileFeedback(null);
      return;
    }

    savingProfileRef.current = true;
    setIsSavingProfile(true);
    setProfileErrors({});
    setProfileFeedback(null);

    try {
      const res = await updateProfile({ name: trimmedName, username: trimmedUsername });
      setFullName(res?.user?.name || trimmedName);
      setUsername(res?.user?.username || trimmedUsername);
      setProfileFeedback({ tone: 'green', text: res?.message || 'Profile updated.' });
    } catch (err) {
      const data = err?.response?.data;
      if (data?.errors) {
        setProfileErrors(data.errors);
      } else if (err?.request && !err?.response) {
        setProfileFeedback({ tone: 'red', text: 'You appear to be offline. Please try again.' });
      } else {
        setProfileFeedback({
          tone: 'red',
          text: data?.message || 'Could not update profile. Please try again.',
        });
      }
    } finally {
      savingProfileRef.current = false;
      setIsSavingProfile(false);
    }
  };

  const handleAvatarFileChange = (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setAvatarFeedback(null);
    setFailedAvatarDataUrl(null);

    if (!ALLOWED_AVATAR_TYPES.has(file.type)) {
      setAvatarFeedback({ tone: 'red', text: 'Unsupported file' });
      return;
    }
    if (file.size > MAX_AVATAR_BYTES) {
      setAvatarFeedback({ tone: 'red', text: 'File too large (max 2 MB).' });
      return;
    }

    const reader = new FileReader();
    reader.onload = () => setCropImageSrc(String(reader.result || ''));
    reader.onerror = () =>
      setAvatarFeedback({ tone: 'red', text: 'Could not read image file.' });
    reader.readAsDataURL(file);
  };

  const uploadCroppedAvatar = async (dataUrl) => {
    setIsUploadingAvatar(true);
    setAvatarFeedback(null);
    try {
      await updateAvatar(dataUrl);
      setCropImageSrc(null);
      setFailedAvatarDataUrl(null);
      setAvatarFeedback({ tone: 'green', text: 'Profile picture updated.' });
    } catch (err) {
      const msg =
        err?.response?.data?.message ||
        (err?.request && !err?.response
          ? 'Upload failed — you appear to be offline.'
          : 'Upload failed. Your previous picture was kept.');
      setCropImageSrc(null);
      setFailedAvatarDataUrl(dataUrl);
      setAvatarFeedback({ tone: 'red', text: msg });
    } finally {
      setIsUploadingAvatar(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setIsRemovingAvatar(true);
    setAvatarFeedback(null);
    setFailedAvatarDataUrl(null);
    try {
      await removeAvatar();
      setAvatarFeedback({ tone: 'green', text: 'Profile picture removed.' });
    } catch (err) {
      setAvatarFeedback({
        tone: 'red',
        text: err?.response?.data?.message || 'Could not remove profile picture.',
      });
    } finally {
      setIsRemovingAvatar(false);
    }
  };

  const handleRequestEmailChange = async (event) => {
    event.preventDefault();
    if (changingEmailRef.current) return;

    const trimmed = newEmail.trim().toLowerCase();
    if (!trimmed) {
      setEmailError('Email is required');
      setEmailFeedback(null);
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setEmailError('Enter a valid email address');
      setEmailFeedback(null);
      return;
    }
    if (userData?.email && trimmed === userData.email.toLowerCase()) {
      setEmailError('New email must be different from your current email');
      setEmailFeedback(null);
      return;
    }

    changingEmailRef.current = true;
    setIsChangingEmail(true);
    setEmailError('');
    setEmailFeedback(null);

    try {
      const res = await requestEmailChange(trimmed);
      setNewEmail('');
      setEmailFeedback({
        tone: 'green',
        text:
          res?.message ||
          `Verification link sent to ${trimmed}. Your current email stays active until verified.`,
      });
    } catch (err) {
      const data = err?.response?.data;
      if (data?.errors?.email) {
        setEmailError(data.errors.email);
      } else if (err?.request && !err?.response) {
        setEmailFeedback({ tone: 'red', text: 'You appear to be offline. Please try again.' });
      } else {
        setEmailFeedback({
          tone: 'red',
          text: data?.message || 'Could not send verification email. Please try again.',
        });
      }
    } finally {
      changingEmailRef.current = false;
      setIsChangingEmail(false);
    }
  };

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

  const handleChangePassword = async (event) => {
    event.preventDefault();
    if (submittingPwRef.current) return;

    const errors = {};
    if (!currentPassword) {
      errors.currentPassword = 'Current password is required';
    }
    const newPasswordError = getPasswordError(password, userData?.username || '');
    if (newPasswordError) errors.newPassword = newPasswordError;
    if (!confirmPassword) {
      errors.confirmPassword = 'Please confirm your new password';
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
      const res = await changePassword(currentPassword, password, confirmPassword);
      setCurrentPassword('');
      setPassword('');
      setConfirmPassword('');
      setPwFeedback({
        tone: 'green',
        text: res?.message || 'Password updated. All other devices have been signed out.',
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
          text: data?.message || 'Could not change password. Please try again.',
        });
      }
    } finally {
      submittingPwRef.current = false;
      setIsSettingPassword(false);
    }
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
            <Link to="/home" onClick={guardedNavigate('/home')} style={{ textDecoration: 'none' }}>
              <Group gap={10}>
                <Image src="/logo_2.svg" alt="" h={26} w="auto" />
                <Text fw={600} c="#1C1917">LoopTalk</Text>
              </Group>
            </Link>
            <Group gap="md">
              <Text
                component={Link}
                to="/home"
                onClick={guardedNavigate('/home')}
                size="sm"
                fw={500}
                c="#1C1917"
                td="none"
                style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
              >
                <IconArrowLeft size={16} stroke={1.6} />
                Back to Home
              </Text>
              <UserMenu tone="light" onBeforeNavigate={confirmLeaveIfDirty} />
            </Group>
          </Group>
        </Container>
      </Box>

      <Container size="sm" py={40} px={{ base: 20, md: 0 }}>
        <Stack gap={24}>
          <div>
            <Title order={2}>Profile</Title>
            <Text size="sm" c="#78716C" mt={6}>
              Manage your account details and security settings.
            </Text>
          </div>

          <Tabs value={activeTab} onChange={setActiveTab}>
            <Tabs.List mb="lg">
              <Tabs.Tab value="profile" leftSection={<IconUser size={16} stroke={1.6} />}>
                Profile
              </Tabs.Tab>
              <Tabs.Tab value="security" leftSection={<IconShieldLock size={16} stroke={1.6} />}>
                Security
              </Tabs.Tab>
              <Tabs.Tab value="sessions" leftSection={<IconDevices size={16} stroke={1.6} />}>
                Sessions
              </Tabs.Tab>
              <Tabs.Tab
                value="preferences"
                leftSection={<IconAdjustmentsHorizontal size={16} stroke={1.6} />}
              >
                Preferences
              </Tabs.Tab>
            </Tabs.List>

            <Tabs.Panel value="profile">
              <Stack gap={24}>

          {/* Account summary + edit name & username (Task 4.1) */}
          <Paper p={24} radius="md" withBorder style={{ borderColor: '#E7E5E4' }}>
            <Stack gap="lg">
              <Group justify="space-between" align="center" wrap="wrap" gap="md">
                <Group gap="md" wrap="nowrap">
                  <Avatar
                    src={userData?.avatar || undefined}
                    size={64}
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

                <Group gap="xs">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    style={{ display: 'none' }}
                    onChange={handleAvatarFileChange}
                  />
                  <Button
                    variant="default"
                    size="xs"
                    radius="xl"
                    leftSection={<IconUpload size={14} stroke={1.6} />}
                    loading={isUploadingAvatar}
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {userData?.avatar ? 'Change photo' : 'Upload photo'}
                  </Button>
                  {userData?.avatar && (
                    <Button
                      variant="subtle"
                      color="red"
                      size="xs"
                      radius="xl"
                      leftSection={<IconTrash size={14} stroke={1.6} />}
                      loading={isRemovingAvatar}
                      onClick={handleRemoveAvatar}
                    >
                      Remove
                    </Button>
                  )}
                </Group>
              </Group>

              {avatarFeedback && (
                <Group gap="sm" align="center">
                  <Text
                    size="sm"
                    c={avatarFeedback.tone === 'green' ? 'green.8' : 'red.7'}
                    role="alert"
                  >
                    {avatarFeedback.text}
                  </Text>
                  {failedAvatarDataUrl && (
                    <Button
                      variant="subtle"
                      size="xs"
                      radius="xl"
                      loading={isUploadingAvatar}
                      onClick={() => uploadCroppedAvatar(failedAvatarDataUrl)}
                    >
                      Retry
                    </Button>
                  )}
                </Group>
              )}

              <Divider color="#F0EEEA" />

              {profileFeedback && (
                <Text
                  size="sm"
                  c={profileFeedback.tone === 'green' ? 'green.8' : 'red.7'}
                  role="alert"
                >
                  {profileFeedback.text}
                </Text>
              )}

              <form onSubmit={handleSaveProfile} noValidate>
                <Stack gap="md" maw={380}>
                  <TextInput
                    label="Full name"
                    placeholder="Enter your full name"
                    variant="filled"
                    size="md"
                    leftSection={<IconUser size={18} stroke={1.6} color="#78716C" />}
                    leftSectionWidth={42}
                    value={fullName}
                    disabled={isSavingProfile}
                    error={profileErrors.name}
                    onChange={(e) => {
                      setFullName(e.currentTarget.value);
                      clearProfileError('name');
                      if (profileFeedback) setProfileFeedback(null);
                    }}
                  />

                  <TextInput
                    label="Username"
                    placeholder="Choose a username"
                    variant="filled"
                    size="md"
                    leftSection={<IconAt size={18} stroke={1.6} color="#78716C" />}
                    leftSectionWidth={42}
                    value={username}
                    disabled={isSavingProfile}
                    error={profileErrors.username}
                    onChange={(e) => {
                      setUsername(e.currentTarget.value);
                      clearProfileError('username');
                      if (profileFeedback) setProfileFeedback(null);
                    }}
                  />

                  <Group gap="sm">
                    <Button
                      type="submit"
                      size="md"
                      radius="xl"
                      loading={isSavingProfile}
                      disabled={!hasUnsavedChanges}
                    >
                      Save changes
                    </Button>
                    {hasUnsavedChanges && (
                      <Button
                        type="button"
                        variant="subtle"
                        color="gray"
                        size="md"
                        radius="xl"
                        disabled={isSavingProfile}
                        onClick={() => {
                          setFullName(userData?.name || '');
                          setUsername(userData?.username || '');
                          setProfileErrors({});
                          setProfileFeedback(null);
                        }}
                      >
                        Cancel
                      </Button>
                    )}
                  </Group>
                </Stack>
              </form>
            </Stack>
          </Paper>

          {/* Change email with verification (Task 4.3) */}
          <Paper p={24} radius="md" withBorder style={{ borderColor: '#E7E5E4' }}>
            <Stack gap="md">
              <div>
                <Text fw={600} size="md">
                  Email address
                </Text>
                <Text size="sm" c="#78716C" mt={4}>
                  Current email:{' '}
                  <Text span fw={500} c="#1C1917">
                    {userData?.email || 'None'}
                  </Text>
                </Text>
                {userData?.pendingEmail && (
                  <Text size="xs" c="orange.8" mt={4}>
                    Pending verification: {userData.pendingEmail} (your current email stays
                    active until verified)
                  </Text>
                )}
              </div>

              {emailFeedback && (
                <Text
                  size="sm"
                  c={emailFeedback.tone === 'green' ? 'green.8' : 'red.7'}
                  role="alert"
                >
                  {emailFeedback.text}
                </Text>
              )}

              <Divider color="#F0EEEA" />

              <form onSubmit={handleRequestEmailChange} noValidate>
                <Stack gap="md" maw={380}>
                  <TextInput
                    label="New email address"
                    placeholder="new@example.com"
                    type="email"
                    variant="filled"
                    size="md"
                    leftSection={<IconMail size={18} stroke={1.6} color="#78716C" />}
                    leftSectionWidth={42}
                    value={newEmail}
                    disabled={isChangingEmail}
                    error={emailError}
                    onChange={(e) => {
                      setNewEmail(e.currentTarget.value);
                      if (emailError) setEmailError('');
                      if (emailFeedback) setEmailFeedback(null);
                    }}
                  />
                  <Button
                    type="submit"
                    size="md"
                    radius="xl"
                    loading={isChangingEmail}
                    style={{ alignSelf: 'flex-start' }}
                  >
                    Send verification link
                  </Button>
                </Stack>
              </form>
            </Stack>
          </Paper>
              </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="security">
              <Stack gap={24}>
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

          {/* Password (Task 2.7 change password / Task 3.5 set password) */}
          <Paper p={24} radius="md" withBorder style={{ borderColor: '#E7E5E4' }}>
            <Stack gap="md">
              <Group justify="space-between" align="center">
                <div>
                  <Text fw={600} size="md">
                    {hasPassword ? 'Change password' : 'Set a password'}
                  </Text>
                  <Text size="sm" c="#78716C" mt={4}>
                    {hasPassword
                      ? 'Changing your password signs out all other devices.'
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

              <Divider color="#F0EEEA" />

              <form
                onSubmit={hasPassword ? handleChangePassword : handleSetPassword}
                noValidate
              >
                <Stack gap="md" maw={380}>
                  {hasPassword && (
                    <PasswordInput
                      label="Current password"
                      placeholder="Enter your current password"
                      variant="filled"
                      size="md"
                      leftSection={<IconLock size={18} stroke={1.6} color="#78716C" />}
                      leftSectionWidth={42}
                      visibilityToggleIcon={visibilityIcon}
                      autoComplete="current-password"
                      value={currentPassword}
                      disabled={isSettingPassword}
                      error={pwFieldErrors.currentPassword}
                      onChange={(e) => {
                        setCurrentPassword(e.currentTarget.value);
                        clearPwError('currentPassword');
                      }}
                    />
                  )}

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
                      error={pwFieldErrors.newPassword || pwFieldErrors.password}
                      onChange={(e) => {
                        setPassword(e.currentTarget.value);
                        clearPwError('newPassword');
                        clearPwError('password');
                      }}
                    />
                    <StrengthMeter
                      password={password}
                      username={userData?.username || ''}
                    />
                  </div>

                  <PasswordInput
                    label="Confirm new password"
                    placeholder="Re-enter your new password"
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
                    {hasPassword ? 'Change password' : 'Set password'}
                  </Button>
                </Stack>
              </form>
            </Stack>
          </Paper>

          {/* Delete account (Task 4.8) */}
          <Paper
            p={24}
            radius="md"
            withBorder
            style={{ borderColor: '#FECACA', backgroundColor: '#FEF2F2' }}
          >
            <Group justify="space-between" align="center" wrap="wrap" gap="md">
              <div>
                <Text fw={600} size="md" c="red.9">
                  Delete account
                </Text>
                <Text size="sm" c="red.8" mt={4}>
                  Permanently remove your account and sign out everywhere. This cannot be undone.
                </Text>
              </div>
              <Button
                color="red"
                size="sm"
                radius="xl"
                onClick={() => {
                  setDeletePassword('');
                  setDeleteConfirm('');
                  setDeleteErrors({});
                  setDeleteError('');
                  setDeleteModalOpen(true);
                }}
              >
                Delete account
              </Button>
            </Group>
          </Paper>
              </Stack>
            </Tabs.Panel>

            <Tabs.Panel value="sessions">
              <Paper p={24} radius="md" withBorder style={{ borderColor: '#E7E5E4' }}>
                <Stack gap="md">
                  <Group justify="space-between" align="flex-start" wrap="wrap" gap="sm">
                    <div>
                      <Text fw={600} size="md">
                        Active sessions
                      </Text>
                      <Text size="sm" c="#78716C" mt={4}>
                        Devices where your LoopTalk account is currently signed in.
                      </Text>
                    </div>
                    {sessions.some((s) => !s.isCurrent) && (
                      <Button
                        variant="default"
                        size="xs"
                        radius="xl"
                        loading={revokingAll}
                        onClick={handleRevokeOtherSessions}
                      >
                        Sign out of all other devices
                      </Button>
                    )}
                  </Group>

                  {sessionsFeedback && (
                    <Text size="sm" c="green.8" role="status">
                      {sessionsFeedback}
                    </Text>
                  )}

                  {sessionsError && (
                    <Text size="sm" c="red.7" role="alert">
                      {sessionsError}
                    </Text>
                  )}

                  {sessionsLoading ? (
                    <Group justify="center" py="lg">
                      <Loader size="sm" />
                    </Group>
                  ) : sessions.length === 0 ? (
                    <Text size="sm" c="#78716C">
                      No active sessions found.
                    </Text>
                  ) : (
                    <Stack gap={0}>
                      {sessions.map((session, idx) => {
                        const DeviceIcon =
                          session.deviceType === 'Mobile'
                            ? IconDeviceMobile
                            : session.deviceType === 'Tablet'
                              ? IconDeviceTablet
                              : IconDeviceDesktop;
                        const signedInAt = session.createdAt
                          ? new Date(session.createdAt).toLocaleString()
                          : '—';
                        const lastActive = session.lastActiveAt
                          ? new Date(session.lastActiveAt).toLocaleString()
                          : '—';
                        return (
                          <Box key={session.id}>
                            {idx > 0 && <Divider color="#F0EEEA" my="md" />}
                            <Group justify="space-between" align="flex-start" wrap="nowrap">
                              <Group gap="sm" align="flex-start" wrap="nowrap">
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
                                  <DeviceIcon size={18} stroke={1.6} color="#44403C" />
                                </Box>
                                <div>
                                  <Group gap={8}>
                                    <Text fw={500} size="sm">
                                      {session.browser} on {session.deviceType}
                                    </Text>
                                    {session.isCurrent && (
                                      <Badge size="xs" variant="light" color="brand">
                                        This device
                                      </Badge>
                                    )}
                                  </Group>
                                  <Text size="xs" c="#78716C" mt={3}>
                                    {session.location} · Signed in {signedInAt}
                                  </Text>
                                  <Text size="xs" c="#78716C" mt={2}>
                                    Last activity: {lastActive}
                                  </Text>
                                </div>
                              </Group>

                              {!session.isCurrent && (
                                <Button
                                  variant="subtle"
                                  color="red"
                                  size="xs"
                                  radius="xl"
                                  loading={revokingId === session.id}
                                  disabled={revokingAll}
                                  onClick={() => handleRevokeSession(session.id)}
                                >
                                  Sign out
                                </Button>
                              )}
                            </Group>
                          </Box>
                        );
                      })}
                    </Stack>
                  )}
                </Stack>
              </Paper>
            </Tabs.Panel>

            <Tabs.Panel value="preferences">
              <Paper p={24} radius="md" withBorder style={{ borderColor: '#E7E5E4' }}>
                <Stack gap="md">
                  <div>
                    <Text fw={600} size="md">
                      Meeting preferences
                    </Text>
                    <Text size="sm" c="#78716C" mt={4}>
                      Defaults applied automatically on the pre-join screen.
                    </Text>
                  </div>

                  {prefFeedback && (
                    <Text
                      size="sm"
                      c={prefFeedback.tone === 'green' ? 'green.8' : 'red.7'}
                      role="alert"
                    >
                      {prefFeedback.text}
                    </Text>
                  )}

                  <Divider color="#F0EEEA" />

                  <form onSubmit={handleSavePreferences} noValidate>
                    <Stack gap="lg" maw={420}>
                      <TextInput
                        label="Default display name in meetings"
                        description="Leave blank to use your full name."
                        placeholder={userData?.name || 'Your display name'}
                        variant="filled"
                        size="md"
                        leftSection={<IconUser size={18} stroke={1.6} color="#78716C" />}
                        leftSectionWidth={42}
                        value={defaultDisplayName}
                        disabled={isSavingPrefs}
                        error={prefError}
                        onChange={(e) => {
                          setDefaultDisplayName(e.currentTarget.value);
                          if (prefError) setPrefError('');
                          if (prefFeedback) setPrefFeedback(null);
                        }}
                      />

                      <Switch
                        label="Join meetings with microphone off"
                        description="Start muted whenever you enter a meeting."
                        checked={joinMuted}
                        disabled={isSavingPrefs}
                        onChange={(e) => {
                          setJoinMuted(e.currentTarget.checked);
                          if (prefFeedback) setPrefFeedback(null);
                        }}
                      />

                      <Switch
                        label="Join meetings with camera off"
                        description="Start with video off whenever you enter a meeting."
                        checked={joinCameraOff}
                        disabled={isSavingPrefs}
                        onChange={(e) => {
                          setJoinCameraOff(e.currentTarget.checked);
                          if (prefFeedback) setPrefFeedback(null);
                        }}
                      />

                      <Button
                        type="submit"
                        size="md"
                        radius="xl"
                        loading={isSavingPrefs}
                        style={{ alignSelf: 'flex-start' }}
                      >
                        Save preferences
                      </Button>
                    </Stack>
                  </form>
                </Stack>
              </Paper>
            </Tabs.Panel>
          </Tabs>
        </Stack>
      </Container>

      <AvatarCropModal
        opened={Boolean(cropImageSrc)}
        imageSrc={cropImageSrc}
        onClose={() => setCropImageSrc(null)}
        onSave={uploadCroppedAvatar}
        isSaving={isUploadingAvatar}
      />

      <Modal
        opened={deleteModalOpen}
        onClose={isDeletingAccount ? () => {} : () => setDeleteModalOpen(false)}
        title="Delete account"
        centered
        radius="md"
        size="sm"
      >
        <form onSubmit={handleDeleteAccount} noValidate>
          <Stack gap="md">
            <Text size="sm" c="#57534E">
              This permanently deletes your LoopTalk account and signs you out on all devices.
              Your name will appear as &ldquo;Deleted user&rdquo; in past meeting history.
            </Text>

            {hasPassword ? (
              <PasswordInput
                label="Confirm your password"
                placeholder="Enter your password"
                variant="filled"
                size="md"
                leftSection={<IconLock size={18} stroke={1.6} color="#78716C" />}
                leftSectionWidth={42}
                visibilityToggleIcon={visibilityIcon}
                autoComplete="current-password"
                value={deletePassword}
                disabled={isDeletingAccount}
                error={deleteErrors.password}
                onChange={(e) => {
                  setDeletePassword(e.currentTarget.value);
                  if (deleteErrors.password) {
                    setDeleteErrors((prev) => ({ ...prev, password: '' }));
                  }
                }}
              />
            ) : (
              <Text size="xs" c="#78716C">
                Signed in with Google. If your session is older than 5 minutes, sign in again
                with Google before deleting.
              </Text>
            )}

            <TextInput
              label="Type DELETE to confirm"
              placeholder="DELETE"
              variant="filled"
              size="md"
              value={deleteConfirm}
              disabled={isDeletingAccount}
              error={deleteErrors.confirmation}
              onChange={(e) => {
                setDeleteConfirm(e.currentTarget.value);
                if (deleteErrors.confirmation) {
                  setDeleteErrors((prev) => ({ ...prev, confirmation: '' }));
                }
              }}
            />

            {deleteError && (
              <Text size="sm" c="red.7" role="alert">
                {deleteError}
              </Text>
            )}

            <Group justify="flex-end" gap="sm" mt={4}>
              <Button
                type="button"
                variant="subtle"
                color="gray"
                radius="xl"
                disabled={isDeletingAccount}
                onClick={() => setDeleteModalOpen(false)}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                color="red"
                radius="xl"
                loading={isDeletingAccount}
              >
                Delete account
              </Button>
            </Group>
          </Stack>
        </form>
      </Modal>
    </Box>
  );
}
