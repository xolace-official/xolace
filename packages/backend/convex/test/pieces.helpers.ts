import { api } from "../_generated/api";
import type { SeededUser } from "./harness.helpers";

/** More cards than any test makes, so one page holds them all. */
const FIRST_PAGE = 50;

/** "Your pieces" as the app first shows it: the newest page of `pieces.minePage`. */
export const yourPieces = async (user: SeededUser) =>
	(
		await user.t.query(api.pieces.pieces.minePage, {
			paginationOpts: { cursor: null, numItems: FIRST_PAGE },
		})
	).page;
