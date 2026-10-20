// The Display shared by the function and variable components: the name they declare or refer to,
// large, so a graph reads at a glance.
import h from "solid-js/h";

export function NameDisplay({ data }) {
	return h("div.name-preview", { classList: () => ({ unnamed: !data().name }) }, () => data().name || "unnamed")();
}
