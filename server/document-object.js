// One Durable Object per Document. Stub: the room arrives in a later ticket.
import { DurableObject } from "cloudflare:workers";

export class DocumentObject extends DurableObject {
	async fetch() {
		return new Response("DocumentObject: not implemented", { status: 501 });
	}
}
