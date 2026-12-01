/**
 * Credit prices and allotments (#965, ADR 0006/0007): the one place they
 * live, so changing one is a backend release, not an app release.
 * 1 credit = 1 talk second at today's price.
 */
import { TALK_MIN_TO_START as SHARED_MIN_TO_START } from "../lib/shared";

/** Talk: 60 credits a minute, charged per second. */
export const TALK_CREDITS_PER_MINUTE = 60;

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

/** @public #968: store product id → the credits its pack grants. Empty until the packs exist. */
export const CREDIT_PACKS: Readonly<Record<string, number>> = {};
