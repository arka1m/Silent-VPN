export interface PasswordRuleResult {
  key: 'minLength' | 'hasUpper' | 'hasLower' | 'hasDigit' | 'hasSpecial';
  label: string;
  met: boolean;
}

export interface PasswordStrengthSummary {
  score: number;
  maxScore: number;
  label: string;
  barColor: string;
  isValid: boolean;
  rules: PasswordRuleResult[];
}

export function evaluateResetPassword(password: string): PasswordStrengthSummary {
  const rules: PasswordRuleResult[] = [
    {
      key: 'minLength',
      label: 'At least 8 characters',
      met: password.length >= 8,
    },
    {
      key: 'hasUpper',
      label: 'At least 1 uppercase letter (A-Z)',
      met: /[A-Z]/.test(password),
    },
    {
      key: 'hasLower',
      label: 'At least 1 lowercase letter (a-z)',
      met: /[a-z]/.test(password),
    },
    {
      key: 'hasDigit',
      label: 'At least 1 number (0-9)',
      met: /\d/.test(password),
    },
    {
      key: 'hasSpecial',
      label: 'At least 1 special character (!@#$...)',
      met: /[^A-Za-z0-9\s]/.test(password),
    },
  ];

  const metCount = rules.filter((r) => r.met).length;
  const isValid = metCount === rules.length;

  let score = 0;
  let label = 'Too weak';
  let barColor = 'bg-red-500';

  if (password.length > 0) {
    if (metCount <= 2) {
      score = 1;
      label = 'Weak';
      barColor = 'bg-red-500';
    } else if (metCount <= 4) {
      score = 2;
      label = 'Fair (complete all requirements)';
      barColor = 'bg-amber-400';
    } else if (password.length >= 12) {
      score = 4;
      label = 'Hardened';
      barColor = 'bg-[#00ff88]';
    } else {
      score = 3;
      label = 'Strong';
      barColor = 'bg-emerald-400';
    }
  }

  return {
    score,
    maxScore: 4,
    label,
    barColor,
    isValid,
    rules,
  };
}
