import { api } from "@xolace/backend/convex/_generated/api";
import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import { toast } from "@/components/shared/toast";
import { useOffline } from "@/lib/connection/use-connection";
import { playAffirmativePress, playErrorNotice } from "@/lib/haptics";
import type { WaitingCard } from "./coming-back-model";
import { CHECK_IN } from "./copy";
import { dayInWords, type EventMove, moveOf } from "./event-move-model";

type Anchor = NonNullable<WaitingCard["anchor"]>;

/** What It got moved adds to the check-in (#1111). */
export type MoveState = EventMove & { open: boolean; saving: boolean };

/**
 * It got moved: the day picker's state, and the move. A card is a snapshot
 * (the episode's, a link's params), so the anchor the server returns is laid
 * over it here, and the question asks it at once; `onMoved` hands it on,
 * with the card it was made on. A move the server won't make (the event
 * forgotten or refused) takes the offer away.
 */
export function useEventMove(
	card: WaitingCard | null,
	onMoved: (cardId: WaitingCard["_id"], anchor: Anchor) => void
) {
	const moveEvent = useMutation(api.followUps.eventMove.moveEvent);
	const offline = useOffline();
	const [over, setOver] = useState<{
		cardId: string;
		anchor: Anchor | null;
	} | null>(null);
	const [open, setOpen] = useState(false);
	const [saving, setSaving] = useState(false);

	const mine = card && over?.cardId === card._id ? over : null;
	// The move's anchor stands in only until the card's own catches up with
	// it: from then on the server's wins, so a forget or memory off since
	// falls back to the mirror.
	const caughtUp = Boolean(
		mine?.anchor &&
			card?.anchor &&
			card.anchor.date === mine.anchor.date &&
			card.anchor.question === mine.anchor.question
	);
	useEffect(() => {
		if (caughtUp) {
			setOver(null);
		}
	}, [caughtUp]);
	const shown =
		card && mine?.anchor && !caughtUp ? { ...card, anchor: mine.anchor } : card;
	const offer = mine && !mine.anchor ? null : moveOf(shown, new Date());

	const move = async (day: string) => {
		if (!(card && offer) || saving) {
			return;
		}
		if (day === offer.current) {
			setOpen(false);
			return;
		}
		if (offline) {
			playErrorNotice();
			toast(CHECK_IN.move.offline);
			return;
		}
		setSaving(true);
		const result = await moveEvent({ cardId: card._id, date: day }).catch(
			() => null
		);
		setSaving(false);
		if (!result) {
			playErrorNotice();
			toast(CHECK_IN.move.failed);
			return;
		}
		setOpen(false);
		if (result.outcome === "moved") {
			setOver({ anchor: result.anchor, cardId: card._id });
			onMoved(card._id, result.anchor);
			playAffirmativePress();
			toast(CHECK_IN.move.moved(dayInWords(day)));
		} else if (result.outcome !== "unchanged") {
			setOver({ anchor: null, cardId: card._id });
			toast(
				result.outcome === "gone" ? CHECK_IN.move.gone : CHECK_IN.move.refused
			);
		}
	};

	return {
		actions: {
			// Always: a native sheet dismissed by a swipe while saving is gone,
			// and only `open` going false lets Change the day present it again.
			// A save still going lands as it would (its toast, the anchor).
			closeMove: () => setOpen(false),
			move: (day: string) => {
				move(day).catch(() => undefined);
			},
			openMove: () => setOpen(true),
		},
		card: shown,
		move: offer ? { ...offer, open, saving } : null,
	};
}
