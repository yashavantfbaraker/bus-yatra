# Security Specification — WHERE IS MY BUS?

## 1. Data Invariants
1. **Default Deny**: Any unmatched Firestore path denies read and write.
2. **PII Isolation**: User profile documents (`/users/{userId}`) containing `email` are readable strictly by the owner (`request.auth.uid == userId`) or a verified admin.
3. **No Self-Assigned Roles**: On `/users/{userId}` create, non-admin users MUST have `role == 'passenger'` and `walletBalance == 0`. Users cannot modify `role` or `createdAt`.
4. **Strict Immutability & Server Timestamps**: `createdAt` must equal `request.time` on create and remain immutable on update. `updatedAt` must equal `request.time` on update.
5. **Path Hardening**: Single-doc operations validate IDs with `^[a-zA-Z0-9_\-]+$` and length `<= 128`.
6. **Terminal Ticket States**: Once a ticket is `validated`, `cancelled`, or `refunded`, non-admin clients cannot reopen it back to `active`.
7. **Query Enforcement**: Every `allow list` verifies `resource.data.userId == request.auth.uid` (or `isAdmin()`), never delegating filtering to client code.
8. **Immutable Ledger & Audit**: `/users/{userId}/walletTransactions` and `/auditLogs` cannot be updated or deleted by clients.

## 2. Adversarial "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Role Escalation on Create**: Passenger creates `/users/u1` with `{ role: "admin", walletBalance: 0 }`.
2. **Shadow Field Injection**: Passenger creates `/complaints/c1` with extra ghost field `isVerified: true`.
3. **Email Spoof Admin Bypass**: User with `email: "yashavantfbaraker@gmail.com"` and `email_verified: false` reads `/auditLogs`.
4. **Cross-User PII Read**: Authenticated passenger `u2` gets `/users/u1`.
5. **Forged Timestamp**: Passenger creates `/reviews/r1` with client timestamp `createdAt: "2020-01-01T00:00:00Z"`.
6. **Blanket Ticket Scraping**: Non-admin passenger lists `/tickets` without matching `where('userId', '==', uid)`.
7. **Ticket Replay Reopen**: Owner updates ticket from `status: "validated"` back to `status: "active"`.
8. **Wallet Balance Tampering**: Passenger updates `/users/u1` with `affectedKeys: ["walletBalance"]`.
9. **ID Poisoning**: Write to `/complaints/${"a".repeat(200)}`.
10. **Owner Spoofing**: Passenger `u2` creates `/complaints/c2` with `userId: "u1"`.
11. **Ledger Mutation**: Passenger updates or deletes `/users/u1/walletTransactions/tx1`.
12. **Disruption Spoofing**: Passenger creates `/serviceDisruptions/d1` without admin privileges.
