// One Durable Object per Account: Drafts and the versions the Account knows. Stub.
import { DurableObject } from "cloudflare:workers";

export class LibraryObject extends DurableObject {
	async fetch() {
		return new Response("LibraryObject: not implemented", { status: 501 });
	}
}
