"use client";

import {
	Tabs,
	TabsContent,
	TabsList,
	TabsTrigger,
} from "@xolace/ui/components/tabs";
import { Textarea } from "@xolace/ui/components/textarea";
import { cn } from "@xolace/ui/lib/utils";
import { EyeIcon, PencilLineIcon } from "lucide-react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { MARKDOWN } from "@/features/content/markdown";

import { useEntryEditor } from "./entry-editor-provider";

/** The GFM body as plain text, the same file ingest reads. */
export function BodyTextarea({ className }: { className?: string }) {
	const {
		state: { body },
		actions: { setBody },
	} = useEntryEditor();

	return (
		<Textarea
			aria-label="Body (Markdown)"
			className={cn("min-h-[32rem] font-mono text-sm leading-6", className)}
			onChange={(event) => setBody(event.target.value)}
			spellCheck
			value={body}
		/>
	);
}

/** The body rendered roughly as the app shows it. */
export function MarkdownPreview({ className }: { className?: string }) {
	const {
		state: { body },
	} = useEntryEditor();

	return (
		<div className={cn("type-body flex flex-col gap-4 text-ink", className)}>
			<Markdown components={MARKDOWN} remarkPlugins={[remarkGfm]}>
				{body}
			</Markdown>
		</div>
	);
}

/** Write / Preview tabs over one body. */
export function BodyEditor() {
	return (
		<Tabs defaultValue="write">
			<TabsList>
				<TabsTrigger value="write">
					<PencilLineIcon />
					Write
				</TabsTrigger>
				<TabsTrigger value="preview">
					<EyeIcon />
					Preview
				</TabsTrigger>
			</TabsList>
			<TabsContent value="write">
				<BodyTextarea />
			</TabsContent>
			<TabsContent value="preview">
				<MarkdownPreview className="min-h-[32rem] rounded-md border-2 border-line bg-surface p-6" />
			</TabsContent>
		</Tabs>
	);
}
