import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { randomUUID } from "expo-crypto";
import { router, useNavigation } from "expo-router";
import { useState } from "react";
import { Keyboard } from "react-native";
import { toast } from "@/components/shared/toast";
import { forLine } from "@/components/support-kit/support-kit-model";
import { playAffirmativePress, playSoftPress } from "@/lib/haptics";
import { askForKitPiece } from "@/lib/piece-for-kit";
import { useSingleFlight } from "@/lib/use-single-flight";
import { useShareKit } from "../share/use-share-kit";
import { MAKE_KIT } from "./copy";
import type { Addable } from "./item/addable";
import type { MakeKitScreenData, MakeKitState } from "./make-data";
import {
	addItem,
	BLANK_KIT,
	lineToCheck,
	type MakeItem,
	type MakeKit,
	type MakeStep,
	nextStep,
	saveArgs,
	toggleItem,
	toggleNeed,
} from "./make-model";
import { contentItem, openingItem, ownItem } from "./new-items";
import { type DraftPhase, type MakeWay, useDraft } from "./use-draft";
import { editItem, keepMine, takeSuggestion } from "./wording";

type Saved = Extract<
	FunctionReturnType<typeof api.kits.make.save>,
	{ ok: true }
>;

function stateOf(
	phase: DraftPhase,
	kit: MakeKit | null,
	saved: Saved | null,
	making: Pick<
		Extract<MakeKitState, { phase: "making" }>,
		"needs" | "saving" | "walking"
	>
): MakeKitState {
	if (saved && kit) {
		return { kit, offerShare: saved.offerShare, phase: "saved" };
	}
	if (phase === "making") {
		return kit ? { ...making, kit, phase } : { phase: "failed" };
	}
	return phase === "starting"
		? { kit: kit ?? BLANK_KIT, needs: making.needs, phase }
		: { phase };
}

/** Why it didn't save: a remix can't be saved once its original is gone. */
const refusal = (
	code: Exclude<FunctionReturnType<typeof api.kits.make.save>, Saved>["code"],
	from: MakeWay["from"]
): string =>
	code === "closed" && from === "remix"
		? MAKE_KIT.closedRemix
		: MAKE_KIT.save[code];

/** The maker's place in the signed-in stack. */
const ROUTE = "kits/make";

const openStep = (step: MakeStep) =>
	router.push({ params: { step }, pathname: "/kits/make/step" });

/**
 * Making a kit (#1191) from their own tools, from scratch or from a kit they
 * have (#1239): holds what the maker does to Xolace's draft (`useDraft`) and
 * saves it. Nothing is kept before Save, so leaving drops the draft. The
 * server sends `kit_made`.
 */
