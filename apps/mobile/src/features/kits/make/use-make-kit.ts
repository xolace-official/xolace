import { captureException } from "@sentry/react-native";
import { api } from "@xolace/backend/api";
import { useAction, useMutation, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { randomUUID } from "expo-crypto";
import { router, useNavigation } from "expo-router";
import { useEffect, useRef, useState } from "react";
import { toast } from "@/components/shared/toast";
import { playAffirmativePress, playSoftPress } from "@/lib/haptics";
import { useSingleFlight } from "@/lib/use-single-flight";
import { MAKE_KIT } from "./copy";
import type { Addable } from "./item/addable";
import type { MakeKitScreenData, MakeKitState } from "./make-data";
import {
	addItem,
	kitFromDraft,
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
type Phase = "drafting" | "failed" | "closed" | "too_few" | "making";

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
	if (phase !== "making") {
		return { phase };
	}
	return kit ? { ...making, kit, phase } : { phase: "failed" };
}

/** The maker's place in the signed-in stack. */
const ROUTE = "kits/make";

const openStep = (step: MakeStep) =>
	router.push({ params: { step }, pathname: "/kits/make/step" });

/**
 * Making a kit from their own tools (#1191): asks Xolace for the draft once,
 * holds what the maker does to it, and saves it. Nothing is kept before Save,
 * so leaving drops the draft. The server sends `kit_made`.
 */
export function useMakeKit(prompted: boolean): MakeKitScreenData {
	const draft = useAction(api.ai.kits.draft);
	const saveKit = useMutation(api.kits.make.save);
	const needs = useQuery(api.kits.make.needs);
	const [phase, setPhase] = useState<Phase>("drafting");
	const [kit, setKit] = useState<MakeKit | null>(null);
	const [saved, setSaved] = useState<Saved | null>(null);
	const [walking, setWalking] = useState(false);
	const saving = useSingleFlight();
	const navigation = useNavigation();
	const asked = useRef<boolean>(false);

	const start = async () => {
		setPhase("drafting");
		try {
			const result = await draft({ from: "tools", now: Date.now() });
			if (result.ok) {
				setKit(kitFromDraft(result));
				setPhase("making");
			} else {
				setPhase(result.code);
			}
		} catch (error) {
			captureException(error);
			setPhase("failed");
		}
	};

	// biome-ignore lint/plugin/no-unreasoned-effect: asks for the draft once, when the screen opens; an action has no subscription to read it from.
	// biome-ignore lint/correctness/useExhaustiveDependencies: `asked` keeps it to one call, whatever changes.
	useEffect(() => {
		if (!asked.current) {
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
					saveArgs(kit, { now: Date.now(), prompted })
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
		state: stateOf(phase, kit, saved, {
			needs,
			saving: saving.busy,
			walking,
		}),
	};
}
