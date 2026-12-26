import { getClerkInstance, useClerk } from "@clerk/expo";
import { useEffect, useState } from "react";
import { useOnUpdateHelp } from "@/features/app-update/use-update-help";
import { useOnCantReachHelp } from "@/features/launch/use-cant-reach-help";
import { useCantReachXolace } from "@/lib/connection/use-connection";
import { clerkRetryDelay } from "./clerk-retry";

const ANSWER_LIMIT_MS = 10_000;

/**
 * Whether Clerk's server is there to load from. Not asked of `/v1/environment`, which a cache in
 * front of it can answer while it is down. As nobody: no cookie goes out, or stays on the phone.
 * No answer in time is a no: Android puts no limit of its own on a request, and the next question
 * waits for this one.
 */
async function clerkAnswers(): Promise<boolean> {
	const controller = new AbortController();
	const limit = setTimeout(() => controller.abort(), ANSWER_LIMIT_MS);
	try {
		const { frontendApi } = getClerkInstance();
		const { ok } = await fetch(
			`https://${frontendApi}/v1/client?_is_native=1`,
			{ credentials: "omit", signal: controller.signal }
		);
		return ok;
	} catch {
		return false;
	} finally {
		clearTimeout(limit);
	}
}

/**
 * Asks for Clerk to be loaded again (`onRetry` remounts `ClerkProvider`) when its launch load
 * failed and Xolace can be reached again. Without it, an offline cold start stays on the launch
 * gate after the connection returns: Clerk's React wrapper keeps "error" for good, so Convex
 * never gets a token. Renders nothing.
 *
 * A retry mounts the whole app anew, saved chats and their lock included, so after the first one
 * failed it only asks whether Clerk's server answers, and loads once it does.
 */
export function ClerkLoadRetry({
	onRetry,
	retries,
}: {
	onRetry: () => void;
	retries: number;
}) {
	const failed = useClerk().status === "error";
	const cantReachXolace = useCantReachXolace();
	const readingHelp = useOnCantReachHelp();
	const readingUpdateHelp = useOnUpdateHelp();
	const [asked, setAsked] = useState(0);
	const delay = clerkRetryDelay({
		cantReachXolace,
		failed,
		readingHelp,
		readingUpdateHelp,
		retries: retries + asked,
	});
	// biome-ignore lint/correctness/useExhaustiveDependencies: asked is a trigger: the delay stops growing at its longest, and the next question is due all the same.
	// biome-ignore lint/plugin/no-unreasoned-effect: the Clerk load retry timer.
	useEffect(() => {
		if (delay === null) {
			return;
		}
		let cancelled = false;
		const id = setTimeout(async () => {
			const loads = retries === 0 || (await clerkAnswers());
			if (cancelled) {
				return;
			}
			if (loads) {
				onRetry();
			} else {
				setAsked((n) => n + 1);
			}
		}, delay);
		return () => {
			cancelled = true;
			clearTimeout(id);
		};
	}, [asked, delay, onRetry, retries]);
	return null;
}
