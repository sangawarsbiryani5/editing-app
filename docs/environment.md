# Environment variables

Put them in `.env` for local work, or in your host's settings. The web app and the worker need the same values.

| Variable | Needed | Meaning |
| --- | --- | --- |
| `DATABASE_URL` | yes | PostgreSQL connection string. |
| `APP_SECRET` | yes | At least 32 random characters, for example from `openssl rand -hex 32`. Signs local media links. |
| `APP_URL` | yes | Public address without a trailing slash. Used for sign-in redirects, email links and the cross-site check. |
| `STORAGE_DRIVER` | no | `local` (default) or `s3`. |
| `STORAGE_LOCAL_DIR` | no | Folder for `local`. Default `./data/media`. The app and the worker must see the same folder. |
| `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | for `s3` | Private bucket and its keys. |
| `S3_REGION` | no | Default `auto`, which is right for R2. For AWS use the bucket's region. |
| `S3_ENDPOINT` | for R2, MinIO | For example `https://<account>.r2.cloudflarestorage.com`. Leave empty for AWS. |
| `STORAGE_QUOTA_GB` | no | Storage for each account. Default 5. |
| `MAX_UPLOAD_MB` | no | Largest single file. Default 4096. |
| `WORKER_CONCURRENCY` | no | Files one worker prepares at once. Default 2. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | no | Switch on Google sign-in. |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_VERIFY_SERVICE_SID` | no | Switch on phone sign-in. |
| `RESEND_API_KEY`, `MAIL_FROM` | no | Switch on password-reset email. |

A sign-in method with missing values stays visible but disabled. Never commit `.env`.
