import { PrivacyScanResult } from '../types';

const SECRET_PATTERNS: Array<{ label: string; regex: RegExp }> = [
  { label: 'Anthropic API Key', regex: /sk-ant-[a-zA-Z0-9\-_]{20,}/ },
  { label: 'OpenRouter API Key', regex: /sk-or-v1-[a-zA-Z0-9]{20,}/ },
  { label: 'OpenAI API Key', regex: /sk-(?:proj-)?[a-zA-Z0-9\-_]{20,}/ },
  { label: 'AWS Access Key', regex: /AKIA[0-9A-Z]{16}/ },
  { label: 'Private Key Block', regex: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { label: 'GitHub Token', regex: /gh[pousr]_[A-Za-z0-9_]{24,}/ },
  { label: 'Bearer / JWT Token', regex: /eyJ[A-Za-z0-9\-_]{10,}\.eyJ[A-Za-z0-9\-_]{10,}\./ },
  { label: 'Database Connection URI', regex: /(?:postgres|mysql|mongodb(?:\+srv)?|redis):\/\/[^:\s]+:[^@\s]+@/i },
];

/** Card-like digit runs that also pass the Luhn check (order and tracking numbers usually don't). */
function hasCardNumber(text: string): boolean {
  for (const m of text.matchAll(/\b(?:\d[ -]?){12,18}\d\b/g)) {
    const digits = m[0].replace(/\D/g, '');
    if (digits.length < 13 || digits.length > 19) continue;
    let sum = 0;
    for (let i = 0; i < digits.length; i++) {
      let d = Number(digits[digits.length - 1 - i]);
      if (i % 2 === 1) {
        d *= 2;
        if (d > 9) d -= 9;
      }
      sum += d;
    }
    if (sum % 10 === 0) return true;
  }
  return false;
}

/**
 * Explicit requests to keep something local. Bare words like "private", "offline" or "sensitive"
 * used to lock a whole conversation to local models ("Is LM Studio offline?", "private repo").
 */
const LOCAL_ONLY_TRIGGERS = /\b(confidential|local[- ]only|keep (?:it |this )?(?:local|private)|don'?t send (?:it |this )?to (?:the )?cloud|do not send (?:it |this )?to (?:the )?cloud|this is (?:private|sensitive))\b|סודי|רק מקומי|תשאיר(?:ו)? (?:את זה )?מקומי|אל תשלח(?: את זה)? לענן|זה פרטי/i;

/**
 * Keys, passwords and card numbers in text Hollo put together itself (a Brain page, a helper's
 * material, a Space). The "keep this private" words are not checked here: Hollo's own instructions
 * use them, so only real secrets count.
 */
export function holdsSecrets(text: string): boolean {
  return SECRET_PATTERNS.some((rule) => rule.regex.test(text)) || hasCardNumber(text);
}

export function scanPromptPrivacy(prompt: string, strictPolicy: boolean): PrivacyScanResult {
  const reasons: string[] = [];

  for (const rule of SECRET_PATTERNS) {
    if (rule.regex.test(prompt)) {
      reasons.push(`Detected ${rule.label}`);
    }
  }
  if (hasCardNumber(prompt)) reasons.push('Detected Credit Card Number');

  const explicitLocal = LOCAL_ONLY_TRIGGERS.test(prompt);
  if (explicitLocal) {
    reasons.push('User requested local/private handling');
  }

  if (strictPolicy) {
    reasons.push('Privacy-Strict routing policy active');
  }

  const hasSensitiveData = reasons.length > 0;
  return {
    hasSensitiveData,
    reasons,
    forceLocal: hasSensitiveData || strictPolicy,
  };
}
