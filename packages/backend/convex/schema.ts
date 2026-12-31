import { defineSchema } from "convex/server";
import { achievementsTables } from "./achievements/tables";
import { adminTables } from "./admin/tables";
import { ageTables } from "./age/tables";
import { appVersionTables } from "./appVersion/tables";
import { audioTables } from "./audio/tables";
import { avatarsTables } from "./avatars/tables";
import { chatModerationTables } from "./chat/moderation/tables";
import { chatTables } from "./chat/tables";
import { cohortTables } from "./cohort/tables";
import { compoundingTables } from "./compounding/tables";
import { creditsTables } from "./credits/tables";
import { dailyQuotesTables } from "./dailyQuotes/tables";
import { escalationTables } from "./escalation/tables";
import { exercisesTables } from "./exercises/tables";
import { followUpsTables } from "./followUps/tables";
import { giftsTables } from "./gifts/tables";
import { importsTables } from "./imports/tables";
import { intakeTables } from "./intake/tables";
import { keptQuestionsTables } from "./keptQuestions/tables";
import { kitsTables } from "./kits/tables";
import { lettersTables } from "./letters/tables";
import { libraryTables } from "./library/tables";
import { memoryTables } from "./memory/tables";
import { monthlyEventsTables } from "./monthlyEvents/tables";
import { notificationsTables } from "./notifications/tables";
import { openingQuestionsTables } from "./openingQuestions/tables";
import { outreachTables } from "./outreach/tables";
import { pathsTables } from "./paths/tables";
import { piecesTables } from "./pieces/tables";
import { preferencesTables } from "./preferences/tables";
import { privacyTables } from "./privacy/tables";
import { productFeedbackTables } from "./productFeedback/tables";
import { profileTables } from "./profile/tables";
import { quoteBackgroundsTables } from "./quoteBackgrounds/tables";
import { quotesTables } from "./quotes/tables";
import { reflectionsTables } from "./reflections/tables";
import { sessionsTables } from "./sessions/tables";
import { streaksTables } from "./streaks/tables";
import { talkTables } from "./talk/tables";
import { talkDemoTables } from "./talkDemo/tables";
import { usersTables } from "./users/tables";
import { xolacersTables } from "./xolacers/tables";

/**
 * Every table lives in its feature's `tables.ts` (`letters/tables.ts` exports
 * `lettersTables`), and this file only joins them. A new feature adds its file
 * and one spread below. `schema.test.ts` fails when two features define the same
 * table, since a later spread would silently replace the earlier one.
 */
export default defineSchema({
	...achievementsTables,
	...adminTables,
	...ageTables,
	...appVersionTables,
	...audioTables,
	...avatarsTables,
	...chatModerationTables,
	...chatTables,
	...cohortTables,
	...compoundingTables,
	...creditsTables,
	...dailyQuotesTables,
	...escalationTables,
	...exercisesTables,
	...followUpsTables,
	...giftsTables,
	...importsTables,
	...intakeTables,
	...keptQuestionsTables,
	...kitsTables,
	...lettersTables,
	...libraryTables,
	...memoryTables,
	...monthlyEventsTables,
	...notificationsTables,
	...openingQuestionsTables,
	...outreachTables,
	...pathsTables,
	...piecesTables,
	...preferencesTables,
	...privacyTables,
	...productFeedbackTables,
	...profileTables,
	...quoteBackgroundsTables,
	...quotesTables,
	...reflectionsTables,
	...sessionsTables,
	...streaksTables,
	...talkTables,
	...talkDemoTables,
	...usersTables,
	...xolacersTables,
});
