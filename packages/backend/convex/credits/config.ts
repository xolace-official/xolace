/**
 * Credit prices and allotments (#965, ADR 0006/0007): the one place they
 * live, so changing one is a backend release, not an app release.
 * 1 credit = 1 talk second at today's price.
 */

/** Talk: 60 credits a minute, charged per second. */
export const TALK_CREDITS_PER_MINUTE = 60;

/** What a free user's allotted credits refill to each local month (5 talk minutes). */
export const FREE_ALLOTMENT = 300;

/** What a Plus user's allotted credits refill to each local month (40 talk minutes). */
export const PLUS_ALLOTMENT = 2400;

/** @public #967: fewer credits than this and a talk can't start (2 talk minutes). */
export const TALK_MIN_TO_START = 120;

/** @public #967: a talk shorter than this costs nothing. */
export const TALK_FREE_UNDER_S = 10;

/** @public #968: store product id → the credits its pack grants. Empty until the packs exist. */
export const CREDIT_PACKS: Readonly<Record<string, number>> = {};
