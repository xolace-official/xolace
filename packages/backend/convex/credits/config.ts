/**
 * Credit prices and allotments (#965, ADR 0006/0007): the one place they
 * live, so changing one is a backend release, not an app release.
 * 1 credit = 1 talk second at today's price.
 */
import {
	TALK_MIN_TO_START as SHARED_MIN_TO_START,
	CREDIT_PACKS as SHARED_PACKS,
	TALK_CREDITS_PER_MINUTE as SHARED_PER_MINUTE,
} from "../lib/shared";

/** Talk: 60 credits a minute, charged per second. Lives in `lib/shared` so clients agree. */
export const TALK_CREDITS_PER_MINUTE = SHARED_PER_MINUTE;

/** What a free user's allotted credits refill to each local month (5 talk minutes). */
export const FREE_ALLOTMENT = 300;

/** What a Plus user's allotted credits refill to each local month (30 talk minutes; 40 once
 * annual Plus is priced above $49.99, so the heaviest annual user keeps a
 * margin at about $0.10 a talk minute). */
export const PLUS_ALLOTMENT = 1800;

/**
 * @public Fewer credits than this and a talk or "Say more" can't start (2 talk
 * minutes). Lives in `lib/shared` so clients agree (#967); kept here by name.
 */
export const TALK_MIN_TO_START = SHARED_MIN_TO_START;

/**
 * What a talk costs Xolace, about (#971, ADR 0007): the voice provider per
 * talk minute, plus the model and setup per talk. Admin's usage view
 * estimates cost with these; nothing charges a user by them.
 */
export const TALK_COST_PER_MINUTE_USD = 0.1;
export const TALK_COST_PER_TALK_USD = 0.05;

/**
 * What a piece costs Xolace, about (#982, #1004): ElevenLabs per requested
 * minute, whatever length came back. Admin's piece usage estimates cost
 * with it; nothing charges a maker by it.
 */
export const PIECE_COST_PER_MINUTE_USD = 0.15;

/** A call shorter than this many connected seconds costs nothing. */
export const TALK_FREE_UNDER_S = 10;

/** The credit pack catalogue (#968). Lives in `lib/shared` so the app offers only these. */
export const CREDIT_PACKS = SHARED_PACKS;

/** A catalogue pack's credits, or undefined for any other product. */
export const packCredits = (productId: string): number | undefined =>
	Object.hasOwn(CREDIT_PACKS, productId) ? CREDIT_PACKS[productId] : undefined;
