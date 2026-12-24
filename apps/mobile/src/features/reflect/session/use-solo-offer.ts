import { api } from "@xolace/backend/api";
import { useAction } from "convex/react";
import { useEffect, useRef, useState } from "react";
import type { KitOffer } from "@/lib/kit-offer/kit-offer";
import { useKitOffer } from "@/lib/kit-offer/use-kit-offer";
import type { ReflectStage } from "../reflect-model";
import { reportFailure } from "./report-failure";
import type { useReflectionMachine } from "./use-reflection-machine";

type Machine = ReturnType<typeof useReflectionMachine>;

/**
 * The kit item the solo path offers in place of "Sit with this" (#1251). Asked
 * while they read the mirror, so the tiles never change once drawn: whatever
 * hasn't answered by then isn't offered. One refused as it's shown goes back
 * to "Sit with this".
 */
export function useSoloOffer(m: Machine, stage: ReflectStage, gaveUp: boolean) {
	const ask = useAction(api.kits.soloOffer.get);
	const { mirrorText, sessionId, turnsCount } = m;
	const reading = stage === "mirror" && Boolean(mirrorText);
	const mirror = sessionId && reading ? `${sessionId}:${turnsCount}` : null;
	const [answer, setAnswer] = useState<{
		offer: KitOffer | null;
		sessionId: string;
	} | null>(null);
	const latest = useRef<string | null>(null);

	// biome-ignore lint/plugin/no-unreasoned-effect: asks the server (a Convex action) what it may offer, once for each mirror they read.
	useEffect(() => {
		if (!(mirror && sessionId) || latest.current === mirror) {
			return;
		}
		latest.current = mirror;
		setAnswer(null);
		ask({ canShowKitItem: true, sessionId })
			.then(({ kitItem }) => {
				if (latest.current === mirror) {
					setAnswer({ offer: kitItem ?? null, sessionId });
				}
			})
			.catch(reportFailure);
	}, [ask, mirror, sessionId]);

	// Settled as the tiles are drawn: undefined before them.
	const [drawn, setDrawn] = useState<KitOffer | null | undefined>();
	if (stage === "next" && drawn === undefined) {
		setDrawn(!gaveUp && answer?.sessionId === sessionId ? answer.offer : null);
	} else if (stage !== "next" && stage !== "heard" && drawn !== undefined) {
		setDrawn(undefined);
	}
	const offer = drawn ?? null;

	const { pass, refused, take } = useKitOffer(
		stage === "next" ? offer : null,
		sessionId ? { moment: "solo_path", sessionId } : null
	);
	return { offer: refused ? null : offer, pass, take };
}
