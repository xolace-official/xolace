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
	hasDraft: boolean,
	/** An open session took the screen from what they were writing. */
	setAside: boolean
) {
	const setComposing = useAppStore((s) => s.setHomeComposing);
	// biome-ignore lint/plugin/no-unreasoned-effect: tells the app store whether Reflect is composing, and that it isn't on unmount.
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
	// biome-ignore lint/plugin/no-unreasoned-effect: drops a reply seed (the app store) that arrives mid-draft, and says the draft is kept (a toast).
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
	const sayKept = useEffectEvent(() => {
		if (hasDraft) {
			toast(COPY.write.draftKept);
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: says their draft is kept (a toast) when an open session takes the screen.
	useEffect(() => {
		if (setAside) {
			sayKept();
		}
	}, [setAside]);
	const leave = useEffectEvent(() => {
		if (isWriting(screen)) {
			clearReplySeed();
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: drops the app store's reply seed on unmount while still writing.
	useEffect(() => () => leave(), []);
}
