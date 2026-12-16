# IT Incident Management and Escalation Process

## 1. Ticket Severity Levels and SLAs
Every incoming IT support ticket is triaged by impact and urgency into one of four priority levels:
- **P1 (Critical Outage)**: Company-wide or department-wide outage blocking SSO, VPN, email, or production access; or active security incident / swollen battery hazard. Initial response SLA: 15 minutes, 24/7 on-call paging.
- **P2 (High Impact)**: Single user completely unable to work (laptop won't boot, account locked out with broken backup MFA, VPN dropping continuously). Initial response SLA: 2 hours during business hours.
- **P3 (Standard)**: Single feature degraded or peripheral fault with a workaround available (external monitor flicker, software license request, folder permission). Initial response SLA: 1 business day.
- **P4 (Low / General Inquiry)**: How-to questions, ergonomic accessory requests, or scheduled hardware refreshes. Initial response SLA: 2 business days.

## 2. Ticket Lifecycle States
Tickets progress through four canonical statuses in `tickets.db`:
- `open`: Newly filed or awaiting first triage/owner assignment.
- `in_progress`: Actively investigated by an assigned IT specialist (`asha`, `ravi`, `meena`, etc.) or awaiting user verification.
- `waiting_on_user`: Agent asked clarifying questions (device serial number, screenshot, error code); auto-closes after 7 days of no reply.
- `closed`: Root cause verified resolved with the requester and documented in resolution notes.

## 3. Escalation Path and Required Details
To prevent back-and-forth delays, every ticket should include:
1. Your operating system and laptop asset tag.
2. Exact error message or screenshot.
3. Steps already attempted and whether colleagues nearby experience the same issue.

If a P2 ticket misses its 2-hour SLA or blocks a customer deadline, escalate by replying `@it-oncall` in the ticket thread or posting the numeric Ticket ID in `#it-escalations`.
