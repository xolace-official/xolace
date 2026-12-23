import { v } from "convex/values";

/** The gates that ask for a date of birth. Widened, never narrowed (store-gap). */
export const ageSurfaceValidator = v.union(
	v.literal("xolacer_chat"),
	v.literal("letters"),
	/** Putting a support kit on the shelf (#1244). */
	v.literal("kit_submission")
);
