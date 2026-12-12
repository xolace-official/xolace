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
export const memoryPool = new Workpool(components.memoryWork, {
	maxParallelism: MEMORY_PARALLELISM,
	retryActionsByDefault: true,
});
