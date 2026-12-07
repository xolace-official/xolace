import { ScrollView } from "react-native";
import type { DevState } from "@/dev/dev-state";
import type { Reach } from "@/lib/connection/connection-model";
import { ClaimProvider } from "../claim-data";
import { type ClaimStep, claimView } from "../claim-model";
import { ClaimSheet } from "../sheet/claim-sheet";

const GIFT = { credits: 1200, kind: "credits" } as const;
const SIGNED = {
	...GIFT,
	name: "Kofi",
	note: "Happy birthday, Ama. Thinking of you this week, and every week.",
} as const;
const NOTHING = {
	claim: () => undefined,
	close: () => undefined,
	retry: () => undefined,
};
const OPTIONS = { title: "Claim a gift" };

function FixtureClaim({
	step,
	reach = "reachable",
}: {
	step: ClaimStep;
	reach?: Reach;
}) {
	return (
		<ClaimProvider
			value={{ actions: NOTHING, state: { view: claimView(step, reach) } }}
		>
			{/* The real sheet has no header; here it sits under the dev stack's. */}
			<ScrollView contentInsetAdjustmentBehavior="automatic">
				<ClaimSheet />
			</ScrollView>
		</ClaimProvider>
	);
}

const FOUND: ClaimStep = { gift: GIFT, step: "found" };
const CLAIMED: ClaimStep = { gift: GIFT, step: "claimed" };
const FOUND_SIGNED: ClaimStep = { gift: SIGNED, step: "found" };
const refused = (code: string): ClaimStep => ({ code, step: "refused" });

/** @public Found by `src/dev/discovered.ts` (`require.context`), which knip can't follow. */
export const devStates: readonly DevState[] = [
	{
		id: "claim-found",
		options: OPTIONS,
		Screen: () => <FixtureClaim step={FOUND} />,
		title: "Claim a gift, before claiming",
	},
	{
		id: "claim-found-signed",
		options: OPTIONS,
		Screen: () => <FixtureClaim step={FOUND_SIGNED} />,
		title: "Claim a gift signed with a name and note",
	},
	{
		id: "claim-claimed",
		options: OPTIONS,
		Screen: () => <FixtureClaim step={CLAIMED} />,
		title: "Claim a gift, claimed",
	},
	{
		id: "claim-unknown",
		options: OPTIONS,
		Screen: () => <FixtureClaim step={refused("gift_code_unknown")} />,
		title: "Claim a gift, unknown code",
	},
	{
		id: "claim-taken",
		options: OPTIONS,
		Screen: () => <FixtureClaim step={refused("gift_already_claimed")} />,
		title: "Claim a gift, already claimed",
	},
	{
		id: "claim-own",
		options: OPTIONS,
		Screen: () => <FixtureClaim step={refused("gift_own")} />,
		title: "Claim a gift, the giver's own",
	},
	{
		id: "claim-offline",
		options: OPTIONS,
		Screen: () => <FixtureClaim reach="offline" step={{ step: "looking" }} />,
		title: "Claim a gift while offline",
	},
];
