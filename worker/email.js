// Sending the emailed sign-in link. In the cloud it goes out through Resend (secret RESEND_API_KEY,
// var EMAIL_FROM). With DEV_EMAIL set nothing is sent: the link is logged and kept, and the
// Worker returns it at /api/dev/last-link?email=..., so signing in works locally and in tests with no
// provider. DEV_EMAIL must never be set on a deployed Worker.

const outbox = new Map(); // email → the latest link (one isolate's memory: dev only)

export async function sendSignInLink(env, { email, url }) {
	if (env.DEV_EMAIL === "1") {
		outbox.set(email.toLowerCase(), url);
		console.log(`[dev email] sign-in link for ${email}: ${url}`);
		return;
	}
	if (!env.RESEND_API_KEY) throw new Error("email is not configured: set the RESEND_API_KEY secret");
	const response = await fetch("https://api.resend.com/emails", {
		method: "POST",
		headers: { authorization: `Bearer ${env.RESEND_API_KEY}`, "content-type": "application/json" },
		body: JSON.stringify({
			from: env.EMAIL_FROM,
			to: email,
			subject: "Your sign-in link",
			text: `Open this link to sign in (it works once, for a few minutes):\n\n${url}\n`,
		}),
	});
	if (!response.ok) throw new Error(`the email provider refused the message: ${response.status}`);
}

// Dev only: /api/dev/last-link?email=
export function devLastLink(env, request) {
	if (env.DEV_EMAIL !== "1") return null;
	const email = new URL(request.url).searchParams.get("email")?.toLowerCase() ?? "";
	const url = outbox.get(email);
	return url ? Response.json({ url }) : new Response("no link sent to that address", { status: 404 });
}
