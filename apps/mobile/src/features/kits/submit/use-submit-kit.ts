import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useAction, useMutation } from "convex/react";
import { ConvexError } from "convex/values";
import { router } from "expo-router";
import { useIsFocused } from "expo-router/react-navigation";
import { useEffect, useEffectEvent, useState } from "react";
import { Keyboard } from "react-native";
import { toast } from "@/components/shared/toast";
import { askAge } from "@/lib/age-ask";
import { playAffirmativePress, playSoftPress } from "@/lib/haptics";
import { useSingleFlight } from "@/lib/use-single-flight";
import { versionArgs } from "../make/edit-kit";
import { useHere } from "../use-here";
import { CONSENT_VERSION, KIT_SUBMIT } from "./copy";
import { rewrite, type ShelfKit, shelfKit, takeXolaces } from "./shelf-words";
import type { SubmitScreenData } from "./submit-data";
import { type Consents, submitRefusal, whatsLeft } from "./submit-model";
import { type OpenKit, useKitToSubmit } from "./use-kit-to-submit";

const NONE: Consents = { everyone: false, health: false, licence: false };

const AGE_NEEDED = new ConvexError({ code: "age_required" });

/**
 * Putting a kit on the shelf (#1244). What they change here is saved to the kit
 * as they send it, so the version that goes to review is the one they saw. The
 * server checks everything again, and sends `kit_submitted`.
 */
export function useSubmitKit(kitId: string): SubmitScreenData {
	const { load, open, read, setRead } = useKitToSubmit(kitId);
	const submit = useAction(api.kits.review.submit);
	const saveVersion = useMutation(api.kits.make.saveVersion);
	const sending = useSingleFlight();
	const here = useHere();
	const focused = useIsFocused();
	const [care, setCare] = useState(false);
	const [consents, setConsents] = useState(NONE);
	/** Null until they touch it: what they gave last time shows till then. */
	const [saidName, setSaidName] = useState<string | null>(null);
	const [saidCampus, setSaidCampus] = useState<{ to: string | null } | null>(
		null
	);

	const start = read.phase === "ready" ? read.start : null;
	const firstName = saidName ?? start?.credit?.firstName ?? "";
	const campus = saidCampus ? saidCampus.to : (start?.credit?.campus ?? null);

	// Back from the date of birth, or from changing the kit: it may go now.
	const arrive = useEffectEvent(() => {
		if (read.phase === "loading" || read.phase === "blocked") {
			load();
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: reads the kit from Convex once the screen is in front, and again on coming back to one that couldn't go; its words are read by an action, which has no subscription.
	useEffect(() => {
		if (focused) {
			arrive();
		}
	}, [focused]);

	/** Says nothing over another screen once they've left. */
	const say = (words: string, variant: "danger" | "warning" = "warning") =>
		here.current && toast(words, { variant });

	const change = (to: (shelf: ShelfKit) => ShelfKit) =>
		setRead((now) =>
			now.phase === "ready" ? { ...now, shelf: to(now.shelf) } : now
		);

	/** Their changes as the kit's next version, read back as it was saved. */
	const saved = async (now: OpenKit): Promise<OpenKit | null> => {
		if (now.shelf.kit === now.savedKit) {
			return now;
		}
		const result = await saveVersion(versionArgs(now.shelf.kit, kitId));
		if (!result.ok) {
			const { code } = result;
			const known =
				code === "changed" || code === "full" || code === "too_many";
			say(KIT_SUBMIT.say[known ? code : "save"]);
			if (code === "changed") {
				load();
			}
			return null;
		}
		const next = await open();
		setRead(next);
		return next.phase === "ready" ? next : null;
	};

	const sendIt = async (now: OpenKit) => {
		const kit = await saved(now);
		if (!kit) {
			return;
		}
		const result = await submit({
			consents,
			consentVersion: CONSENT_VERSION,
			credit: { firstName, ...(campus ? { campus } : {}) },
			kitId,
			versionId: kit.start.versionId,
		});
		if (result.ok) {
			// Left meanwhile: the kit's page says it's in review.
			if (here.current) {
				toast(KIT_SUBMIT.sent, { haptic: playAffirmativePress });
				router.back();
			}
			return;
		}
		if (result.code === "crisis") {
			Keyboard.dismiss();
			setCare(true);
			return;
		}
		if (result.code === "kept_wording") {
			const shelf = shelfKit(kit.shelf.kit, result.wording);
			setRead({ ...kit, savedKit: shelf.kit, shelf });
			say(KIT_SUBMIT.say.kept_wording);
			return;
		}
		const refusal = submitRefusal(result.code);
		if ("blocked" in refusal) {
			setRead({
				creditHelps: kit.start.creditHelps,
				phase: "blocked",
				why: refusal.blocked,
			});
			return;
		}
		say(refusal.say);
		if (result.code === "changed") {
			load();
		}
	};

	const send = () => {
		if (read.phase === "ready") {
			sending.run(async () => {
				try {
					await sendIt(read);
				} catch (error) {
					captureException(error);
					say(KIT_SUBMIT.failed, "danger");
				}
			});
		}
	};

	return {
		actions: {
			addBirthDate: () =>
				askAge({
					error: AGE_NEEDED,
					retry: () => load(),
					surface: "kit_submission",
				}),
			appeal: () =>
				router.push({ params: { kitId }, pathname: "/kits/appeal" }),
			changeCredit: () => {
				setRead({ phase: "loading" });
				load(true);
			},
			closeCare: () => setCare(false),
			editKit: () =>
				router.push({
					params: { from: "edit", kitId },
					pathname: "/kits/make",
				}),
			retry: () => {
				setRead({ phase: "loading" });
				load();
			},
			rewrite: (key, words) => change((shelf) => rewrite(shelf, key, words)),
			send,
			setCampus: (to) => setSaidCampus({ to }),
			setFirstName: setSaidName,
			takeXolaces: (key) => change((shelf) => takeXolaces(shelf, key)),
			toggleConsent: (one) => {
				playSoftPress();
				setConsents((now) => ({ ...now, [one]: !now[one] }));
			},
		},
		care,
		state:
			read.phase === "ready"
				? {
						campus,
						consents,
						firstName,
						left: whatsLeft({
							consents,
							firstName,
							looking: read.looking,
							shelf: read.shelf,
						}),
						phase: "ready",
						sending: sending.busy,
						shelf: read.shelf,
						start: read.start,
						unread: read.unread,
					}
				: read,
	};
}
