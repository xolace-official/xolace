import { createContext, type ReactNode, use } from "react";
import { useRating } from "./use-rating";

export interface RatingScreenData {
	actions: {
		choose: (stars: number) => void;
		close: () => void;
		send: () => void;
	};
	state: /** `gone`: they can't rate this chat, or not any more. */
		| { phase: "gone" | "loading" }
		| {
				avatarUrl?: string;
				/** They rated it before. */
				changes: boolean;
				name: string;
				/** Why it can't be sent now: Xolace can't be reached. */
				needs?: string;
				phase: "ready";
				sending: boolean;
				/** From 1 to 5. Absent until they choose. */
				stars?: number;
		  };
}

const Context = createContext<RatingScreenData | null>(null);

export function RatingProvider({
	children,
	value,
}: {
	children: ReactNode;
	value: RatingScreenData;
}) {
	return <Context value={value}>{children}</Context>;
}

export function RatingData({
	children,
	conversationId,
	roseItself,
}: {
	children: ReactNode;
	conversationId: string;
	/** They didn't open it (`useRises`). */
	roseItself: boolean;
}) {
	return (
		<RatingProvider value={useRating(conversationId, { roseItself })}>
			{children}
		</RatingProvider>
	);
}

export function useRatingScreen(): RatingScreenData {
	const value = use(Context);
	if (!value) {
		throw new Error("useRatingScreen outside RatingData");
	}
	return value;
}
