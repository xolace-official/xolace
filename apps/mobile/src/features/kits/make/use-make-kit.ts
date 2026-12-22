import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { randomUUID } from "expo-crypto";
import { router, useNavigation } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/shared/toast";
import { forLine } from "@/components/support-kit/support-kit-model";
import { playAffirmativePress, playSoftPress } from "@/lib/haptics";
import { askForKitPiece } from "@/lib/piece-for-kit";
import { useSingleFlight } from "@/lib/use-single-flight";
import { MAKE_KIT } from "./copy";
import type { Addable } from "./item/addable";
import type { MakeKitScreenData, MakeKitState } from "./make-data";
import {
	addItem,
	BLANK_KIT,
	kitFromDraft,
	type MadeFrom,
	type MakeItem,
	type MakeKit,
	type MakeStep,
	nextStep,
	saveArgs,
	toggleItem,
	toggleNeed,
} from "./make-model";
import { contentItem, openingItem, ownItem } from "./new-items";
import { editItem, keepMine, takeSuggestion } from "./wording";

type Saved = Extract<
	FunctionReturnType<typeof api.kits.make.save>,
	{ ok: true }
>;
type Phase =
	| "starting"
	| "drafting"
	| "failed"
	| "closed"
	| "too_few"
	| "making";

/** How they came to the maker: the way in, the kit they're remixing, and whether Xolace offered it. */
export interface MakeWay {
	from: MadeFrom;
	prompted: boolean;
	remixOfKitId?: string;
}

function stateOf(
	phase: Phase,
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

/** The maker's place in the signed-in stack. */
const ROUTE = "kits/make";

const openStep = (step: MakeStep) =>
	router.push({ params: { step }, pathname: "/kits/make/step" });

/**
 * Making a kit (#1191) from their own tools, from scratch or from a kit they
 * have (#1239): asks Xolace for the draft once (from scratch, once they've
 * said when it's for), holds what the maker does to it, and saves it. Nothing is kept before Save,
 * so leaving drops the draft. The server sends `kit_made`.
 */
export function useMakeKit(openedAs: MakeWay): MakeKitScreenData {
	// As it opened: going back to the overview (`dismissTo`) drops the route's params.
	const [way] = useState(openedAs);
	const { from, prompted, remixOfKitId } = way;
	const draft = useAction(api.ai.kits.draft);
	const saveKit = useMutation(api.kits.make.save);
	const needs = useQuery(api.kits.make.needs);
	const scratch = from === "scratch";
	const [phase, setPhase] = useState<Phase>(scratch ? "starting" : "drafting");
	const [kit, setKit] = useState<MakeKit | null>(scratch ? BLANK_KIT : null);
	/** Names this kit to the composer, which keeps its piece's words under it. */
	const [pieceKey] = useState(randomUUID);
	const [saved, setSaved] = useState<Saved | null>(null);
	const [walking, setWalking] = useState(false);
	const saving = useSingleFlight();
	const navigation = useNavigation();
	const asked = useRef<boolean>(false);

	const start = async () => {
		// From scratch, their own line and needs are what Xolace picks for.
		const said = scratch
			? { forWhen: kit?.forWhen, needs: kit?.needs }
			: undefined;
		setPhase("drafting");
		try {
			const result = await draft({
				...said,
				from,
				now: Date.now(),
				remixOfKitId,
			});
			if (result.ok) {
				setKit(kitFromDraft(result, from));
				setPhase("making");
			} else {
				setPhase(result.code);
			}
		} catch (error) {
			captureException(error);
			setPhase("failed");
		}
	};

	// biome-ignore lint/plugin/no-unreasoned-effect: asks for the draft once, when the screen opens (from scratch, they say when it's for first); an action has no subscription to read it from.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `asked` keeps it to one call, whatever changes.
	useEffect(() => {
		if (!(scratch || asked.current)) {
			asked.current = true;
			start();
		}
	}, []);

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

	const save = () =>
		saving.run(async () => {
			if (!kit) {
				return;
			}
			try {
				const result = await saveKit(
					saveArgs(kit, { now: Date.now(), prompted, remixOfKitId })
				);
				if (!result.ok) {
					toast(MAKE_KIT.save[result.code], { variant: "warning" });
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
				start();
			},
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
				start();
			},
			save: () => {
				save();
			},
			setCover: (coverKey) => change((now) => ({ ...now, coverKey })),
			setForWhen: (forWhen) => change((now) => ({ ...now, forWhen })),
			setName: (name) => change((now) => ({ ...now, name })),
			share: () => toast(MAKE_KIT.saved.share.soon),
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
		from,
		state: stateOf(phase, kit, saved, {
			needs,
			saving: saving.busy,
			walking,
		}),
	};
}
