import { createContext, type ReactNode, use } from "react";
import type { ItemId } from "@/features/remember/remember-model";
import { useForgetTopic } from "@/features/remember/topic/use-forget-topic";

/** A topic's preview: what they named, and the items it covers, in order. */
export type TopicPreview = {
	topic: string;
	items: { id: ItemId; text: string; markLabel: string }[];
};

export type TopicScreenData = {
	state: {
		/** What they are typing. */
		draft: string;
		/** Null until they ask to see what goes; undefined while it loads. */
		preview: TopicPreview | null | undefined;
		/** Items they unticked: they stay. */
		unticked: ReadonlySet<ItemId>;
		busy: boolean;
	};
	actions: {
		setDraft: (text: string) => void;
		showPreview: () => void;
		toggle: (id: ItemId) => void;
		confirm: () => void;
	};
};

const Context = createContext<TopicScreenData | null>(null);

export function TopicProvider({
	value,
	children,
}: {
	value: TopicScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function TopicData({ children }: { children: ReactNode }) {
	return <TopicProvider value={useForgetTopic()}>{children}</TopicProvider>;
}

export function useTopicScreen(): TopicScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useTopicScreen outside TopicData");
	}
	return value;
}
