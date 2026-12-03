// A box Handle that opens a ProseMirror session on the Frame's real rendered text.

import { boxHandle, mountBox, moveXY, resizedRect } from "../handles.js";

export function textHandle(fields, textMark) {
	return {
		...boxHandle(fields),
		mount(ctx) {
			const root = document.createElement("div");
			root.className = "text-handle";
			let session, loaded;
			let closed = false;
			const load = import("./session.js").then((module) => loaded = module);
			const box = mountBox(ctx, {
				bounds: () => {
					const { x, y, width, height } = ctx.inputs();
					return { left: x, top: y, width, height };
				},
				move: (origin, dx, dy) => moveXY(origin, dx, dy, ctx.wired()),
				resize: (grip) => (origin, dx, dy) => resizedRect(origin, grip, dx, dy, ctx.wired()),
				active: () => !session,
			});
			root.append(box);
			box.addEventListener("dblclick", async (event) => {
				if (session || !ctx.canEdit() || ctx.wired().includes("text") || event.button !== 0) return;
				event.stopPropagation();
				event.preventDefault();
				const { beginEditing } = loaded ?? (await load);
				if (closed || session) return;
				const at = { x: event.clientX, y: event.clientY };
				const plain = ctx.connected().includes("text");
				session = beginEditing({
					ctx, root, box, at, plain,
					mark: (text, runs) => textMark({ ...ctx.inputs(), text }, { ...ctx.data(), runs: plain ? [] : runs }, {}),
					onEnd() {
						session = null;
						root.classList.remove("editing");
					},
				});
				root.classList.add("editing");
			});
			ctx.track(() => { ctx.inputs(); session?.redraw(); });
			ctx.cleanup(() => { closed = true; session?.leave(); });
			return root;
		},
	};
}
