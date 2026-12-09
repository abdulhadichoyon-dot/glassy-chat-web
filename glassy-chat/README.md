# Glassy Chat

A responsive one-to-one messaging web application with a warm, editorial crimson-and-indigo visual identity, built with React, TypeScript, Vite, Tailwind CSS, React Router, and Supabase.

## Interface direction

The interface uses a matte dark-wine and indigo palette, restrained antique-gold accents, Cormorant Garamond display typography, and DM Sans for application UI. The previous glassmorphism treatment has been removed. Motion is implemented with lightweight CSS and small React interactions; reduced-motion preferences are respected. A locally stored SVG conversation illustration is used in the welcome, discovery, and empty states.

Message attachments are stored in a private Supabase Storage bucket and can be downloaded only by members of the conversation. One file up to 10 MiB can be sent with an optional caption. The file is automatically deleted from Storage 30 days after its message is created; the message row, caption, filename, and size remain, and the chat shows that the file expired. Typing indicators, presence, delivery receipts, push notifications, and end-to-end encryption are not implemented. The only message status shown by the interface is the successful send state returned by the existing insert operation.

## Current implementation

- Google OAuth through Supabase Auth (PKCE, persistent sessions, URL callback detection).
- Protected routes and mandatory username/profile onboarding.
- Profile discovery by username/display name.
- Private one-to-one conversations created through a database RPC with a unique canonical user pair.
- Persistent messages, optimistic rendering with stable UUID reconciliation, and Supabase Realtime inserts.
- Read cursors, conversation list, unread indicators, and message history (latest 100 in active view).
- Private message-file sharing with one file per message, optional captions, a 10 MiB limit, and conversation-member-only downloads.
- Avatar upload with client-side MIME/size validation and owner-folder Storage policies.
- Profile settings, sign-out, loading/error/empty states, and mobile list-to-chat navigation.
- RLS on all four application tables; no service-role key in the browser.

This is an MVP foundation. It does not yet implement typing indicators, online presence by peer, multiple files per message, message deletion, push notifications, end-to-end encryption, or full cursor-based history pagination. File sharing and automatic retention require the additive Supabase migrations and Edge Function described below.

## Requirements
- Node.js 20.19+ or 22.12+
- npm
- A Supabase project

## Local setup

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy `.env.example` to `.env.local` and set one complete public Supabase pair. For Vite, use `VITE_SUPABASE_URL` with `VITE_SUPABASE_PUBLISHABLE_KEY`. The app also supports the existing deployment pair `NEXT_PUBLIC_SUPABASE_URL` with `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, or `NEXT_PUBLIC_SUPABASE_ANON_KEY` if using the legacy anon key. If both pairs are complete, the Vite pair takes precedence; the app never combines a URL and key from different pairs.

   The Vite config maps only those named `NEXT_PUBLIC_SUPABASE_*` values into the browser bundle. These are public browser credentials. Never put `SUPABASE_SECRET_KEY`, `SUPABASE_JWT_SECRET`, service-role keys, PostgreSQL credentials, or other server secrets in a `VITE_` or `NEXT_PUBLIC_` variable.

3. Configure Google OAuth in Supabase:
   - Open **Authentication → Providers → Google** and enable Google.
   - Create a Google OAuth client in Google Cloud Console.
   - Add the Google client ID and client secret to the Supabase Google provider settings.
   - Add the Supabase OAuth callback URL shown in the provider configuration to the Google OAuth client's **Authorized redirect URIs**.
   - In **Authentication → URL Configuration**, set the Site URL to your deployed origin and add `http://localhost:5173/auth/callback` plus the deployed `/auth/callback` URL to Redirect URLs.
   - The app uses `signInWithOAuth({ provider: 'google' })` and PKCE. Supabase exchanges the callback code and restores the persistent session.

4. Run the app:

   ```bash
   npm run dev
   ```

5. Verify a production build:

   ```bash
   npm run typecheck
   npm run build
   ```

## Supabase database

The selected Supabase project has its baseline, voice-call, and message-attachment migrations applied. The retention migration and Edge Function remain repository-only; they have not been applied or deployed. For a new project, apply migrations in filename order so `20261116224000_message_attachments.sql` runs before `20261116230000_message_attachment_retention.sql`. `supabase/config.toml` sets `verify_jwt = false` for `cleanup-message-attachments`. This function must be deployed with gateway JWT verification disabled (or with `supabase functions deploy cleanup-message-attachments --no-verify-jwt`) because it authenticates requests using its private Vault token check. The retention migration adds the 30-day policy, creates a Vault token, and schedules a daily `pg_cron` job through `pg_net`. The migration is configured for the selected project URL; update it if applying to a different project. Do not re-run migrations already recorded in a project.

### Tables

- `profiles`: public-facing identity only; no email or provider tokens.
- `conversations`: private pair, with canonical `user_low` / `user_high` and a unique pair constraint.
- `conversation_members`: membership and `last_read_at` cursor.
- `messages`: message body, sender, conversation and timestamps, plus optional one-file attachment metadata.
- `voice_calls`: authoritative one-to-one voice call lifecycle and duration records. Apply `supabase/migrations/20261109051727_voice_calls.sql` after the existing migrations.

