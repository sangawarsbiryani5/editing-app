const num = (v: string | undefined, d: number) => (v && Number.isFinite(+v) ? +v : d);

export const config = {
  get secret() {
    const s = process.env.APP_SECRET;
    if (!s || s.length < 32) throw new Error("APP_SECRET must be set to a random string of at least 32 characters");
    return s;
  },
  get appUrl() {
    return (process.env.APP_URL || "http://localhost:3000").replace(/\/$/, "");
  },
  get quotaBytes() {
    return num(process.env.STORAGE_QUOTA_GB, 5) * 1024 ** 3;
  },
  get maxUploadBytes() {
    return num(process.env.MAX_UPLOAD_MB, 4096) * 1024 ** 2;
  },
  google: () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
  phone: () => !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_VERIFY_SERVICE_SID),
  mail: () => !!(process.env.RESEND_API_KEY && process.env.MAIL_FROM),
};
