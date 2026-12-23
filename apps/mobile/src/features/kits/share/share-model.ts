import type { api } from "@xolace/backend/api";
import { KIT_LIMITS } from "@xolace/backend/shared";
import type { FunctionReturnType } from "convex/server";
import { KIT_PAGE } from "../copy";
import { KIT_SUBMIT } from "../submit/copy";
import { KIT_SHARE } from "./copy";

type LinkResult = FunctionReturnType<typeof api.kits.share.link>;
/** What the maker is still to give or hear before the link goes out. */
export type ShareAsk = Extract<LinkResult, { code: "ask" }>["ask"];
export type ShareRefusal = Exclude<
	Extract<LinkResult, { ok: false }>["code"],
	"ask" | "crisis"
>;

export type FixRefusal = Exclude<
	Extract<
		FunctionReturnType<typeof api.kits.linkFix.send>,
		{ ok: false }
	>["code"],
	"ask" | "crisis"
>;

const UNREAD = "unread";

/** An ask as the sheet's route carries it. */
export const askParams = ({ firstName, flagged, piece }: ShareAsk) => ({
	flagged: flagged === null ? UNREAD : String(flagged),
	name: firstName ? "1" : "0",
	piece: piece ? "1" : "0",
});

/** The ask from its route; one it can't read counts as words not looked over. */
export function askFrom(params: {
	flagged?: string;
	name?: string;
	piece?: string;
}): ShareAsk {
	const flagged = Number.parseInt(params.flagged ?? UNREAD, 10);
	return {
		firstName: params.name === "1",
		flagged: Number.isNaN(flagged) ? null : flagged,
		piece: params.piece === "1",
	};
}

export const nameReady = (ask: ShareAsk, firstName: string): boolean =>
	!ask.firstName ||
	(firstName.trim() !== "" &&
		firstName.trim().length <= KIT_LIMITS.firstNameMaxChars);

/** What a refusal says; never which words, or why a kit is closed. */
export const refusalLine = (code: ShareRefusal): string => {
	switch (code) {
		case "content":
			return KIT_SHARE.content;
		case "invalid_name":
			return KIT_SHARE.invalidName;
		case "unavailable":
			return KIT_SHARE.unavailable;
		default:
			return KIT_PAGE.closed;
	}
};

/** The same for a delisted kit's fix, sent to the team for its link (#1247). */
export const fixRefusalLine = (code: FixRefusal): string => {
	switch (code) {
		case "content_unavailable":
		case "one_waiting":
			return KIT_SUBMIT.blocked[code].body;
		case "too_many":
			return KIT_SUBMIT.say.too_many;
		default:
			return refusalLine(code);
	}
};
