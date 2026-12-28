import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { useRouter } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { useConnected } from "@/lib/connection/use-connection";
import { useKeyboardShown } from "@/lib/keyboard/use-keyboard-shown";
import type { ActsOn } from "../acts/acts";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import type { Thread } from "../chat-model";
import { unsentWords } from "../outbox/drafts";
import { draftIn } from "../outbox/unsent";
import { ratingHref } from "../paths";
import { useInFront } from "../use-in-front";
import { comesTo, isHeld } from "./report-hold";
import { useMyRating } from "./use-my-rating";

/** What opens over a chat without taking the screen from it, as far as the phone tells. */
type Over = "alert" | "message menu" | "name menu";
/** Keeps the rating sheet from rising by itself, while one of them is open over the chat. */
export type HoldRating = (over: Over, isOpen: boolean) => void;

/** Time to read that the chat rests or has ended, before anything comes over it. */
const AFTER_MS = 1200;

/**
 * Raises the rating sheet over a chat by itself, once for the chat on any phone: as it rests or
 * ends, or the next time they are in it. The server says when (`ratings.mine`), and never does soon
 * after a crisis card. It waits for whatever else is over the chat, and for the check of what they
 * sent last (`sending`), which may bring a card. It leaves someone who was writing as it stopped
 * alone until they come back. `rates`: what the chat's menu offers.
 */
export function useRises(
	thread: Thread | null | undefined,
	{ covered, live, sending }: Record<"covered" | "live" | "sending", boolean>
) {
	const router = useRouter();
	const mine = useChatGeneration();
	const connected = useConnected();
	const inFront = useInFront();
	const writing = useKeyboardShown();
	const tell = useMutation(api.xolacers.ratings.asked);
	const [over, setOver] = useState<readonly Over[]>([]);
	const hold: HoldRating = (one, isOpen) =>
		setOver((all) => {
			if (all.includes(one) === isOpen) {
				return all;
			}
			return isOpen ? [...all, one] : all.filter((other) => other !== one);
		});
	const id = thread?.conversationId;
	const rating = useMyRating(
		live && thread?.role === "seeker" ? id : undefined
	);
	/** They could write in it since they came. */
	const wasOpen = useRef<boolean>(false);
	const open = thread?.status === "open";
	// biome-ignore lint/plugin/no-unreasoned-effect: remembers that the chat was open under them, for the timer below.
	useEffect(() => {
		if (open) {
			wasOpen.current = true;
		}
	}, [open]);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the report sheet, which outlives neither, how long this visit lasts.
	useEffect(() => (id ? comesTo(id) : undefined), [id]);
	const risen = useRef(false);
	const rises =
		rating?.rises === true &&
		connected &&
		inFront &&
		over.length === 0 &&
		!(covered || sending || writing);
	// biome-ignore lint/plugin/no-unreasoned-effect: opens the native sheet a moment after the chat stops, unless something else has come up by then.
	useEffect(() => {
		if (!(rises && id)) {
			return;
		}
		const timer = setTimeout(() => {
			const clerkUserId = ownerOf(mine);
			const interrupted = wasOpen.current && unsentWords(draftIn(id)) !== "";
			if (!clerkUserId || interrupted || risen.current || isHeld(id)) {
				return;
			}
			risen.current = true;
			// Untold, it rises once more, on another visit.
			tell({ clerkUserId, conversationId: id }).catch(() => undefined);
			router.push(ratingHref(id, "itself"));
		}, AFTER_MS);
		return () => clearTimeout(timer);
	}, [id, mine, rises, router, tell]);
	return { hold, rates: rating ? ratesOf(rating) : undefined };
}

const ratesOf = ({ rating }: { rating?: number }): ActsOn["rates"] =>
	rating === undefined ? "rate" : "change_rating";
