import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import { ERROR_CODES, giftSignatureOf } from "@xolace/backend/shared";
import { useAction, useMutation } from "convex/react";
import { useState } from "react";
import { convexErrorCode } from "@/lib/convex-error-code";
import { GIFTS_COPY } from "../../copy";
import type { Signature } from "../gift-purchase-model";
import { signView } from "../give-model";

const C = GIFTS_COPY.give.sign;

/** Whether a size may go to the store sheet, and the signature to sign its gift with. */
type Checked = { ok: true; signature?: Signature } | { ok: false };

/**
 * The name and note a giver signs their next gift with (#1026): checked by
 * the server's letters check before the store sheet opens, then signed onto
 * the gift once it's recorded. A refusal shows its line until either field
 * is edited; one that read as a crisis opens the care sheet.
 */
export function useSignature() {
	const check = useAction(api.gifts.sign.check);
	const signGift = useMutation(api.gifts.sign.sign);
	const [name, setName] = useState("");
	const [note, setNote] = useState("");
	const [refusal, setRefusal] = useState<string | null>(null);
	const [care, setCare] = useState(false);
	/** The size whose name and note are being checked. */
	const [checking, setChecking] = useState<string | null>(null);

	async function checked(productId: string): Promise<Checked> {
		// The fields hold no more than the limits, so this is never undefined.
		const signature = giftSignatureOf({ name, note }) ?? {};
		if (!(signature.name || signature.note)) {
			return { ok: true };
		}
		setChecking(productId);
		try {
			const answer = await check(signature);
			if (!answer.ok) {
				setRefusal(answer.line);
				setCare(answer.reason === "risk");
				return { ok: false };
			}
			setRefusal(null);
			return { ok: true, signature };
		} catch (error) {
			setRefusal(
				convexErrorCode(error) === ERROR_CODES.rateLimited
					? C.rateLimited
					: C.failed
			);
			return { ok: false };
		} finally {
			setChecking(null);
		}
	}

	/** Signs the gift just recorded, once, and clears the fields for the next. */
	function sign(giftId: string, signature: Signature) {
		setName("");
		setNote("");
		signGift({ giftId: giftId as Id<"gifts">, ...signature }).catch(() => {
			// Unsigned is a valid gift; the code and link still go out.
		});
	}

	return {
		actions: {
			closeCare: () => setCare(false),
			setName: (typed: string) => {
				setName(typed);
				setRefusal(null);
			},
			setNote: (typed: string) => {
				setNote(typed);
				setRefusal(null);
			},
		},
		care,
		checked,
		checking,
		sign,
		view: signView({ name, note, refusal }),
	};
}
