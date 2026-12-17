import type { SFSymbol } from "expo-symbols";
import { TALK_COPY } from "../copy";
import { menuTitle } from "../talk-model";

export interface TalkMenuItem {
	enabled: boolean;
	key: string;
	label: string;
	onPress: () => void;
	subtitle?: string;
	symbol: SFSymbol;
}

export interface TalkMenuProps {
	live: boolean;
	minutesLeft: number | null;
	muted: boolean;
	onEnd: () => void;
	onHelp: () => void;
	onJustEnd: () => void;
	onMute: () => void;
	top: number;
}

export function talkMenu(p: TalkMenuProps): {
	title: string;
	items: TalkMenuItem[];
} {
	const { live } = TALK_COPY;
	return {
		items: [
			{
				enabled: p.live,
				key: "mute",
				label: p.muted ? live.unmute : live.mute,
				onPress: p.onMute,
				symbol: p.muted ? "mic" : "mic.slash",
			},
			{
				enabled: true,
				key: "help",
				label: live.help,
				onPress: p.onHelp,
				symbol: "lifepreserver",
			},
			{
				enabled: p.live,
				key: "end",
				label: live.endMirror,
				onPress: p.onEnd,
				symbol: "sparkles",
			},
			{
				enabled: p.live,
				key: "just-end",
				label: live.justEnd,
				onPress: p.onJustEnd,
				subtitle: live.mirrorLater,
				symbol: "stop.circle",
			},
		],
		title: menuTitle(p.minutesLeft),
	};
}
