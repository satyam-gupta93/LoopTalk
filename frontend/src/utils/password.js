// Password rules shared by sign-up (Task 1.1) and reset password (Task 2.6).
// The server remains authoritative; these power instant feedback only.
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

export const getPasswordError = (password, username = '') => {
  const trimmedUser = username.trim();
  if (!password) return 'Password is required';
  if (password.length < 8 || password.length > 128) return 'Password must be 8 to 128 characters';
  if (!/[A-Za-z]/.test(password) || !/[0-9]/.test(password)) {
    return 'Password must include at least one letter and one number';
  }
  if (COMMON_PASSWORDS.has(password.toLowerCase())) {
    return 'Password is too common. Choose a less common password.';
  }
  if (trimmedUser && password.toLowerCase() === trimmedUser.toLowerCase()) {
    return 'Password must not be the same as your username';
  }
  return null;
};

// Display-only strength feedback. `color` is a Mantine color name; `bar` and
// `text` are the Tailwind classes used by the sign-up form.
export const getPasswordStrength = (pwd, username = '') => {
  if (!pwd) return null;
  const trimmedUser = username.trim();
  const weak = { label: 'Weak', score: 1, color: 'red', bar: 'bg-red-500', text: 'text-red-400' };
  if (
    COMMON_PASSWORDS.has(pwd.toLowerCase()) ||
    (trimmedUser && pwd.toLowerCase() === trimmedUser.toLowerCase())
  ) {
    return weak;
  }
  let score = 0;
  if (pwd.length >= 8) score += 1;
  if (pwd.length >= 12) score += 1;
  if (/[a-z]/.test(pwd) && /[A-Z]/.test(pwd)) score += 1;
  if (/\d/.test(pwd)) score += 1;
  if (/[^A-Za-z0-9]/.test(pwd)) score += 1;
  score = Math.min(score, 4);
  if (score >= 4) return { label: 'Strong', score, color: 'teal', bar: 'bg-emerald-500', text: 'text-emerald-400' };
  if (score === 3) return { label: 'Good', score, color: 'cyan', bar: 'bg-teal-400', text: 'text-teal-400' };
  if (score === 2) return { label: 'Fair', score, color: 'yellow', bar: 'bg-amber-400', text: 'text-amber-400' };
  return weak;
};
