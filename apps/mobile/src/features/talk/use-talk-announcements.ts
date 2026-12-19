import { useEffect, useEffectEvent } from "react";
import { announce } from "@/lib/announce";
import { TALK_COPY } from "./copy";
import type { TalkScreen } from "./talk-data";

export function useTalkAnnouncements(state: TalkScreen["state"]) {
	const before = state.phase === "start";
	const latest = state.turns.at(-1);
	const finished = latest && !latest.live ? latest.id : -1;
	const crisis = state.help?.level === "crisis" && !before;

	const sayLine = useEffectEvent(() => {
		if (latest && !before) {
			const who = latest.speaker === "person" ? TALK_COPY.live.you : state.name;
			announce(`${who}: ${latest.text}`);
		}
	});
	// biome-ignore lint/plugin/no-unreasoned-effect: announces each finished line to the screen reader.
	useEffect(() => {
		if (finished >= 0) {
			sayLine();
		}
	}, [finished]);

	// biome-ignore lint/plugin/no-unreasoned-effect: announces the error to the screen reader.
	useEffect(() => {
		if (state.error) {
			announce(state.error);
		}
	}, [state.error]);

	// biome-ignore lint/plugin/no-unreasoned-effect: announces the help line to the screen reader in a crisis.
	useEffect(() => {
		if (crisis) {
			announce(TALK_COPY.live.helpPeople);
		}
	}, [crisis]);
}
