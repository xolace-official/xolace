import type { ItemId } from "@/features/remember/remember-model";
import { ForgetTopicScreen } from "@/features/remember/topic/forget-topic-screen";
import {
	TopicProvider,
	type TopicScreenData,
} from "@/features/remember/topic/topic-data";

const ignore = () => undefined;

const ACTIONS: TopicScreenData["actions"] = {
	confirm: ignore,
	setDraft: ignore,
	showPreview: ignore,
	toggle: ignore,
};

type State = TopicScreenData["state"];

const id = (n: number) => `fixture-topic-${n}` as ItemId;
const DRAFT = "what I said about my ex";
const IDLE = { busy: false, draft: DRAFT, unticked: new Set<ItemId>() };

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

export function FixtureTopic({ state }: { state: State }) {
	return (
		<TopicProvider value={{ actions: ACTIONS, state }}>
			<ForgetTopicScreen />
		</TopicProvider>
	);
}
