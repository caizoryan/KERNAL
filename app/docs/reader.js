const menu = document.querySelector(".menu");
const sidebar = document.querySelector(".sidebar");
const contents = document.querySelector(".contents");

function showChapters(open) {
	sidebar.classList.toggle("is-open", open);
	menu.setAttribute("aria-expanded", String(open));
	if (open) {
		if (contents) contents.open = false;
		sidebar.querySelector(".wordmark").focus();
	}
}

document.documentElement.classList.add("js");
menu.hidden = false;
menu.addEventListener("click", () => showChapters(!sidebar.classList.contains("is-open")));
contents?.addEventListener("click", (event) => {
	if (event.target.closest("a")) contents.open = false;
});
document.addEventListener("click", (event) => {
	if (!sidebar.contains(event.target) && !menu.contains(event.target)) showChapters(false);
	if (contents && !contents.contains(event.target)) contents.open = false;
});
document.addEventListener("keydown", (event) => {
	if (event.key !== "Escape") return;
	if (contents?.open) {
		contents.open = false;
		contents.querySelector("summary").focus();
	} else if (sidebar.classList.contains("is-open")) {
		showChapters(false);
		menu.focus();
	}
});

const ruler = document.querySelector(".ruler-label");
function updateProgress() {
	const distance = document.documentElement.scrollHeight - innerHeight;
	const progress = distance > 0 ? Math.min(1, Math.max(0, scrollY / distance)) : 0;
	ruler.textContent = progress.toFixed(2);
	ruler.style.setProperty("--progress", `${progress * 100}%`);
}
addEventListener("scroll", updateProgress, { passive: true });
new ResizeObserver(updateProgress).observe(document.body);
updateProgress();

const filter = document.querySelector(".record-filter");
if (filter) {
	const input = filter.querySelector("input");
	const records = [...document.querySelectorAll(".record-list li")];
	const empty = document.querySelector(".no-records");
	const apply = () => {
		const query = input.value.toLowerCase().trim().split(/\s+/);
		let count = 0;
		for (const record of records) {
			const text = `adr ${record.textContent.toLowerCase()}`;
			record.hidden = !query.every((word) => text.includes(word));
			if (!record.hidden) count++;
		}
		empty.hidden = count !== 0;
		updateProgress();
	};
	filter.hidden = false;
	input.addEventListener("input", apply);
	apply();
}
