import { createContext, type ReactNode, use } from "react";
import type { ClaimView } from "./claim-model";
import { useClaim } from "./use-claim";

export interface Claim {
	actions: {
		claim: () => void;
		/** Looks the code up again after something went wrong. */
		retry: () => void;
		close: () => void;
	};
	state: { view: ClaimView };
}

const ClaimContext = createContext<Claim | null>(null);

export function ClaimProvider({
	value,
	children,
}: {
	value: Claim;
	children: ReactNode;
}) {
	return <ClaimContext value={value}>{children}</ClaimContext>;
}

/** The claim sheet for one gift code, filled from the backend. */
export function ClaimData({
	code,
	children,
}: {
	code: string;
	children: ReactNode;
}) {
	return <ClaimProvider value={useClaim(code)}>{children}</ClaimProvider>;
}

export function useClaimSheet(): Claim {
	const value = use(ClaimContext);
	if (!value) {
		throw new Error("useClaimSheet needs a ClaimProvider above it");
	}
	return value;
}
