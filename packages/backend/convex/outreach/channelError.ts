import type { ChannelErrorKind } from "./validators";

export class ChannelError extends Error {
	readonly kind: ChannelErrorKind;
	readonly afterMs?: number;
	readonly code?: string;

	constructor(
		kind: ChannelErrorKind,
		options: { afterMs?: number; code?: string; message?: string } = {}
	) {
		super(options.message ?? `Channel error: ${kind}`);
		this.name = "ChannelError";
		this.kind = kind;
		this.afterMs = options.afterMs;
		this.code = options.code;
	}
}