export function useMakeKit(openedAs: MakeWay): MakeKitScreenData {
	// As it opened: going back to the overview (`dismissTo`) drops the route's params.
	const [way] = useState(openedAs);
	const { from, prompted, remixOfKitId } = way;
	const { ask, care, kit, phase, setCare, setKit } = useDraft(way);
	const checkLine = useAction(api.kits.care.check);
	const saveKit = useMutation(api.kits.make.save);
	const needs = useQuery(api.kits.make.needs);
	/** Names this kit to the composer, which keeps its piece's words under it. */
	const [pieceKey] = useState(randomUUID);
	const [saved, setSaved] = useState<Saved | null>(null);
	const [walking, setWalking] = useState(false);
	const saving = useSingleFlight();
	const share = useShareKit(saved ? { kitId: saved.kitId } : null, true);
	const navigation = useNavigation();

	const change = (to: (kit: MakeKit) => MakeKit) =>
		setKit((now) => (now ? to(now) : now));

	/** Null from the model means the kit is full, which it says. */
	const changeUnlessFull = (to: (kit: MakeKit) => MakeKit | null): boolean => {
		const next = kit && to(kit);
		if (!next) {
			toast(MAKE_KIT.full, { variant: "warning" });
			return false;
		}
		setKit(next);
		return true;
	};

	const add = (item: Omit<MakeItem, "key" | "picked">) =>
		changeUnlessFull((now) => addItem(now, { ...item, key: randomUUID() }));

	const pickToAdd = (what: Addable) => {
		if (what === "own") {
			router.push("/kits/make/item");
		} else if (what === "vent" || what === "reflection") {
			add(openingItem(what));
		} else {
			router.push({ params: { kind: what }, pathname: "/kits/make/content" });
		}
	};

	const stillOpen = () =>
		navigation.getState()?.routes.some((route) => route.name === ROUTE);

	/** Nothing is saved from a line that reads as a crisis; their words stay. */
	const readsAsCrisis = async (made: MakeKit) =>
		lineToCheck(made) && (await checkLine({ forWhen: made.forWhen })).crisis;

	const save = () =>
		saving.run(async () => {
			if (!kit) {
				return;
			}
			try {
				if (await readsAsCrisis(kit)) {
					Keyboard.dismiss();
					setCare(true);
					return;
				}
				const result = await saveKit(
					saveArgs(kit, { now: Date.now(), prompted, remixOfKitId })
				);
				if (!result.ok) {
					toast(refusal(result.code, from), { variant: "warning" });
					return;
				}
				// Gone back mid-save: the kit is in Your kits, and going to the maker
				// would open a new one. Not isFocused: the badge moment may be on top.
				if (!stillOpen()) {
					return;
				}
				setSaved(result);
				playAffirmativePress();
				router.dismissTo("/kits/make");
			} catch (error) {
				captureException(error);
				toast(MAKE_KIT.save.failed, { variant: "danger" });
			}
		});

	return {
		actions: {
			add: pickToAdd,
			addContent: (kind, content) => {
				add(contentItem(kind, content));
				router.back();
			},
			askForPicks: () => {
				ask();
			},
			closeCare: () => setCare(false),
			done: () => router.dismissTo("/kits"),
			editItem: (key) =>
				router.push({ params: { key }, pathname: "/kits/make/item" }),
			keepMine: (key) => change((now) => keepMine(now, key)),
			leaveSheet: () => router.back(),
			leaveStep: (step) => {
				const next = walking ? nextStep(step) : null;
				if (next) {
					openStep(next);
				} else {
					router.dismissTo("/kits/make");
				}
			},
			makePiece: () => {
				askForKitPiece(
					pieceKey,
					kit?.forWhen.trim() ? forLine(kit.forWhen) : ""
				);
				// The sheet goes first: the composer opens over the maker, not under it.
				router.back();
				router.push({ params: { kit: pieceKey }, pathname: "/pieces/compose" });
			},
			openStep: (step) => {
				setWalking(false);
				openStep(step);
			},
			retry: () => {
				ask();
			},
			save: () => {
				save();
			},
			setCover: (coverKey) => change((now) => ({ ...now, coverKey })),
			setForWhen: (forWhen) => change((now) => ({ ...now, forWhen })),
			setName: (name) => change((now) => ({ ...now, name })),
			takeXolaces: (key) => change((now) => takeSuggestion(now, key)),
			toggleItem: (key) => {
				playSoftPress();
				changeUnlessFull((now) => toggleItem(now, key));
			},
			toggleNeed: (slug) => change((now) => toggleNeed(now, slug)),
			viewKit: () => {
				if (saved) {
					router.dismissTo("/kits");
					router.push({
						params: { from: "installed", kitId: saved.kitId },
						pathname: "/kits/[kitId]",
					});
				}
			},
			walk: () => {
				setWalking(true);
				openStep("when");
			},
			writeItem: (words, key) => {
				if (key) {
					change((now) => editItem(now, key, words));
				} else if (!add(ownItem(words))) {
					return;
				}
				router.back();
			},
		},
		care,
		from,
		share,
		state: stateOf(phase, kit, saved, {
			needs,
			saving: saving.busy,
			walking,
		}),
	};
}
