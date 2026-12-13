import { Workpool } from "@convex-dev/workpool";
import { components } from "../_generated/api";

/**
 * Memory work runs a few at a time: it is background work that no one waits
 * on, and each run is a model call.
 */
const MEMORY_PARALLELISM = 2;

/**
 * The dedicated low-priority memory pool (#1078, spec #1073): memory item
 * extraction runs here, apart from every pool a user waits on, so a burst of
 * finished sessions never slows a mirror or an outreach send. A failed run is
 * retried with backoff; extraction is safe to run again.
 */
/**
 * How a failed run is tried again: 5 s, 15 s, 45 s, then 135 s. No one waits
 * on this work, and the pool's own default gives up within 4 s, sooner than a
 * busy model recovers.
 */
export const MEMORY_RETRY = {
	base: 3,
	initialBackoffMs: 5000,
	maxAttempts: 5,
} as const;

export const memoryPool = new Workpool(components.memoryWork, {
	defaultRetryBehavior: MEMORY_RETRY,
	maxParallelism: MEMORY_PARALLELISM,
	retryActionsByDefault: true,
});
