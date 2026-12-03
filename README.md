# Tumiyes Mail Studio

A private campaign-preparation workspace built with React, TypeScript, Vite, and Express.

## Current workflow

1. Paste recipient email addresses and write one campaign instruction.
2. Confirm that every recipient has agreed to receive the emails.
3. The server records recipients as subscribed and generates one message at a time through Cloudflare Workers AI.
4. Review and edit the generated messages, then use **Approve All**.
5. Enter the sending screen. The website opens a prefilled email compose window using a `mailto:` handoff to the phone's configured mail app (intended to be Gmail Go).
6. The Auto Clicker taps Send in Gmail Go, then returns to the browser. When the browser becomes visible again, the website automatically marks the opened item complete and prepares the next email. The Auto Clicker can then tap the same fixed-position button again.

The app deliberately does not connect to Gmail accounts, request Google OAuth, or send mail through the Gmail API. Opening a compose window is not proof of delivery. The website cannot independently verify Gmail delivery: it treats the browser becoming visible again as completion. Configure the Auto Clicker to return to the browser only after it has tapped Send. If a message is cancelled or Send was not tapped, do not run the return step.

## Required hosting environment

- `APP_PASSWORD`: unique owner password, at least 12 characters.
- `APP_SESSION_SECRET`: separate random secret, at least 32 characters.
- `DATABASE_URL`: PostgreSQL connection string for persistent contacts and campaigns.
- `CLOUDFLARE_ACCOUNT_ID` and `CLOUDFLARE_API_TOKEN`: credentials for Cloudflare Workers AI. There is no automatic paid fallback.

Do not commit secrets or paste them into public issues. Configure them only in the hosting provider's private environment-variable settings. AI generation remains unavailable until the Cloudflare credentials are configured.

## Free usage and limitations

Cloudflare's free AI allocation is limited and can change. A quota or provider error stops generation; this application does not automatically upgrade or switch to a paid provider. A batch can therefore stop part-way through, and generated messages remain visible in the current browser session.

## Important operational notes

- Use only recipient lists with documented permission to receive your messages. Respect opt-outs and applicable email laws and provider limits.
- The current generation interface accepts email addresses only. It does not research recipients or infer names/business facts. Add verified recipient context before asking the AI to refer to specific business details.
- Gmail Go handoff and the full automatic Auto Clicker loop must be tested on the actual Android device before real use. The Auto Clicker must handle returning from Gmail Go to the browser after tapping Send. Its timing and screen coordinates must be calibrated on the phone.
- A mailto handoff can be limited by Android/browser URL handling and message length. This is not a bulk-send API.
- The current message review list is held in the active browser session; do not clear browser data or close the page before finishing a campaign.

## Local development

1. Copy `.env.example` to `.env` and fill in private values.
2. Install dependencies with `npm install`.
3. Run `npm run dev`.
4. Open the Vite address shown in the terminal.

The production server requires `DATABASE_URL` so campaign contacts are not stored on an ephemeral host filesystem.
