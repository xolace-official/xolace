/**
 * Credit prices and allotments (#965, ADR 0006/0007): the one place they
 * live, so changing one is a backend release, not an app release.
 * 1 credit = 1 talk second at today's price.
 */
import {
	TALK_MIN_TO_START as SHARED_MIN_TO_START,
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

/** A call shorter than this many connected seconds costs nothing. */
export const TALK_FREE_UNDER_S = 10;

/**
 * The credit pack catalogue (#968): store product id → the credits its pack
 * grants. A product id names its credit count, never its price: prices live
 * in the stores. A product not listed here is never granted.
 */
export const CREDIT_PACKS: Readonly<Record<string, number>> = {
	xolace_credits_240: 240, // 4 talk minutes
	xolace_credits_1200: 1200, // 20 talk minutes
	xolace_credits_3600: 3600, // 60 talk minutes
};
