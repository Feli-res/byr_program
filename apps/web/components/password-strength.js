'use client';

const WEAK_PASSWORDS = new Set([
  '12345678',
  '123456789',
  '1234567890',
  '87654321',
  '00000000',
  '11111111',
  '66666666',
  '88888888',
  'password',
  'password1',
  'password123',
  'qwerty123',
  'qwertyui',
  'qwertyuiop',
  'abc12345',
  'abcd1234',
  '1q2w3e4r',
  '1qaz2wsx',
  'a1234567',
  'zxcvbnm1',
  'admin123',
  'admin1234',
  'iloveyou',
  'welcome1',
  'letmein1',
  'youzhihui',
  'youzhihui123',
]);

export function evaluatePassword(password, account = '') {
  const chars = Array.from(password || '');
  const len = chars.length;
  const lengthOk = len >= 8 && len <= 64;
  const notAllSpace = len > 0 && password.trim().length > 0;
  const notAllSame = len > 0 && chars.some((c) => c !== chars[0]);

  let hasUpper = false;
  let hasLower = false;
  let hasDigit = false;
  let hasOther = false;
  for (const ch of chars) {
    if (/[A-Z]/.test(ch)) hasUpper = true;
    else if (/[a-z]/.test(ch)) hasLower = true;
    else if (/[0-9]/.test(ch)) hasDigit = true;
    else if (!/\s/.test(ch)) hasOther = true;
  }
  const classes = [hasUpper, hasLower, hasDigit, hasOther].filter(Boolean).length;
  const classesOk = classes >= 2;

  const lower = (password || '').toLowerCase();
  const trimmedLower = (password || '').trim().toLowerCase();
  const notWeak = !WEAK_PASSWORDS.has(lower) && !WEAK_PASSWORDS.has(trimmedLower);

  const acctLower = (account || '').trim().toLowerCase();
  const notAccountOverlap =
    !acctLower ||
    (lower !== acctLower &&
      !lower.includes(acctLower) &&
      !(lower.length >= 4 && acctLower.includes(lower)));

  const valid = lengthOk && notAllSpace && notAllSame && classesOk && notWeak && notAccountOverlap;

  let error = '';
  if (!lengthOk) error = '密码长度需为 8～64 个字符';
  else if (!notAllSpace) error = '密码不能为纯空格';
  else if (!notAllSame) error = '密码不能为全相同字符';
  else if (!classesOk) error = '密码需至少包含大写字母、小写字母、数字、符号中的两类';
  else if (!notWeak) error = '密码过于简单或为常见弱口令，请更换更复杂的密码';
  else if (!notAccountOverlap) error = '密码不能与账号相同或高度重合';

  let level = 'weak';
  let label = '弱';
  let score = 1;
  if (valid) {
    if ((classes >= 3 && len >= 10) || classes === 4) {
      level = 'strong';
      label = '强';
      score = 3;
    } else if (len >= 10 || classes >= 3) {
      level = 'medium';
      label = '中';
      score = 2;
    }
  }

  return {
    valid,
    error,
    level,
    label,
    score,
    checks: { lengthOk, notAllSpace, notAllSame, classesOk, notWeak, notAccountOverlap },
  };
}

export function PasswordStrength({ password, account = '' }) {
  if (!password) {
    return (
      <p className="hint">
        8～64 个字符，至少包含大写字母、小写字母、数字、符号中的两类；不可为纯空格、全相同字符或常见弱口令。
      </p>
    );
  }
  const result = evaluatePassword(password, account);
  return (
    <div className="password-strength" aria-live="polite">
      <div className="strength-header">
        <span>密码强度：<strong className={`strength-text-${result.level}`}>{result.label}</strong></span>
        {!result.valid && <span className="strength-warn">{result.error}</span>}
      </div>
      <div className="strength-bars" aria-hidden="true">
        <span className={`strength-bar ${result.score >= 1 ? `active-${result.level}` : ''}`} />
        <span className={`strength-bar ${result.score >= 2 ? `active-${result.level}` : ''}`} />
        <span className={`strength-bar ${result.score >= 3 ? `active-${result.level}` : ''}`} />
      </div>
      <ul className="strength-rules">
        <li className={result.checks.lengthOk ? 'ok' : ''}>8～64 个字符（空格也计入）</li>
        <li className={result.checks.classesOk && result.checks.notAllSame ? 'ok' : ''}>至少两类字符且非全相同字符</li>
        <li className={result.checks.notWeak && result.checks.notAccountOverlap ? 'ok' : ''}>非常见弱口令且不与账号重合</li>
      </ul>
    </div>
  );
}
