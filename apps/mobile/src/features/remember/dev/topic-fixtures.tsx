import { REMEMBER_COPY } from "@/features/remember/copy";
import type { ItemId } from "@/features/remember/remember-model";
import {
	ForgetTopicProvider,
	type ForgetTopicScreenData,
} from "@/features/remember/topic/forget-topic-data";
import { ForgetTopicScreen } from "@/features/remember/topic/forget-topic-screen";

const ignore = () => undefined;

const ACTIONS: ForgetTopicScreenData["actions"] = {
	confirm: ignore,
	setDraft: ignore,
	showPreview: ignore,
	toggle: ignore,
};

type State = ForgetTopicScreenData["state"];

const id = (n: number) => `fixture-topic-${n}` as ItemId;
const DRAFT = "what I said about my ex";
const IDLE = {
	busy: false,
	draft: DRAFT,
	reachNote: null,
	unticked: new Set<ItemId>(),
};

export const TOPIC_ASKING: State = { ...IDLE, draft: "", preview: null };

export const TOPIC_LOADING: State = { ...IDLE, preview: undefined };

export const TOPIC_PREVIEW: State = {
	...IDLE,
	preview: {
		items: [
			{
				id: id(1),
				markLabel: "You told me",
				text: "Jamie is their ex-partner.",
			},
			{ id: id(2), markLabel: "My guess", text: "They miss their ex’s dog." },
		],
		topic: "my ex",
	},
};

export const TOPIC_ONE_UNTICKED: State = {
	...TOPIC_PREVIEW,
	unticked: new Set([id(2)]),
};

export const TOPIC_NOTHING: State = {
	...IDLE,
	preview: { items: [], topic: "my ex" },
};

export const TOPIC_NOTHING_NAMED: State = {
	...IDLE,
	draft: "forget everything I said",
	preview: { items: [], topic: "" },
};

/** Offline with the preview showing: it says so, and confirm waits. */
export const TOPIC_OFFLINE: State = {
	...TOPIC_PREVIEW,
	reachNote: REMEMBER_COPY.topic.offline,
};

export function FixtureTopic({ state }: { state: State }) {
	return (
		<ForgetTopicProvider value={{ actions: ACTIONS, state }}>
			<ForgetTopicScreen />
		</ForgetTopicProvider>
	);
}
