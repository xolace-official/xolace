import { api } from "../_generated/api";
import type { SeededUser } from "./harness.helpers";

const FIRST_PAGE = 50;

export const yourPieces = async (user: SeededUser) =>
	(
		await user.t.query(api.pieces.pieces.minePage, {
			paginationOpts: { cursor: null, numItems: FIRST_PAGE },
		})
	).page;
