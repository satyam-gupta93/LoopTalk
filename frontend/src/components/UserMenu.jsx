import { useContext } from 'react';
import { useNavigate } from 'react-router-dom';
import { Avatar, Group, Menu, Text, UnstyledButton } from '@mantine/core';
import {
  IconChevronDown,
  IconHistory,
  IconLogout,
  IconUser,
} from '@tabler/icons-react';
import { AuthContext } from '../contexts/AuthContext';

// Header avatar menu with Profile, History, and Sign out (Task 4.1).
export default function UserMenu({ tone = 'light', onBeforeNavigate }) {
  const { userData, handleLogout } = useContext(AuthContext);
  const navigate = useNavigate();

  if (!userData) return null;

  const isDark = tone === 'dark';
  const initials = (userData.name || userData.username || 'U')
    .split(/\s+/)
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const goTo = (path) => {
    if (onBeforeNavigate && !onBeforeNavigate()) return;
    navigate(path);
  };

  const signOut = () => {
    if (onBeforeNavigate && !onBeforeNavigate()) return;
    handleLogout('/');
  };

  return (
    <Menu position="bottom-end" width={210} shadow="md" radius="md">
      <Menu.Target>
        <UnstyledButton
          aria-label="Open user menu"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '4px 8px 4px 4px',
            borderRadius: 999,
            border: isDark ? '1px solid rgba(255,255,255,0.14)' : '1px solid #E7E5E4',
            backgroundColor: isDark ? 'rgba(255,255,255,0.06)' : '#FFFFFF',
          }}
        >
          <Avatar
            src={userData.avatar || undefined}
            size={30}
            radius="xl"
            color="brand"
          >
            {initials}
          </Avatar>
          <Text
            size="sm"
            fw={500}
            c={isDark ? '#F8FAFC' : '#1C1917'}
            visibleFrom="sm"
            maw={120}
            truncate
          >
            {userData.name || userData.username}
          </Text>
          <IconChevronDown
            size={15}
            stroke={1.6}
            color={isDark ? '#94A3B8' : '#78716C'}
          />
        </UnstyledButton>
      </Menu.Target>

      <Menu.Dropdown>
        <Menu.Label>
          <Group gap={6} wrap="nowrap">
            <div style={{ minWidth: 0 }}>
              <Text size="xs" fw={600} c="#1C1917" truncate>
                {userData.name}
              </Text>
              <Text size="xs" c="#78716C" truncate>
                @{userData.username}
              </Text>
            </div>
          </Group>
        </Menu.Label>
        <Menu.Divider />
        <Menu.Item
          leftSection={<IconUser size={16} stroke={1.6} />}
          onClick={() => goTo('/profile')}
        >
          Profile
        </Menu.Item>
        <Menu.Item
          leftSection={<IconHistory size={16} stroke={1.6} />}
          onClick={() => goTo('/history')}
        >
          History
        </Menu.Item>
        <Menu.Divider />
        <Menu.Item
          color="red"
          leftSection={<IconLogout size={16} stroke={1.6} />}
          onClick={signOut}
        >
          Sign out
        </Menu.Item>
      </Menu.Dropdown>
    </Menu>
  );
}
