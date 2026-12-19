import { useEffect, useEffectEvent } from "react";
import { toast } from "@/components/shared/toast";
import { useAppStore } from "@/store/store";
import { COPY } from "../copy";
import type { ReflectionStateName } from "./types";

const isWriting = (screen: ReflectionStateName) =>
	screen === "idle" || screen === "typing" || screen === "typing-nudge";

export function useReflectBridge(
	screen: ReflectionStateName,
	composing: boolean,
	hasDraft: boolean
) {
	const setComposing = useAppStore((s) => s.setHomeComposing);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the app store the home screen is composing, and not on unmount.
	useEffect(() => {
		setComposing(composing);
		return () => setComposing(false);
	}, [composing, setComposing]);

	const replySeed = useAppStore((s) => s.replySeed);
	const clearReplySeed = useAppStore((s) => s.clearReplySeed);
	const keepDraft = useEffectEvent(() => {
		if (hasDraft && isWriting(screen)) {
			clearReplySeed();
			toast(COPY.write.draftStillHere);
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: keeps a draft (the app store's reply seed, a toast) when a reply arrives while writing.
	useEffect(() => {
		if (replySeed) {
			keepDraft();
		}
	}, [replySeed]);
	// biome-ignore lint/plugin/no-unreasoned-effect: drops the app store's reply seed once the session has moved past writing.
	useEffect(() => {
		if (replySeed && !isWriting(screen) && screen !== "processing") {
			clearReplySeed();
		}
	}, [replySeed, screen, clearReplySeed]);
	const leave = useEffectEvent(() => {
		if (isWriting(screen)) {
			clearReplySeed();
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: drops the app store's reply seed on unmount while still writing.
	useEffect(() => () => leave(), []);
}
