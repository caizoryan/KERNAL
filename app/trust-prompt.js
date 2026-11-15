// The question put to a person before other people's component code runs (ADR 0023): names the
// Accounts that made the versions and how many components each made, and waits for the answer.
// `makers` is whoNeedsAsking's answer: [{ account, components }]. Resolves true to run their code.

export function askToTrust(makers) {
	return new Promise((resolve) => {
		const dialog = document.createElement("dialog");
		dialog.className = "trust-prompt";
		const heading = Object.assign(document.createElement("h2"), { textContent: "Run code made by other people?" });
		const list = document.createElement("ul");
		for (const { account, components } of makers) {
			list.append(Object.assign(document.createElement("li"), { textContent: `${account} made ${components.length} component${components.length === 1 ? "" : "s"} in this Document` }));
		}
		const note = Object.assign(document.createElement("p"), {
			textContent: "Components are code. Once it runs it can do anything your Account can. If you decline, their nodes are shown as not run and the rest of the Document still works.",
		});
		const decline = Object.assign(document.createElement("button"), { type: "button", textContent: "Don't run" });
		const agree = Object.assign(document.createElement("button"), { type: "button", textContent: makers.length === 1 ? `Trust ${makers[0].account}` : "Trust them" });
		const answer = (value) => {
			dialog.close();
			dialog.remove();
			resolve(value);
		};
		decline.addEventListener("click", () => answer(false));
		agree.addEventListener("click", () => answer(true));
		dialog.addEventListener("cancel", (event) => {
			event.preventDefault();
			answer(false);
		});
		dialog.append(heading, list, note, decline, agree);
		document.body.append(dialog);
		dialog.showModal();
	});
}
