import {
	TALK_MIN_TO_START as SHARED_MIN_TO_START,
	CREDIT_PACKS as SHARED_PACKS,
	TALK_CREDITS_PER_MINUTE as SHARED_PER_MINUTE,
} from "../lib/shared";

export const TALK_CREDITS_PER_MINUTE = SHARED_PER_MINUTE;

export const FREE_ALLOTMENT = 300;

export const PLUS_ALLOTMENT = 1800;

export const TALK_MIN_TO_START = SHARED_MIN_TO_START;

export const TALK_COST_PER_MINUTE_USD = 0.1;
export const TALK_COST_PER_TALK_USD = 0.05;

export const PIECE_COST_PER_MINUTE_USD = 0.15;

export const TALK_FREE_UNDER_S = 10;

export const CREDIT_PACKS = SHARED_PACKS;

export const packCredits = (productId: string): number | undefined =>
	Object.hasOwn(CREDIT_PACKS, productId) ? CREDIT_PACKS[productId] : undefined;
