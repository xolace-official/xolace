import { api } from "@xolace/backend/api";
import { useMutation } from "convex/react";
import { useEffect, useState } from "react";
import type { Evidence } from "./report-model";

/**
 * A report's evidence, asked for once a visit, as each asking is logged. `openId` is this visit's:
 * React may run the effect twice, and a retry may follow an answer that was lost, and the server
 * logs those as the one open they are. Coming back to the page later is a new visit.
 */
export function useEvidence(reportId: string, isThere: boolean) {
	const openReport = useMutation(api.admin.chatReports.openReport);
	const [openId] = useState(() => crypto.randomUUID());
	const [tries, setTries] = useState(0);
	const [evidence, setEvidence] = useState<Evidence | "failed">();

	// biome-ignore lint/plugin/no-unreasoned-effect: reading the evidence is a logged write, done because the page was opened, however it was
	// biome-ignore lint/correctness/useExhaustiveDependencies: `tries` asks again
	useEffect(() => {
		if (!isThere) {
			return;
		}
		let isHere = true;
		const show = (answer: Evidence | "failed") => {
			if (isHere) {
				setEvidence(answer);
			}
		};
		openReport({ openId, reportId }).then(show, () => show("failed"));
		return () => {
			isHere = false;
		};
	}, [isThere, openId, openReport, reportId, tries]);

	return {
		evidence,
		retry: () => {
			setEvidence(undefined);
			setTries((count) => count + 1);
		},
	};
}
