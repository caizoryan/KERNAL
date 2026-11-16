// The Board's loading state: a bar along the top with what is happening now ("loading components",
// "opening the Document"), shown from the first line of main.js until the Board is ready. A step that
// fails turns it into the error and a Retry button instead of leaving a blank page.

export function createLoading(parent = document.body) {
	const element = document.createElement("div");
	element.className = "loading";
	element.setAttribute("role", "status");
	element.setAttribute("aria-live", "polite");
	element.innerHTML = '<div class="loading-bar"><div class="loading-fill"></div></div><p class="loading-label"></p>';
	const label = element.querySelector(".loading-label");
	parent.append(element);

	let failed = false;
	return {
		// Names the step now running.
		step(text) {
			if (!failed) label.textContent = text;
		},
		// Runs one startup step under its name; a failure shows on the page, then rethrows.
		async run(text, work) {
			this.step(text);
			try {
				return await work();
			} catch (error) {
				this.fail(text, error);
				throw error;
			}
		},
		fail(text, error) {
			failed = true;
			element.classList.add("loading-failed");
			label.textContent = `Could not finish ${text}: ${error?.message ?? error}`;
			const retry = document.createElement("button");
			retry.type = "button";
			retry.textContent = "Retry";
			retry.addEventListener("click", () => location.reload());
			element.append(retry);
		},
		done() {
			element.remove();
		},
	};
}
