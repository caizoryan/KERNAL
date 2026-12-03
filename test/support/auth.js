// A known Better Auth secret and signed session cookies for seeded cloud integration fixtures.
import { createHmac } from "node:crypto";

export const authFixture = { MODE: "cloud", BETTER_AUTH_SECRET: "local-publisher-worker-tests-signing-secret-32", DEV_EMAIL: "1" };

export function sessionCookie(token) {
	const signature = createHmac("sha256", authFixture.BETTER_AUTH_SECRET).update(token).digest("base64");
	return `better-auth.session_token=${encodeURIComponent(`${token}.${signature}`)}`;
}
