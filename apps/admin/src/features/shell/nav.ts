import {
	AudioLinesIcon,
	AudioWaveformIcon,
	BookOpenTextIcon,
	BrainCircuitIcon,
	BrainIcon,
	CalendarHeartIcon,
	ChartColumnIcon,
	CoinsIcon,
	EyeIcon,
	FileUpIcon,
	FlagIcon,
	GiftIcon,
	HistoryIcon,
	LandmarkIcon,
	LayersIcon,
	LayoutDashboardIcon,
	LibraryBigIcon,
	ListChecksIcon,
	type LucideIcon,
	MegaphoneIcon,
	MessageCircleQuestionMarkIcon,
	MessageSquareWarningIcon,
	MessagesSquareIcon,
	MusicIcon,
	PackageIcon,
	PaletteIcon,
	RadioTowerIcon,
	ScanSearchIcon,
	ShapesIcon,
	ShieldAlertIcon,
	SirenIcon,
	SmartphoneIcon,
} from "lucide-react";
import type { Route } from "next";

export interface NavItem {
	/** A count that needs action (failed imports). Solid coral. */
	badge?: number;
	href: Route;
	icon: LucideIcon;
	label: string;
}

export interface NavGroup {
	items: NavItem[];
	title?: string;
}

/** Admin v1 navigation (docs/plan/admin-v1.md). */
export const NAV: NavGroup[] = [
	{
		items: [{ href: "/", icon: LayoutDashboardIcon, label: "Overview" }],
	},
	{
		items: [
			{ href: "/library", icon: BookOpenTextIcon, label: "Entries" },
			{ href: "/library/hubs", icon: LibraryBigIcon, label: "Hubs" },
			{ href: "/library/sources", icon: LandmarkIcon, label: "Sources" },
		],
		title: "Library",
	},
	{
		items: [
			{ href: "/audio", icon: AudioLinesIcon, label: "Tracks" },
			{ href: "/audio/topics", icon: ShapesIcon, label: "Topics" },
		],
		title: "Audio",
	},
	{
		items: [
			{ href: "/kits/queue", icon: ListChecksIcon, label: "Queue" },
			{ href: "/kits/reports", icon: SirenIcon, label: "Reports" },
			{ href: "/kits/watch", icon: EyeIcon, label: "Watch" },
			{ href: "/kits", icon: PackageIcon, label: "Kits" },
			{ href: "/kits/shelf", icon: LayersIcon, label: "Shelf" },
		],
		title: "Support kits",
	},
	{
		items: [
			{ href: "/events", icon: CalendarHeartIcon, label: "Events" },
			{ href: "/announcements", icon: MegaphoneIcon, label: "Announcements" },
			{
				href: "/opening-questions",
				icon: MessageCircleQuestionMarkIcon,
				label: "Opening questions",
			},
			{
				href: "/feedback",
				icon: MessageSquareWarningIcon,
				label: "Feedback",
			},
			{ href: "/app-version", icon: SmartphoneIcon, label: "App version" },
		],
		title: "App",
	},
	{
		items: [
			{ href: "/escalations", icon: ShieldAlertIcon, label: "Escalations" },
			{
				href: "/chat-reports",
				icon: MessagesSquareIcon,
				label: "Chat reports",
			},
		],
		title: "Safety",
	},
	{
		items: [{ href: "/imports", icon: FileUpIcon, label: "Imports" }],
		title: "Ingest",
	},
	{
		items: [
			{ href: "/memory", icon: BrainCircuitIcon, label: "User memory" },
			{ href: "/memory/backfill", icon: HistoryIcon, label: "Memory backfill" },
		],
		title: "Memory",
	},
	{
		items: [
			{ href: "/credits", icon: CoinsIcon, label: "User credits" },
			{ href: "/credits/flagged", icon: FlagIcon, label: "Flagged" },
			{ href: "/gifts", icon: GiftIcon, label: "Gifts" },
			{ href: "/credits/usage", icon: ChartColumnIcon, label: "Talk usage" },
			{ href: "/credits/memory", icon: BrainIcon, label: "Memory cost" },
			{
				href: "/credits/pieces",
				icon: AudioWaveformIcon,
				label: "Piece usage",
			},
		],
		title: "Credits",
	},
	{
		items: [{ href: "/make", icon: MusicIcon, label: "Make" }],
		title: "Pieces",
	},
	{
		items: [
			{
				href: "/outreach-channels",
				icon: RadioTowerIcon,
				label: "Outreach channels",
			},
			{ href: "/search-index", icon: ScanSearchIcon, label: "Search index" },
			{ href: "/design", icon: PaletteIcon, label: "Design system" },
		],
		title: "System",
	},
];

/**
 * The nav item for a path: the longest href that is the path or a parent of it,
 * so `/library/hubs/x` lights up Hubs, not Entries.
 */
export function activeHref(pathname: string): Route | undefined {
	let best: Route | undefined;
	for (const group of NAV) {
		for (const { href } of group.items) {
			const matches =
				href === "/"
					? pathname === "/"
					: pathname === href || pathname.startsWith(`${href}/`);
			if (matches && (best === undefined || href.length > best.length)) {
				best = href;
			}
		}
	}
	return best;
}
