// The Clock's current time, in seconds, offered to other nodes. Declaring `time` is how any
// component asks Evaluation for it; the transform stays pure (same time, same outputs).

export const id = "time";
export const icon = "./icons/time.svg";

export const time = true;

export const schema = {
	speed: { kind: "number", default: 1 },
};

export const inputs = {};

export const outputs = {
	seconds: { kind: "number" },
};

export const transform = (_inputs, data, { time }) => ({ seconds: time * data.speed });
