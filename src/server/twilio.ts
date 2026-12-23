import { HttpError } from "./http";

/** Twilio Verify creates, sends and checks the codes, so none are stored here. */
export async function twilioVerify(path: "Verifications" | "VerificationCheck", form: Record<string, string>) {
  const { TWILIO_ACCOUNT_SID: sid, TWILIO_AUTH_TOKEN: tok, TWILIO_VERIFY_SERVICE_SID: svc } = process.env;
  const r = await fetch(`https://verify.twilio.com/v2/Services/${svc}/${path}`, {
    method: "POST",
    headers: { Authorization: "Basic " + Buffer.from(`${sid}:${tok}`).toString("base64") },
    body: new URLSearchParams(form),
  });
  if (r.status === 404) throw new HttpError(400, "That code has expired. Request a new one.");
  if (!r.ok) {
    console.error("twilio", r.status, await r.text());
    throw new HttpError(502, "The text message service refused the request. Check the number and try again.");
  }
  return r.json();
}
