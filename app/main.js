import { render } from "solid-js/web";
import h from "solid-js/h";
import { engine } from "@lp/engine/index.js";
import { sdk } from "@lp/sdk/index.js";

render(() => h("main", [h("h1", "Local Publisher"), h("p", `${engine} + ${sdk}`)]), document.getElementById("root"));
