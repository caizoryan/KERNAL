// wraptype's CSS font, shared by the scene (which paints with it) and the node (which loads it).

// A CSS font family as given ("Cera, sans-serif" or "Ultra"), quoted when it is a single bare name.
export const familyOf = (family) => (/[,"']/.test(family ?? "") ? family : `"${family || "serif"}"`);

export const fontOf = ({ fontFamily, weight, fontStyle }, px) =>
	`${fontStyle === "italic" ? "italic " : ""}${weight || 400} ${px}px ${familyOf(fontFamily)}`;
