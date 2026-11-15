// How a version is named (ADR 0019): by who made it and when, never by number.

// "alice, 3 Nov 2026" : versions are named by who made them and when, never by number.
export const versionLabel = ({ author, time }) => `${author}, ${new Date(time).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}`;
