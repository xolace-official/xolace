import { api } from "@xolace/backend/api";
import { useAction, useQuery } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useEffect } from "react";
import { useAppActive } from "@/components/shared/use-app-active";
import { useConnected } from "@/lib/connection/use-connection";
import {
	dropRegistration,
	isRegistered,
	type Registration,
	useRegistration,
} from "@/lib/push-registration";
import { ownerOf, useChatGeneration } from "../cache/chat-store";
import { CHAT_V1_MOUNTED } from "../mounted";
import { forgetCredential, keepCredential, keptCredential } from "./credential";

type Issue = typeof api.notifications.issuePreviewCredential;
interface Asker {
	issue: () => Promise<FunctionReturnType<Issue>>;
	mine: number;
	registered: Registration;
}

/** One that stopped working without either side knowing is replaced after this long. */
const GOOD_FOR_MS = 7 * 24 * 60 * 60_000;
const FIRST_WAIT_MS = 30_000;
const LONGEST_WAIT_MS = 60 * 60_000;

/**
 * Sees to it that this phone's push code has a credential that works (`credential.ts`). It looks at
 * what is kept as the app starts, comes back to the front, reconnects or registers for pushes, and
 * asks for one only if there is none for this person and push token, or it is a week old. The old one
 * stays until its answer is here, so one that got lost is asked for again.
 */
export function usePreviewCredential() {
	const mine = useChatGeneration();
	const issue = useAction(api.notifications.issuePreviewCredential);
	const status = useQuery(api.chat.reads.status, CHAT_V1_MOUNTED ? {} : "skip");
	const registered = useRegistration();
	const connected = useConnected();
	const active = useAppActive();
	const asks = status?.live === true && !status.banned && connected && active;

	// biome-ignore lint/plugin/no-unreasoned-effect: keeps in the phone's key store what the server gives for its push code.
	useEffect(() => {
		if (!CHAT_V1_MOUNTED) {
			return;
		}
		if (registered === null) {
			// The server has forgotten it too. The wipe says so where it stays (`chat-store.ts`).
			forgetCredential().catch(() => undefined);
			return;
		}
		if (asks && registered) {
			return keepOne({
				issue: () => issue({ pushToken: registered.pushToken }),
				mine,
				registered,
			});
		}
	}, [asks, issue, mine, registered]);
}

/** The asks so far, one at a time: of two at once, only the server knows which is good. */
let asked: Promise<unknown> = Promise.resolve();

/** Tries until there is one, or until it is told to stop. */
function keepOne(asker: Asker): () => void {
	let stopped = false;
	let timer: ReturnType<typeof setTimeout> | undefined;
	const attempt = (wait: number) => {
		const done = asked.then(() => (stopped ? undefined : renew(asker)));
		asked = done.catch(() => {
			// Never logged: it can hold the push token.
			if (!stopped) {
				timer = setTimeout(
					() => attempt(Math.min(wait * 2, LONGEST_WAIT_MS)),
					wait
				);
			}
		});
	};
	attempt(FIRST_WAIT_MS);
	return () => {
		stopped = true;
		clearTimeout(timer);
	};
}

async function renew({ issue, mine, registered }: Asker): Promise<void> {
	const owner = ownerOf(mine);
	if (!owner) {
		return;
	}
	const { pushToken } = registered;
	const kept = await keptCredential();
	if (
		kept?.owner === owner &&
		kept.pushToken === pushToken &&
		Math.abs(Date.now() - kept.issuedAt) < GOOD_FOR_MS
	) {
		return;
	}
	const issued = await issue();
	const isWanted = () => ownerOf(mine) === owner && isRegistered(registered);
	if (issued) {
		await keepCredential(
			{ ...issued, issuedAt: Date.now(), owner, pushToken },
			isWanted
		);
	} else if (isWanted()) {
		dropRegistration(registered);
		await forgetCredential();
	}
}
