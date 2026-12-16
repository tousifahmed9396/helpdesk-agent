# Corporate VPN Policy

## 1. Purpose and Scope
All remote employees, contractors, and traveling staff must connect through the corporate WireGuard-based Enterprise VPN before accessing internal engineering repositories, HR portals, financial dashboards, or staging servers. Direct SSH or RDP exposure from public networks is prohibited.

## 2. Client Installation and Authentication
The official VPN client is pre-installed on all managed macOS, Windows, and Linux laptops. Authentication uses single sign-on (SSO) paired with hardware or authenticator-app MFA. Local split-tunneling is enabled only for approved video conferencing domains; all other traffic routes through the nearest regional gateway (`us-west`, `eu-central`, or `ap-south`).

## 3. Resetting Your VPN Password or Token
Your VPN credentials are synchronized with your primary corporate Identity Provider (IdP) account. There is no separate VPN-only password.
1. To reset your password, visit `https://sso.internal.corp/reset` from any browser and verify your identity using your backup MFA method.
2. If your hardware MFA token is lost or your authenticator app was wiped during a phone upgrade, contact the IT Service Desk via phone or Slack `#it-help` to issue a temporary 12-hour MFA bypass code.
3. After changing your SSO password, sign out of the VPN desktop client completely and sign back in to refresh your OAuth session token.

## 4. Troubleshooting Frequent Disconnections
If your VPN disconnects every 5 to 15 minutes:
- Check whether your local Wi-Fi router is aggressively switching between 2.4 GHz and 5 GHz bands or dropping UDP port 51820 packets.
- Switch the VPN protocol setting from UDP to TCP fallback (`Preferences > Connection > Transport: TCP 443`) when working from hotel, airport, or coffee-shop networks.
- Ensure no secondary consumer VPN (such as personal privacy VPNs) or conflicting firewall rule is active simultaneously.
- Confirm your laptop clock is synchronized automatically via NTP; clock drift greater than 90 seconds causes TLS certificate validation failures and session drops.

## 5. Session Timeouts and Idle Limits
VPN sessions remain active for a maximum of 12 continuous hours or 4 hours of zero network activity, whichever occurs first. At expiration, users must re-authenticate with MFA. Long-running compute jobs should be launched inside `tmux` or submitted to the batch cluster rather than relying on an interactive workstation tunnel.
