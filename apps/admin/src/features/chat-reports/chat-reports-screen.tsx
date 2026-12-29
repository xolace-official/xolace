"use client";

import { CHAT_REPORT_DUE_HOURS as DUE } from "@xolace/backend/shared";
import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@xolace/ui/components/tabs";
import { parseAsStringLiteral, useQueryState } from "nuqs";
import { Section } from "@/features/credits/section";
import { useMinuteNow } from "@/features/credits/use-minute-now";
import { EmptyState } from "@/features/flux/empty-state";
import { Reading } from "@/features/kits/queue/reading";
import {
	PageHeader,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";
import { type Queue, QueueList, useQueue } from "./queue-list";
import { RestrictionsTab } from "./restrictions-tab";

const SHOWN = ["open", "closed", "restrictions"] as const;

/** `/chat-reports`: what people and the safety check reported in chats (#1316). */
export function ChatReportsScreen() {
	const [show, setShow] = useQueryState(
		"show",
		parseAsStringLiteral(SHOWN).withDefault("open")
	);
	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>Chat reports</PageHeaderTitle>
				</PageHeaderHeading>
				<PageHeaderDescription>
					What people report in Xolacer chats, and what the safety check finds.
				</PageHeaderDescription>
			</PageHeader>
			<Tabs
				onValueChange={(next) =>
					setShow(SHOWN.find((one) => one === next) ?? "open")
				}
				value={show}
			>
				<TabsList aria-label="Chat reports">
					<TabsTrigger value="open">Open</TabsTrigger>
					<TabsTrigger value="closed">Closed</TabsTrigger>
					<TabsTrigger value="restrictions">Restrictions</TabsTrigger>
				</TabsList>
				<TabsContent className="pt-4" value="open">
					<OpenReports />
				</TabsContent>
				<TabsContent className="pt-4" value="closed">
					<ClosedReports />
				</TabsContent>
				<TabsContent className="pt-4" value="restrictions">
					<RestrictionsTab />
				</TabsContent>
			</Tabs>
		</>
	);
}

const isEmpty = ({ results, status }: Queue) =>
	status === "Exhausted" && results.length === 0;
const isLoading = ({ status }: Queue) => status === "LoadingFirstPage";

function OpenReports() {
	const now = useMinuteNow();
	const lists = [
		{ hours: DUE.severe, queue: useQueue("severe"), title: "Severe" },
		{
			hours: DUE.xolacer,
			queue: useQueue("xolacer"),
			title: "About a Xolacer",
		},
		{ hours: DUE.normal, queue: useQueue("normal"), title: "Everything else" },
	];
	if (lists.some(({ queue }) => isLoading(queue))) {
		return <Reading>Reading the chat reports…</Reading>;
	}
	if (lists.every(({ queue }) => isEmpty(queue))) {
		return (
			<EmptyState
				description="No open chat reports."
				pose="celebrate"
				title="Nothing to look at"
			/>
		);
	}
	return (
		<div className="flex flex-col gap-10">
			{lists.map(({ hours, queue, title }) => (
				<Section key={title} title={title}>
					<p className="text-ink-muted">Look within {hours} hours.</p>
					<QueueList now={now} queue={queue} />
				</Section>
			))}
		</div>
	);
}

function ClosedReports() {
	const queue = useQueue("closed");
	if (isLoading(queue)) {
		return <Reading>Reading the chat reports…</Reading>;
	}
	return isEmpty(queue) ? (
		<EmptyState pose="curious" title="No closed reports yet" />
	) : (
		<QueueList queue={queue} />
	);
}
