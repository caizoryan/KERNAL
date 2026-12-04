// Resolve the browser's runtime imports when Node loads the same Core modules for their manifests.

import { registerHooks } from "node:module";

const modules = {
	"solid-js": "../vendor/solid/solid.js",
	"solid-js/h": "../vendor/solid/h.js",
	"solid-js/web": "../vendor/solid/web.js",
	"@ui-sdk/web": "../vendor/ui-sdk/web.js",
};
const prefixes = {
	"@lp/sdk/": "../sdk/",
	"@lp/engine/": "../engine/",
	"@ui-sdk/web/": "../vendor/ui-sdk/web/",
};

registerHooks({
	resolve(specifier, context, next) {
		if (Object.hasOwn(modules, specifier)) return next(new URL(modules[specifier], import.meta.url).href, context);
		for (const [prefix, path] of Object.entries(prefixes)) {
			if (specifier.startsWith(prefix)) return next(new URL(path + specifier.slice(prefix.length), import.meta.url).href, context);
		}
		return next(specifier, context);
	},
});
