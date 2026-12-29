"use client";

import { api } from "@xolace/backend/api";
import { Button } from "@xolace/ui/components/button";
import {
	Table,
	TableBody,
	TableHead,
	TableHeader,
	TableRow,
} from "@xolace/ui/components/table";
import { useConvexAuth, useMutation, useQuery } from "convex/react";
import { PlusIcon } from "lucide-react";
import { useState } from "react";

import { runAction } from "@/features/content/run-action";
import { EmptyState } from "@/features/flux/empty-state";
import {
	PageHeader,
	PageHeaderActions,
	PageHeaderDescription,
	PageHeaderHeading,
	PageHeaderTitle,
} from "@/features/shell/page-header";

import { QuestionDialog } from "./question-dialog";
import { QuestionRow } from "./question-row";

/** `/opening-questions`: the questions Reflect picks from when someone brings nothing of their own. */
export function OpeningQuestionsScreen() {
	const { isAuthenticated } = useConvexAuth();
	const questions = useQuery(
		api.admin.openingQuestions.list,
		isAuthenticated ? {} : "skip"
	);
	const create = useMutation(api.admin.openingQuestions.create);

	return (
		<>
			<PageHeader>
				<PageHeaderHeading>
					<PageHeaderTitle>Opening questions</PageHeaderTitle>
					<PageHeaderActions>
						<QuestionDialog
							onSave={(words) =>
								runAction(
									() => create({ ...words, active: false }),
									"Question added, switched off"
								)
							}
							trigger={<Button />}
						>
							<PlusIcon />
							New question
						</QuestionDialog>
					</PageHeaderActions>
				</PageHeaderHeading>
				<PageHeaderDescription>
					What Reflect asks at the top of an empty page. Each person gets one
					that suits their time of day, and not the same one again for 14 days.
					With none left, it asks its built-in question.
				</PageHeaderDescription>
			</PageHeader>

			{questions?.length === 0 ? (
				<div className="lip depth-md rounded-xl border-2 border-line bg-surface">
					<EmptyState
						action={<LoadFirstSet />}
						description="Load the first set of drafts. They all start switched off."
						pose="map"
						title="No questions yet"
					/>
				</div>
			) : (
				<Table>
					<TableHeader>
						<TableRow>
							<TableHead>Question</TableHead>
							<TableHead>Time of day</TableHead>
							<TableHead>Topic</TableHead>
							<TableHead>On</TableHead>
							<TableHead>
								<span className="sr-only">Edit</span>
							</TableHead>
						</TableRow>
					</TableHeader>
					<TableBody>
						{(questions ?? []).map((question) => (
							<QuestionRow key={question.questionId} question={question} />
						))}
					</TableBody>
				</Table>
			)}
		</>
	);
}

function LoadFirstSet() {
	const load = useMutation(api.admin.openingQuestions.loadFirstSet);
	const [loading, setLoading] = useState(false);
	return (
		<Button
			disabled={loading}
			onClick={async () => {
				setLoading(true);
				await runAction(
					() => load({}),
					(count) => `${count} questions loaded, all switched off`
				);
				setLoading(false);
			}}
		>
			Load the first set
		</Button>
	);
}
