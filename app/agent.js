import { clock } from "./clock.js";
import { screenshotFrame, screenshotView } from "./screenshot.js";
import { exportFrame } from "./frame-export.js";

// Inspection reads the same evaluator and pixels as the visible app. No derived values
// are written into a Document or sent to the server as authoritative state.
export function inspectBrowser({ channel, components, results, reload }) {
	return async ({ method, params = {}, position = 0 }) => {
		await channel.waitForPosition(position);
		await Promise.resolve(); // let coalesced evaluation finish after the latest transaction
		if (method === "reload_components") return reload();
		if (method === "get_outputs") {
			if (!(params.node in channel.document().nodes)) throw new Error(`unknown node "${params.node}"`);
			return { node: params.node, ...results()[params.node], time: clock.time() };
		}
		if (method === "screenshot") {
			await new Promise((resolve) => clock.next(resolve));
			if (params.target === "frame") {
				const node = channel.document().nodes[params.node];
				if (!node) throw new Error(`unknown node "${params.node}"`);
				return screenshotFrame(params.node, node, components, results()[params.node]);
			}
			return screenshotView();
		}
		if (method === "export_frame") {
			const node = channel.document().nodes[params.node];
			if (!node) throw new Error(`unknown node "${params.node}"`);
			return { ...(await exportFrame(node, results()[params.node], params)), time: clock.time() };
		}
		throw new Error(`unknown browser request "${method}"`);
	};
}
