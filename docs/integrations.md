# Connecting services

Restart the app after changing variables. All of these are optional.

## Google sign-in

1. In Google Cloud Console, open **APIs & Services > Credentials** and create an **OAuth client ID** of type **Web application**.
2. Add the redirect address `<APP_URL>/api/auth/google/callback`.
3. Set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.

## Phone sign-in (Twilio Verify)

1. In Twilio, create a **Verify service**.
2. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN` and `TWILIO_VERIFY_SERVICE_SID`.
3. In Verify's geographic permissions, allow only the countries you serve. This limits text-message fraud. For India, check the sender rules that Twilio lists.

Twilio creates and checks the codes; the app does not store them. Requests are limited by phone number and by visitor.

## Password-reset email (Resend)

Verify your domain in Resend, then set `RESEND_API_KEY` and `MAIL_FROM`, for example `Cutroom <hello@your-domain>`.

## Storage: S3 or R2

1. Create a bucket and keep public access off. Every link the app gives out is signed and expires.
2. Create keys that can read, write and delete objects in this bucket only.
3. Set the `S3_*` variables and `STORAGE_DRIVER=s3`.
4. Add this CORS rule. Without it, uploads and the editor's preview fail in the browser.

```json
[{
  "AllowedOrigins": ["https://your-domain"],
  "AllowedMethods": ["GET", "HEAD", "PUT"],
  "AllowedHeaders": ["*"],
  "ExposeHeaders": ["ETag", "Content-Length", "Content-Range", "Accept-Ranges"],
  "MaxAgeSeconds": 3600
}]
```

5. Add a lifecycle rule that removes unfinished multipart uploads after 3 days.

Changing `STORAGE_DRIVER` later does not move files. Copy the media folder into the bucket with the same paths first.

## Not connected yet

AI providers, Razorpay, Stripe and stock libraries have no code yet, so there are no keys to set. [architecture.md](architecture.md) describes where they fit.
