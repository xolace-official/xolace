import { formatDateTime } from "@/features/credits/format";
import { ListTable } from "@/features/credits/list-table";
import { Section } from "@/features/credits/section";

import { FollowUps } from "./follow-ups";
import { SECTION_LABEL, sessionKind } from "./labels";
import { MemoryItems } from "./memory-items";
import { ReachBadge } from "./reach-badge";
import type { UserMemory } from "./types";

/**
 * One user's memory for debugging a recall report (#1085): their memory
 * items and version chains, the memory profile with each line's evidence,
 * their follow-ups with the outcome events they recorded (#1114), emotional
 * signatures, and the sessions behind them (ids and dates, never their
 * words). Forgotten items and crisis sessions never reach this view.
 */
export function UserMemoryView({
	data,
	readAt,
}: {
	data: UserMemory;
	/** When the look was taken. */
	readAt: number;
}) {
	if (!data.personalMemory) {
		return (
			<p className="text-ink-muted">
				Personal memory is off for them, so memory keeps nothing to show.
			</p>
		);
	}
	const itemText = new Map<string, string>(
		data.chains.flatMap((c) => c.versions.map((v) => [v.id, v.text]))
	);
	return (
		<div className="flex flex-col gap-8">
			<Section title="Memory items">
				{data.itemsCapped ? (
					<p className="text-ink-muted text-sm">
						Memory keeps more than this view reads: the oldest versions are left
						out.
					</p>
				) : null}
				<MemoryItems chains={data.chains} readAt={readAt} />
			</Section>

			<Section title="Follow-ups">
				<FollowUps capped={data.followUpsCapped} followUps={data.followUps} />
			</Section>

			<Section title="Memory profile">
				<MemoryProfile itemText={itemText} profile={data.profile} />
			</Section>

			<Section title="Emotional signatures">
				<ListTable
					empty="No emotional signatures."
					head={["Signature", "Cites", "Written", "Readers"]}
					rows={data.signatures.map((s) => ({
						cells: [
							s.text,
							<SessionIds ids={s.sessionIds} key="ids" />,
							formatDateTime(s.writtenAt),
							<ReachBadge
								held="Shown"
								key="shown"
								notHeld={s.shown ? null : "Hidden"}
							/>,
						],
						key: `${s.writtenAt}-${s.text}`,
					}))}
				/>
				<p className="text-ink-muted text-sm">
					Readers see the newest few, and only while the user has Xolace Plus.
				</p>
			</Section>

			<Section title="Sessions">
				<ListTable
					empty="No sessions behind their memory."
					head={["Session", "Kind", "When"]}
					rows={data.sessions.map((s) => ({
						cells: [
							<span className="font-mono text-xs" key="id">
								{s.id}
							</span>,
							sessionKind(s.entryType),
							formatDateTime(s.createdAt),
						],
						key: s.id,
					}))}
				/>
			</Section>
		</div>
	);
}

function MemoryProfile({
	profile,
	itemText,
}: {
	profile: UserMemory["profile"];
	itemText: Map<string, string>;
}) {
	if (!profile) {
		return (
			<p className="text-ink-muted">
				No memory profile built yet: readers get the older semantic profile.
			</p>
		);
	}
	return (
		<>
			<p className="text-ink-muted text-sm">
				Version {profile.version} ({profile.writerVersion}), written{" "}
				{formatDateTime(profile.updatedAt)}. A shown line can still be trimmed
				by the memory profile's size cap.
				{profile.calibration ? ` Calibration: ${profile.calibration}` : ""}
			</p>
			<ListTable
				empty="No lines whose evidence memory still keeps."
				head={["Section", "Line", "Evidence", "Readers"]}
				rows={profile.lines.map((line, i) => ({
					cells: [
						SECTION_LABEL[line.section],
						line.text,
						<ul className="list-disc pl-4" key="evidence">
							{line.evidence.map((id) => (
								<li key={id}>{itemText.get(id) ?? id}</li>
							))}
						</ul>,
						<ReachBadge
							held="Shown"
							key="shown"
							notHeld={line.shown ? null : "Hidden"}
						/>,
					],
					key: `${i}-${line.text}`,
				}))}
			/>
		</>
	);
}

function SessionIds({ ids }: { ids: string[] }) {
	return (
		<ul className="font-mono text-xs">
			{ids.map((id) => (
				<li key={id}>{id}</li>
			))}
		</ul>
	);
}
