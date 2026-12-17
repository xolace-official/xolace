import { createContext, type ReactNode, use } from "react";
import type {
	ItemId,
	PreviewedTopic,
} from "@/features/remember/remember-model";
import { useForgetTopic } from "@/features/remember/topic/use-forget-topic";

export interface ForgetTopicScreenData {
	actions: {
		setDraft: (text: string) => void;
		showPreview: () => void;
		toggle: (id: ItemId) => void;
		confirm: () => void;
	};
	state: {
		/** What they are typing. */
		draft: string;
		/** Null until they ask to see what goes; undefined while it loads. */
		preview: PreviewedTopic | null | undefined;
		/** Items they unticked: they stay. */
		unticked: ReadonlySet<ItemId>;
		busy: boolean;
		/** Why confirm waits: offline, or Xolace can't be reached. Null while it can be. */
		reachNote: string | null;
	};
}

const Context = createContext<ForgetTopicScreenData | null>(null);

export function ForgetTopicProvider({
	value,
	children,
}: {
	value: ForgetTopicScreenData;
	children: ReactNode;
}) {
	return <Context value={value}>{children}</Context>;
}

export function ForgetTopicData({ children }: { children: ReactNode }) {
	return (
		<ForgetTopicProvider value={useForgetTopic()}>
			{children}
		</ForgetTopicProvider>
	);
}

export function useForgetTopicScreen(): ForgetTopicScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useForgetTopicScreen outside ForgetTopicData");
	}
	return value;
}
