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

## Persistent database

The app now supports PostgreSQL for durable contacts, campaigns, and encrypted Gmail account records. Set `DATABASE_URL` to the connection string from your PostgreSQL provider. The app creates its required tables automatically at startup. In production, the server refuses to start without `DATABASE_URL`; local development can still use the JSON file fallback.

The Render blueprint declares `DATABASE_URL` as a private environment variable, but it does not create a database automatically. Create a PostgreSQL database with a provider such as Neon or Supabase, then copy its connection string into the web service's private environment variables. Never put the connection string in source code or chat.

Gmail sending should only be used for recipients who have clearly agreed to receive the messages. Respect opt-outs and provider sending limits.
