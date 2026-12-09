# Glassy Chat engineering report

## Architecture discovered

Glassy Chat is a React 18 and TypeScript single-page application built with Vite and React Router. Supabase provides authentication, PostgreSQL data access, Row Level Security, Storage, Realtime message events, and private Broadcast signaling for voice calls.

The repository contains frontend features for authentication and onboarding, profile discovery, chat inboxes, message history, private file attachments, profile settings, and voice-only WebRTC calling. Supabase migrations define profiles, private conversations, conversation members, messages, attachments, retention, and voice-call state transitions. A Supabase Edge Function handles attachment retention.

## Problems identified and fixed

- Message history queried the first 100 messages in ascending order, so older messages could be displayed instead of the latest history. The query now fetches the newest 100 messages with a stable timestamp and UUID tie-breaker, then restores chronological display order.
- Profile search advertised `@username` support but passed the `@` character to the database. Search now removes leading `@` characters.
- Search input could contain ILIKE wildcard characters. The search term now escapes backslashes, percent signs, underscores, and asterisks before building the PostgREST filter.
- Concurrent inbox refreshes could finish out of order and overwrite newer conversation data. Refreshes now use a sequence guard so only the newest request updates state.
- An avatar upload could remain orphaned when the profile update failed. The uploaded object is now removed when the database update fails.
- Active voice-call resources could remain active when the authenticated session disappeared. The provider now ends the call and cleans up media, audio, and channel state when the user is signed out.
- The README referenced a voice migration filename that did not exist. It now references `20261109051727_voice_calls.sql`.

## Files modified

- `src/services/chat.service.ts`
- `src/services/profile.service.ts`
- `src/features/chat/ChatDashboard.tsx`
- `src/features/calls/CallProvider.tsx`
- `README.md`

No database migration was added. Existing schema and production records were preserved.

## Verification performed

- `npm ci` completed successfully.
- `npm run typecheck` completed successfully.
- `npm run build` completed successfully with Vite 6.4.5.
- `git diff --check` reported no whitespace errors.
- Repository search found no stale `20261109003000` migration reference or implementation TODO/FIXME markers.
- Changes were committed and pushed to `main` in commit `0bc7f39`.

## Not fully verified

Live Supabase operations were not executed because this checkout has no project-specific browser environment variables. That includes authentication callbacks, RLS behavior, message persistence, Realtime delivery, Storage policies, attachment retention, and database SQL tests.

Two-user voice calling was not executed in browsers. It still requires two authenticated sessions, microphone permissions, a configured Supabase project, private Realtime channels, HTTPS, and suitable TURN credentials for restrictive networks.

## Required configuration and manual steps

Set one complete public Supabase pair in the deployment environment: `VITE_SUPABASE_URL` with `VITE_SUPABASE_PUBLISHABLE_KEY`, or the supported `NEXT_PUBLIC_SUPABASE_*` pair. Configure Google OAuth redirect URLs in Supabase and Google Cloud. Apply migrations in filename order to a new project, and do not re-run migrations already recorded in an existing project.

For attachment retention, deploy `cleanup-message-attachments` with gateway JWT verification disabled as documented in the README, and apply the retention migration only after the attachment migration. Confirm the scheduled job and Vault token configuration in the target Supabase project.

The application has not received a dedicated security audit. Remaining product hardening includes cursor-based long-history pagination, automated two-user integration tests, negative RLS tests, per-user inbox event filtering at scale, delivery/read-state UX, rate limits, account deletion cleanup, and a full accessibility and mobile-browser pass.
