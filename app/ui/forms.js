// Small Solid views composing the UI SDK with native form fields and submit behavior.
import h from "solid-js/h";

export const button = (text, props = {}, variant = "outline") => h("ui-button", { variant }, h("button", { type: "button", ...props }, text));
export const submit = (text, pending) => button(text, { type: "submit", disabled: pending }, "solid");
export const input = (name, label, props = {}) => h("label.field", h("span", label), h("ui-input", h("input", { name, required: true, ...props })));
export const select = (name, label, options, value, change) => h(
	"ui-select",
	{ items: options.map(([value]) => value), value, "on:valuechange": (event) => change(event.detail.value) },
	h("ui-select-trigger", h("button", { type: "button", "aria-label": label || name }, h("ui-select-value"))),
	h("ui-select-content", ...options.map(([value, label]) => h("ui-select-item", { value }, label))),
);
