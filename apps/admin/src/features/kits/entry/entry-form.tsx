"use client";

import { api } from "@xolace/backend/api";
import { KIT_LIMITS } from "@xolace/backend/shared";
import { Button } from "@xolace/ui/components/button";
import {
	Card,
	CardContent,
	CardDescription,
	CardHeader,
	CardTitle,
} from "@xolace/ui/components/card";
import { FieldError } from "@xolace/ui/components/field";
import { useConvexAuth, useQuery } from "convex/react";
import { PlusIcon } from "lucide-react";
import type { Route } from "next";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useState } from "react";
import { runAction } from "@/features/content/run-action";
import { Reading } from "../queue/reading";
import { type Need, needsToPick } from "../shelf-model";
import { problemIn } from "./entry-args";
import {
	blankItem,
	type Content,
	type ItemDraft,
	type KitDraft,
} from "./entry-model";
import { ItemEditor } from "./item-editor";
import { KitFields } from "./kit-fields";
import { MakerFields } from "./maker-fields";

interface EntryProps {
	/** A new version keeps its maker. */
	fixed: boolean;
	initial: KitDraft;
	/** Sends it to the queue; gives the review it opened. */
	onSend: (draft: KitDraft) => Promise<{ reviewId: string }>;
}

/** A partner or team kit to type in, once what its items can open is read (#1246). */
export function EntryForm(props: EntryProps) {
	const { isAuthenticated } = useConvexAuth();
	const content = useQuery(
		api.admin.kitEntry.content,
		isAuthenticated ? {} : "skip"
	);
	const shelf = useQuery(api.admin.kitShelf.get, isAuthenticated ? {} : "skip");
	return content && shelf ? (
		<Entry content={content} needs={shelf.needs} {...props} />
	) : (
		<Reading>Reading what a kit can open…</Reading>
	);
}

function Entry({
	content,
	fixed,
	initial,
	needs,
	onSend,
}: EntryProps & { content: Content; needs: Need[] }) {
	const router = useRouter();
	const [draft, setDraft] = useState(initial);
	const [tried, setTried] = useState(false);
	const [sending, setSending] = useState(false);
	const problem = problemIn(draft, content);
	const { items } = draft;

	const change = (part: Partial<KitDraft>) =>
		setDraft((now) => ({ ...now, ...part }));
	const setItems = (next: ItemDraft[]) => change({ items: next });

	async function submit(event: FormEvent) {
		event.preventDefault();
		setTried(true);
		if (problem) {
			return;
		}
		setSending(true);
		const here = window.location.pathname;
		await runAction(async () => {
			const { reviewId } = await onSend(draft);
			if (window.location.pathname === here) {
				router.push(`/kits/queue/${reviewId}` as Route);
			}
		}, `“${draft.name.trim()}” is in the queue`);
		setSending(false);
	}

	return (
		<form
			className="flex max-w-3xl flex-col gap-8"
			noValidate
			onSubmit={submit}
		>
			<Section title="Maker">
				<MakerFields draft={draft} fixed={fixed} onChange={change} />
			</Section>
			<Section title="The kit">
				<KitFields
					draft={draft}
					needs={needsToPick(initial, needs)}
					onChange={change}
				/>
			</Section>
			<Section
				about={`${KIT_LIMITS.itemsMin} to ${KIT_LIMITS.itemsMax}, in the order people see them.`}
				title="Items"
			>
				{items.map((item, at) => (
					<ItemEditor
						at={at}
						content={content}
						count={items.length}
						item={item}
						key={item.id}
						onChange={(part) => setItems(items.with(at, { ...item, ...part }))}
						onMove={(by) =>
							setItems(items.toSpliced(at, 1).toSpliced(at + by, 0, item))
						}
						onRemove={() => setItems(items.toSpliced(at, 1))}
					/>
				))}
				{items.length < KIT_LIMITS.itemsMax ? (
					<Button
						className="self-start"
						onClick={() => setItems([...items, blankItem()])}
						variant="outline"
					>
						<PlusIcon />
						Add an item
					</Button>
				) : null}
			</Section>
			<div className="flex flex-col items-start gap-3">
				<FieldError>{tried ? problem : null}</FieldError>
				<Button disabled={sending} type="submit">
					{sending ? "Sending…" : "Send to the queue"}
				</Button>
				<p className="type-small text-ink-muted">
					Another admin approves it before anyone sees it. This is logged with
					your name.
				</p>
			</div>
		</form>
	);
}

function Section({
	about,
	children,
	title,
}: {
	about?: string;
	children: ReactNode;
	title: string;
}) {
	return (
		<Card>
			<CardHeader>
				<CardTitle>{title}</CardTitle>
				{about ? <CardDescription>{about}</CardDescription> : null}
			</CardHeader>
			<CardContent className="flex flex-col gap-5">{children}</CardContent>
		</Card>
	);
}
