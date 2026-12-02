import {
  BarChart3,
  FilePlus,
  Radio,
  Bell,
  BookMarked,
  Bot,
  CalendarClock,
  ClipboardList,
  FileWarning,
  GraduationCap,
  History,
  Home,
  Library,
  Medal,
  MessageSquare,
  MoreHorizontal,
  NotebookPen,
  School,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Swords,
  Target,
  Timer,
  Trophy,
  Users,
  UsersRound,
  Video,
  type LucideIcon,
} from "lucide-react";

export interface NavLeaf {
  key: string;
  label: string;
  href: string;
  icon: LucideIcon;
  color: string;
  badge?: number;
}

export interface NavSection {
  key: string;
  label: string;
  href: string;
  icon: LucideIcon;
  /** Icon colour — chess.com-style colourful section marks. */
  color: string;
  /** Flyout groups, separated by a hairline. */
  groups: NavLeaf[][];
  /** Paths that make this section active. */
  match: string[];
}

export const NAV_SECTIONS: NavSection[] = [
  {
    key: "play",
    label: "O‘ynash",
    href: "/play",
    icon: Swords,
    color: "#e8a33d",
    match: ["/play", "/duel", "/daily-duels", "/live", "/tournaments", "/t/", "/leaderboard", "/league"],
    groups: [
      [
        { key: "play-online", label: "Duel o‘ynash", href: "/play", icon: Swords, color: "#e8a33d" },
        { key: "play-bot", label: "Bot bilan o‘ynash", href: "/duel/live?subject=math&mode=blitz&rated=0&bot=1", icon: Bot, color: "#6aa6ff" },
        { key: "daily", label: "Kunlik duellar", href: "/daily-duels", icon: CalendarClock, color: "#7fb04a", badge: 2 },
        { key: "live", label: "Jonli viktorina", href: "/live", icon: Radio, color: "#d8433b" },
      ],
      [
        { key: "leaderboard", label: "Reyting jadvali", href: "/leaderboard", icon: BarChart3, color: "#5b8def" },
        { key: "tournaments", label: "Turnirlar", href: "/tournaments", icon: Trophy, color: "#f2c14e" },
        { key: "league", label: "Liga", href: "/league", icon: Shield, color: "#c58af9" },
        { key: "history", label: "Duel tarixi", href: "/profile/me", icon: History, color: "#d9a066" },
      ],
    ],
  },
  {
    key: "practice",
    label: "Mashq",
    href: "/practice",
    icon: Target,
    color: "#f06f4b",
    match: ["/practice"],
    groups: [
      [
        { key: "practice-topic", label: "Mavzu bo‘yicha test", href: "/practice", icon: Target, color: "#f06f4b" },
        { key: "mistakes", label: "Xatolar daftari", href: "/practice?tab=mistakes", icon: BookMarked, color: "#fa6a5b" },
        { key: "daily-q", label: "Kunlik savol", href: "/practice?tab=daily", icon: Sparkles, color: "#f2c14e" },
        { key: "mock", label: "Mock imtihon", href: "/practice?tab=mock", icon: Timer, color: "#6aa6ff" },
      ],
    ],
  },
  {
    key: "learn",
    label: "O‘rganish",
    href: "/learn",
    icon: GraduationCap,
    color: "#4b9bea",
    match: ["/learn", "/notebooks", "/progress", "/questions"],
    groups: [
      [
        { key: "subjects", label: "Fanlar va mavzular", href: "/learn", icon: Library, color: "#4b9bea" },
        { key: "notebooks", label: "AI Notebook", href: "/notebooks", icon: NotebookPen, color: "#7fb04a" },
        { key: "progress", label: "O‘sish va reja", href: "/progress", icon: BarChart3, color: "#c58af9" },
        { key: "questions", label: "Savol qo‘shish", href: "/questions/new", icon: FilePlus, color: "#f2c14e" },
      ],
    ],
  },
  {
    key: "community",
    label: "Jamiyat",
    href: "/rooms",
    icon: UsersRound,
    color: "#5fb4a2",
    match: ["/rooms", "/communities", "/c/", "/friends", "/messages"],
    groups: [
      [
        { key: "rooms", label: "Study Room’lar", href: "/rooms", icon: Video, color: "#5fb4a2" },
        { key: "communities", label: "Guruhlar", href: "/communities", icon: UsersRound, color: "#e8a33d" },
      ],
      [
        { key: "friends", label: "Do‘stlar", href: "/friends", icon: Users, color: "#6aa6ff" },
        { key: "messages", label: "Xabarlar", href: "/messages", icon: MessageSquare, color: "#7fb04a", badge: 3 },
      ],
    ],
  },
  {
    key: "other",
    label: "Boshqa",
    href: "/settings",
    icon: MoreHorizontal,
    color: "var(--fg-muted)",
    match: ["/teacher", "/classes", "/assignments", "/admin", "/mod", "/settings", "/notifications", "/rooms", "/communities", "/c/"],
    groups: [
      [
        { key: "rooms-o", label: "Study Room’lar", href: "/rooms", icon: Video, color: "#5fb4a2" },
        { key: "communities-o", label: "Guruhlar", href: "/communities", icon: UsersRound, color: "#e8a33d" },
      ],
      [
        { key: "classes", label: "Sinflarim", href: "/classes", icon: School, color: "#7fb04a" },
        { key: "teacher", label: "O‘qituvchi paneli", href: "/teacher", icon: ClipboardList, color: "#4b9bea" },
        { key: "mod", label: "Moderatsiya", href: "/mod", icon: FileWarning, color: "#fa6a5b" },
        { key: "admin", label: "Admin", href: "/admin", icon: ShieldCheck, color: "#c58af9" },
      ],
      [
        { key: "notifications", label: "Bildirishnomalar", href: "/notifications", icon: Bell, color: "#f2c14e" },
        { key: "settings", label: "Sozlamalar", href: "/settings", icon: Settings, color: "var(--fg-muted)" },
      ],
    ],
  },
];

export const HOME_ITEM = { key: "home", label: "Bosh sahifa", href: "/home", icon: Home, color: "#7fb04a" };

/** Flat list for ⌘K search. */
export const ALL_LEAVES: NavLeaf[] = [
  { ...HOME_ITEM },
  ...NAV_SECTIONS.flatMap((s) => s.groups.flat()),
];

export const MOBILE_TABS = [
  { key: "home", label: "Bosh sahifa", href: "/home", icon: Home },
  { key: "play", label: "O‘ynash", href: "/play", icon: Swords },
  { key: "practice", label: "Mashq", href: "/practice", icon: Target },
  { key: "community", label: "Jamiyat", href: "/rooms", icon: UsersRound },
  { key: "more", label: "Menyu", href: "#menu", icon: MoreHorizontal },
];

export { Medal };
