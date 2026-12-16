# Corporate Password and Account Access Policy

## 1. Password Standards and Rotation
Corporate SSO accounts require passphrases of at least 14 characters combining upper-case letters, lower-case letters, numbers, and symbols, or a 4-word diceware passphrase of 18+ characters. Passwords must not reuse any of the last 10 passwords or contain employee names, birthdays, or company names.

Routine mandatory password rotation occurs every 180 days for standard employees and every 90 days for privileged infrastructure administrators. Automated reminder emails are sent 14 days, 7 days, and 24 hours before expiration.

## 2. Account Lockouts and Recovery
Accounts automatically lock for 15 minutes after 5 consecutive failed login attempts (or 3 consecutive failed smartcard/PIN attempts on Windows BitLocker).
- Self-service unlock: Wait 15 minutes for the automatic cooldown or visit `https://sso.internal.corp/unlock` using your registered secondary SMS or hardware security key.
- Post-reset email login failures: When you reset your SSO password, cached OAuth tokens in Outlook, Apple Mail, and mobile mail apps become invalid. Close the mail client, clear cached credentials in Keychain Access (macOS) or Credential Manager (Windows), and re-authenticate with the new password and MFA prompt.

## 3. Multi-Factor Authentication (MFA)
MFA is mandatory on all corporate accounts. Every employee must register at least two distinct factors:
1. Primary: FIDO2 hardware key (YubiKey) or biometric Touch ID / Windows Hello.
2. Backup: TOTP authenticator app enrolled on a company-managed or personal mobile device.
SMS-only MFA is disabled for production and engineering access.

## 4. Permission Requests and Role Changes
Access to shared drives, Jira projects, GitHub organizations, and cloud environments follows least-privilege principles.
- Standard role access: Submit an Access Request ticket specifying the exact group or repository name and obtain manager approval. Provisioning completes within 4 business hours.
- Temporary elevated access: Production database or AWS admin roles are granted for a maximum of 4 hours via just-in-time approval and automatically revoked when the window expires.
- Sharing credentials or API tokens in Slack, email, or plaintext files is a Tier-1 security violation.
