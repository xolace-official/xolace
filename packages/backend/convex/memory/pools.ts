import { Workpool } from "@convex-dev/workpool";
import { components } from "../_generated/api";

const MEMORY_PARALLELISM = 2;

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
