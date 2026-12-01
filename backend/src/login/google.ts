// Google Identity Services: verify the ID token ("credential") from the Sign in with Google button
// against Google's JWKS, issuer and our OAuth client id(s).
import { createRemoteJWKSet, jwtVerify } from "jose";
import { googleClientIds } from "../config.js";

const JWKS = createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs"));

export interface GoogleIdentity {
  sub: string;
  email?: string;
  name?: string;
}

export async function verifyGoogleIdToken(idToken: string): Promise<GoogleIdentity> {
  if (!googleClientIds.length) throw new Error("google_disabled");
  const { payload } = await jwtVerify(idToken, JWKS, {
    issuer: ["https://accounts.google.com", "accounts.google.com"],
    audience: googleClientIds,
  });
  if (typeof payload.sub !== "string") throw new Error("google_no_sub");
  return {
    sub: payload.sub,
    email: payload.email_verified === true && typeof payload.email === "string" ? payload.email : undefined,
    name: typeof payload.name === "string" ? payload.name : undefined,
  };
}
