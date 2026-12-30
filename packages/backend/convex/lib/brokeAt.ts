const STACK_FRAME = /^\s+at .+:\d+:\d+\)?$/;

/** A stack begins with the message, where a line can look like a frame. Nothing if it isn't there. */
function withoutMessage({ message, stack = "" }: Error): string {
	const at = stack.indexOf(message);
	return at === -1 ? "" : stack.slice(at + message.length);
}

/**
 * What kind of error it was and where it came from, to log. Its own message can quote a row, and so
 * what someone wrote. Convex logs what a function throws, so throw another in its place, outside the
 * catch and with no cause, which has the message too.
 */
export function brokeAt(error: unknown): string {
	const { name, stack } =
		error instanceof Error
			? { name: error.name, stack: withoutMessage(error) }
			: { name: typeof error, stack: "" };
	const frames = stack.split("\n").filter((line) => STACK_FRAME.test(line));
	return [name, ...frames].join("\n");
}
