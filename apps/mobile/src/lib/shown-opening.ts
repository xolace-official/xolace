import type { Doc } from "@xolace/backend/dataModel";

export type OpeningWords = Pick<
	NonNullable<Doc<"sessions">["opening"]>,
	"kind" | "text"
>;

/** An opening as Reflect draws it and a past reflection shows it again: only a line of their own is wrapped. */
export const shownOpening = ({ kind, text }: OpeningWords): string =>
	kind === "line" ? `You wrote: “${text}”` : text;
