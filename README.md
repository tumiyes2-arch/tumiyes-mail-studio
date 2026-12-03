# Tumiyes Mail Studio

Private email campaign workspace built with React, TypeScript, Vite, and Express.

## Security setup before first use

The server now requires an owner password before allowing access to contacts, campaigns, Gmail account management, or sending endpoints.

Set these private environment variables in your hosting provider:

- `APP_PASSWORD`: a unique owner password with at least 12 characters.
- `APP_SESSION_SECRET`: a separate random secret with at least 32 characters. Never reuse the owner password here.
- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, and `GOOGLE_REDIRECT_URI`: Google OAuth web application credentials.
- `TOKEN_ENCRYPTION_KEY`: 64 hexadecimal characters representing 32 random bytes, used to encrypt Gmail refresh tokens at rest.

Do not put real secrets in this repository, screenshots, or ChatGPT messages. Use your hosting provider's private environment-variable settings. The app will not allow owner sign-in until the two app authentication variables are configured.

The owner session is stored in an HttpOnly, SameSite=Lax cookie and expires after 12 hours. Five failed password attempts from the same IP trigger a 15-minute lockout.

## Local development

1. Copy `.env.example` to `.env`.
2. Fill in the required secrets locally.
3. Install dependencies with `npm install`.
4. Run `npm run dev`.
5. Open the local Vite address shown in the terminal.

## Important deployment note

The current JSON data store writes to the service filesystem. Some free hosting plans use ephemeral filesystems, so contacts, campaigns, and connected Gmail account records may be lost after a restart or redeploy. A persistent database must be configured before relying on the app for important contact data or production sending.

Gmail sending should only be used for recipients who have clearly agreed to receive the messages. Respect opt-outs and provider sending limits.
