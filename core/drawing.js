// The ported layout algorithms exchange named drawing commands. Frames turn those commands
// into the renderer's mark language, preserving the old distinction between a command and
// an unsupported nested list. Groups without transforms simply contain commands.
const types = { Circle: "circle", Rect: "rect", Quad: "quad", Line: "line", Text: "text", Image: "image" };
export function commandsToMarks(commands = []) {
	return commands.flatMap((command) => {
		if (!Array.isArray(command)) return [];
		const [name, props] = command;
		if (name === "Mark") return [props];
		if (name === "Group") return commandsToMarks(Array.isArray(props?.draw) ? props.draw : []);
		return types[name] ? [{ type: types[name], ...props }] : [];
	});
}
export function marksToCommands(marks = []) {
	return marks.map(({ type, ...props }) =>
		type === "group" ? ["Mark", { type, ...props }] : [type[0].toUpperCase() + type.slice(1), props]
	);
}
