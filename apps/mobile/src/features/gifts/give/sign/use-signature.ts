import { api } from "@xolace/backend/api";
import type { Id } from "@xolace/backend/dataModel";
import {
	ERROR_CODES,
	type GiftSignature,
	giftSignatureOf,
	isSigned,
} from "@xolace/backend/shared";
import { useAction, useMutation } from "convex/react";
import { useState } from "react";
import { toast } from "@/components/shared/toast";
import { convexErrorCode } from "@/lib/convex-error-code";
import { GIFTS_COPY } from "../../copy";
import { signView } from "../give-model";

const C = GIFTS_COPY.give.sign;

/** Whether a size may go to the store sheet, and the signature to sign its gift with. */
type Checked = { ok: true; signature?: GiftSignature } | { ok: false };

/**
 * The name and note a giver signs their next gift with (#1026): checked by
 * the server's letters check before the store sheet opens, then signed onto
 * the gift once it's recorded. A refusal shows its line until either field
 * is edited; one that read as a crisis opens the care sheet.
 */
export function useSignature(
	/** A purchase under way or its gift waiting to be signed: the fields hold still. */
	purchasing: boolean
) {
	const check = useAction(api.gifts.sign.check);
	const signGift = useMutation(api.gifts.sign.sign);
	const [name, setName] = useState("");
	const [note, setNote] = useState("");
	const [refusal, setRefusal] = useState<string | null>(null);
	const [care, setCare] = useState(false);
	/** The size whose name and note are being checked. */
	const [checking, setChecking] = useState<string | null>(null);
	const [signing, setSigning] = useState(false);

	async function checked(productId: string): Promise<Checked> {
		// The fields hold no more than the limits, so this is never undefined.
		const signature = giftSignatureOf({ name, note }) ?? {};
		if (!isSigned(signature)) {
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

	/**
	 * Signs the gift just recorded, once. Signed, the fields clear for the
	 * next gift; not, they keep the words and the giver is told. The gift
	 * itself is fine unsigned, and its code and link still show.
	 */
	async function sign(giftId: Id<"gifts">, signature: GiftSignature) {
		setSigning(true);
		const outcome = await signGift({ giftId, ...signature })
			.catch(() => "failed" as const)
			.finally(() => setSigning(false));
		if (outcome === "signed" || outcome === "already_signed") {
			// Only the words just signed: never a newer draft.
			setName((typed) =>
				typed.trim() === (signature.name ?? "") ? "" : typed
			);
			setNote((typed) =>
				typed.trim() === (signature.note ?? "") ? "" : typed
			);
		} else {
			toast(C.notSigned, { description: C.notSignedHint });
		}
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
		/** Settles once the gift is signed or the giver was told it wasn't; never rejects. */
		sign: (giftId: Id<"gifts">, signature: GiftSignature) =>
			// `sign` settles every outcome itself.
			sign(giftId, signature).catch(() => undefined),
		/** The last gift's signing is in flight. */
		signing,
		view: signView({
			locked: purchasing || checking !== null || signing,
			name,
			note,
			refusal,
		}),
	};
}