### Security model

- RLS is enabled on `profiles`, `conversations`, `conversation_members`, and `messages`.
- Authenticated users can discover profile fields, but only update their own profile.
- Conversation reads require membership.
- Membership rows are readable only to members; a user may update only their own read cursor.
- Message inserts require both membership and `sender_id = auth.uid()`; message edits are restricted to the sender.
- Conversation creation is performed by `public.create_private_conversation(p_target_user_id uuid)`, a narrowly scoped `SECURITY DEFINER` RPC. It derives the caller from `auth.uid()`, canonicalizes the pair, relies on a unique constraint to prevent duplicate pairs, and inserts only those two members. Its `SECURITY DEFINER` status is intentional; the Supabase advisor reports it as a warning because authenticated users must be able to call the RPC. Review its implementation before changing grants.
- The membership predicate was moved to the non-exposed `app_private` schema so clients cannot call the helper directly. The unused `public.rls_auto_enable()` event-trigger function has client execution revoked. The conversation RPC also rejects callers without a profile row, so the onboarding requirement is enforced at the database boundary.
- Message files use the private `message-attachments` bucket. Storage policies allow uploads only under the sender's own folder in a conversation they belong to; reads are limited to conversation members, and deletes are limited to the uploader. The browser downloads through the authenticated Storage API and does not expose public file URLs.
- The daily cleanup deletes old objects through the Storage API (not SQL deletes), then marks the attachment expired while retaining its message row, caption, and file details. The Edge Function accepts only the random token stored in Supabase Vault for the scheduled database job; it uses the project-managed service-role key server-side and never exposes it to the browser.
- Avatar objects live under `avatars/<auth.uid()>/...`. The bucket is public for image rendering; upload/replace/delete are restricted to the owner's folder. Client validates image type and a 5 MB limit; Storage also enforces those bucket limits.

### Realtime

`public.messages` is in the `supabase_realtime` publication. The active chat subscribes to inserts filtered by conversation ID. The inbox refreshes after message events. The client merges by message UUID so its optimistic row and the Realtime event do not duplicate.

Voice signaling uses private Supabase Broadcast channels (`call:<call_id>` and the authenticated user's `calls:<user_id>` inbox channel). The migration includes the participant-only `realtime.messages` policies required for those topics. Apply the migration, confirm private channels are enabled for the project, and keep the browser on HTTPS so microphone permission is available. WebRTC uses Google STUN by default; production deployments should add a temporary-credential TURN provider through a server-side endpoint and pass those ICE servers into `VoiceRtcEngine`. Permanent TURN secrets must not be placed in the browser.

## Deployment

Deploy as a static Vite application (Cloudflare Pages, Vercel, Netlify, or any static host):
- Cloudflare Pages project: `glassy-chat-web.pages.dev`; root directory `glassy-chat`; build command `npm run build`; output directory `dist`.

- Build command: `npm run build`
- Output directory: `dist`
- Set one complete public pair: either the Vite `VITE_SUPABASE_URL` / `VITE_SUPABASE_PUBLISHABLE_KEY` pair or the existing `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` pair (with `NEXT_PUBLIC_SUPABASE_ANON_KEY` supported for legacy anon keys). No extra Vercel variable is required when the existing public pair is available.
- `vercel.json` includes the Vite SPA fallback rewrite so React Router deep links such as `/auth/callback`, `/login`, and `/setup` load on Vercel.
- In Supabase **Authentication → URL Configuration**, set Site URL to `https://glassy-chat-roan.vercel.app` and add `https://glassy-chat-roan.vercel.app/auth/callback` to Redirect URLs. Also add `http://localhost:5173/auth/callback` for local development. Keep the Site URL on your stable production domain, not a temporary Vercel preview/deployment URL.
- Use HTTPS in production.
- Apply the voice-calls migration before enabling the call button in production. The current repository build includes the UI, lifecycle RPCs, private signaling, microphone capture, mute, cleanup, and reconnect state handling, but a real two-user browser test and TURN relay test still require two authenticated sessions and project-specific credentials.

## Known production hardening work

Before a public launch, add automated integration tests for two distinct authenticated users and negative RLS cases; implement cursor pagination for long histories; replace broad inbox event refresh with authorized per-user Broadcast or a carefully filtered realtime design at scale; add message delivery/read state UX; consider rate limits/abuse controls; add account deletion and avatar cleanup; monitor Supabase security/performance advisors; and conduct a full accessibility and mobile browser pass.

## Repository structure

```text
src/
  app/                 Router and route guards
  components/          Shared UI primitives
  features/auth/        Auth provider, sign-in, username onboarding
  features/chat/        Inbox and chat window
  features/discovery/   Profile search
  features/profile/     Profile settings and avatar upload
  lib/                  Supabase client
  services/             Database and Storage operations
  styles/               Design system and responsive styles
  types/                Database and domain types
  utils/                Formatting helpers
supabase/migrations/    SQL migration history
supabase/functions/     Server-side Supabase Edge Functions
```
