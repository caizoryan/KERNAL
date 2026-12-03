// The Worker API's error shape and JSON request boundary.
export class HttpError extends Error {
	constructor(status, message) {
		super(message);
		this.status = status;
	}
}

export async function json(request) {
	const body = await request.json().catch(() => null);
	if (body === null || typeof body !== "object" || Array.isArray(body)) throw new HttpError(400, "the body must be a JSON object");
	return body;
}

export function fromBase64(base64) {
	try {
		return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
	} catch {
		throw new HttpError(400, "base64 is not valid");
	}
}
