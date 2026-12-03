// The only account-wide sync action. Reports counts and preserved copies from the Local Worker.
import { createSignal } from "solid-js";
import { toast } from "@ui-sdk/web/toast.js";
import { api } from "./ui/api.js";
import { button } from "./ui/forms.js";

export function SyncButton({ done = () => {} } = {}) {
	const [pending, setPending] = createSignal(false);
	return button(() => pending() ? "Syncing…" : "Sync", {
		disabled: pending,
		"on:click": async () => {
			if (pending()) return;
			setPending(true);
			try {
				const result = await api("/api/sync", { body: {} });
				const title = `${result.synced} synced · ${result.pulled} pulled · ${result.conflicts} conflicts`;
				toast({ title, type: result.errors.length ? "error" : "success" });
				for (const { name } of result.forks) toast({ title: `Saved local edits as ${name}` });
				for (const { message } of result.errors) toast({ title: message, type: "error" });
				done(result);
			} catch (error) {
				toast({ title: error.message, type: "error" });
			} finally {
				setPending(false);
			}
		},
	});
}
