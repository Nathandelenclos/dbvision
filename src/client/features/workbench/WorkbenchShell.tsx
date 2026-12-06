import { Link, Outlet, useLocation, useParams } from "@tanstack/react-router";
import {
	useCallback,
	useEffect,
	useMemo,
	useRef,
	useState,
	useSyncExternalStore,
} from "react";
import { useDefaultLayout, usePanelRef } from "react-resizable-panels";
import {
	ResizableHandle,
	ResizablePanel,
	ResizablePanelGroup,
} from "../../components/ui/resizable.tsx";
import {
	Sheet,
	SheetClose,
	SheetContent,
	SheetDescription,
	SheetHeader,
	SheetTitle,
} from "../../components/ui/sheet.tsx";
import { TooltipProvider } from "../../components/ui/tooltip.tsx";
import { useSignOut } from "../auth/index.ts";
import {
	DemoBanner,
	demoRestrictionFor,
	UnavailableInDemo,
	useDemoMode,
} from "../demo/index.ts";
import { ActivityBar } from "./ActivityBar.tsx";
import { CommandPalette } from "./CommandPalette.tsx";
import { ExplorerPanel } from "./ExplorerPanel.tsx";
import { pageTitle } from "./navigation.ts";
import { StatusBar } from "./StatusBar.tsx";
import { TabStrip, type TabStripHandle } from "./TabStrip.tsx";
import {
	closeTab,
	readTabs,
	tabForUrl,
	tabStorageKey,
	writeTabs,
} from "./tabs.ts";
import { WorkbenchViewContext } from "./viewContext.ts";

const mobileQuery = "(width < 48rem)";
const panelIds = ["explorer", "work-area"];
const layoutStorage = {
	getItem(key: string) {
		try {
			return localStorage.getItem(key);
		} catch {
			return null;
		}
	},
	setItem(key: string, value: string) {
		try {
			localStorage.setItem(key, value);
		} catch {
			// A browser can disable local storage.
		}
	},
};

function isMobile() {
	return window.matchMedia?.(mobileQuery).matches ?? false;
}

function watchViewport(notify: () => void) {
	const viewport = window.matchMedia?.(mobileQuery);
	viewport?.addEventListener("change", notify);
	return () => viewport?.removeEventListener("change", notify);
}

export function WorkbenchShell({
	userId,
	email,
}: {
	userId: string;
	email: string;
}) {
	const mobile = useSyncExternalStore(watchViewport, isMobile);
	const canResize =
		typeof ResizeObserver !== "undefined" &&
		typeof window.matchMedia === "function";
	const { connectionId } = useParams({ strict: false });
	const { publicHref: href, pathname } = useLocation();
	const demo = useDemoMode();
	// A direct link to a page the demo turns off explains itself instead of failing.
	const restricted = demo ? demoRestrictionFor(pathname) : undefined;
	const active = useMemo(
		() =>
			connectionId && !restricted ? tabForUrl(connectionId, href) : undefined,
		[connectionId, href, restricted],
	);
	const [title, setTitle] = useState<{ href: string; text?: string }>();
	const [status, setStatus] = useState<{ href: string; text?: string }>();
	const tabStrip = useRef<TabStripHandle>(null);
	const view = useMemo(
		() => ({
			href,
			setTitle,
			setStatus,
			discardTab(id: string) {
				if (!connectionId) return;
				const current = tabStrip.current;
				if (
					current?.userId === userId &&
					current.connectionId === connectionId
				) {
					current.discard(id);
				} else {
					// The mutation can outlive the connection's mounted tab strip.
					const key = tabStorageKey(userId, connectionId);
					const tabs = readTabs(key, connectionId);
					if (tabs.some((tab) => tab.id === id)) {
						writeTabs(key, closeTab(tabs, id).tabs);
					}
				}
			},
		}),
		[href, connectionId, userId],
	);
	const [drawerRoute, setDrawerRoute] = useState<string>();
	const [collapsed, setCollapsed] = useState(false);
	const [paletteOpen, setPaletteOpen] = useState(false);
	const { signOut, problem } = useSignOut(userId);
	const panel = usePanelRef();
	const { defaultLayout, onLayoutChanged } = useDefaultLayout({
		id: "dbvision.layout.shell",
		panelIds,
		storage: layoutStorage,
	});
	const content = useRef<HTMLDivElement>(null);
	const paletteTrigger = useRef<HTMLElement | null>(null);

	const focusView = () => content.current?.focus();

	const openPalette = useCallback(() => {
		const focused = document.activeElement;
		paletteTrigger.current =
			focused instanceof HTMLElement && focused !== document.body
				? focused
				: null;
		setPaletteOpen(true);
	}, []);

	const toggleExplorer = useCallback(() => {
		if (mobile) {
			setDrawerRoute((current) => (current === href ? undefined : href));
		} else if (panel.current) {
			if (panel.current.isCollapsed()) panel.current.expand();
			else panel.current.collapse();
		} else {
			setCollapsed((current) => !current);
		}
	}, [href, mobile, panel]);

	function showExplorer() {
		if (panel.current?.isCollapsed()) panel.current.expand();
		else setCollapsed(false);
	}

	useEffect(() => {
		setDrawerRoute((current) => (current === href ? current : undefined));
	}, [href]);

	useEffect(
		() => () => {
			document.title = "DBVision";
		},
		[],
	);

	useEffect(() => {
		if (!connectionId) {
			const name = pageTitle(pathname);
			document.title = pathname === "/" ? "DBVision" : `${name} | DBVision`;
		}
	}, [connectionId, pathname]);

	useEffect(() => {
		function handleShortcut(event: KeyboardEvent) {
			if (
				event.repeat ||
				event.isComposing ||
				event.altKey ||
				!(event.metaKey || event.ctrlKey)
			)
				return;
			const key = event.key.toLowerCase();
			if (key === "k") {
				if (
					event.defaultPrevented ||
					document.activeElement?.closest(".cm-editor") ||
					(event.target instanceof Element &&
						event.target.closest(".cm-editor"))
				)
					return;
				event.preventDefault();
				if (paletteOpen) setPaletteOpen(false);
				else openPalette();
			}
			if (key === "b" && !paletteOpen && !event.defaultPrevented) {
				if (
					event.target instanceof HTMLElement &&
					event.target.closest("input, textarea, [contenteditable=true]")
				)
					return;
				event.preventDefault();
				toggleExplorer();
			}
		}

		document.addEventListener("keydown", handleShortcut);
		return () => document.removeEventListener("keydown", handleShortcut);
	}, [openPalette, paletteOpen, toggleExplorer]);

	const activity = (
		<ActivityBar
			connectionId={connectionId}
			kind={active?.kind}
			email={email}
			mobile={mobile}
			showExplorer={showExplorer}
			signOut={signOut}
		/>
	);
	const explorer = (
		<ExplorerPanel userId={userId} connectionId={connectionId} />
	);
	const statusBar = (
		<StatusBar
			viewStatus={status?.href === href ? status.text : undefined}
			userId={userId}
			connectionId={connectionId}
			openPalette={openPalette}
			mobile={mobile}
		/>
	);
	const workArea = (
		<div className="flex h-full min-w-0 flex-col bg-card">
			{connectionId && (
				<TabStrip
					key={JSON.stringify([userId, connectionId])}
					userId={userId}
					connectionId={connectionId}
					active={active}
					title={title?.href === href ? title.text : undefined}
					ref={tabStrip}
					focusView={focusView}
				/>
			)}
			<div
				id="workbench-content"
				ref={content}
				tabIndex={-1}
				className="min-h-0 flex-1 overflow-auto focus-visible:-outline-offset-2"
			>
				{problem && (
					<p role="alert" className="px-3 py-2 text-destructive">
						{problem}
					</p>
				)}
				<WorkbenchViewContext value={view}>
					{restricted ? <UnavailableInDemo feature={restricted} /> : <Outlet />}
				</WorkbenchViewContext>
			</div>
		</div>
	);

	return (
		<TooltipProvider>
			<Sheet
				open={mobile && drawerRoute === href}
				onOpenChange={(open) => setDrawerRoute(open ? href : undefined)}
			>
				<div className="flex h-dvh flex-col overflow-hidden">
					{/* biome-ignore lint/a11y/useValidAnchor: This skip link focuses its fragment target without changing the route hash. */}
					<a
						href="#workbench-content"
						className="sr-only z-50 rounded-md bg-card px-3 py-2 focus:not-sr-only focus:absolute focus:top-2 focus:left-2"
						onClick={(event) => {
							event.preventDefault();
							focusView();
						}}
					>
						Skip to content
					</a>
					{demo && <DemoBanner />}
					<div className="flex min-h-0 flex-1">
						{!mobile && activity}
						{canResize ? (
							<ResizablePanelGroup
								orientation="horizontal"
								defaultLayout={mobile ? undefined : defaultLayout}
								onLayoutChanged={mobile ? undefined : onLayoutChanged}
								disabled={mobile}
							>
								{!mobile && (
									<>
										<ResizablePanel
											id={panelIds[0]}
											panelRef={panel}
											defaultSize={252}
											minSize={192}
											maxSize="55%"
											collapsible
											onResize={(size) => setCollapsed(size.asPercentage === 0)}
										>
											<div
												inert={collapsed}
												className="h-full overflow-auto bg-background"
											>
												{explorer}
											</div>
										</ResizablePanel>
										<ResizableHandle withHandle aria-label="Resize explorer" />
									</>
								)}
								<ResizablePanel id={panelIds[1]}>{workArea}</ResizablePanel>
							</ResizablePanelGroup>
						) : (
							<>
								{!mobile && !collapsed && (
									<div className="w-63 shrink-0 overflow-auto border-r bg-background">
										{explorer}
									</div>
								)}
								<div className="min-w-0 flex-1">{workArea}</div>
							</>
						)}
					</div>
					{mobile ? activity : statusBar}
				</div>
				{mobile && (
					<SheetContent
						side="left"
						className="w-[min(calc(100%-2rem),24rem)] gap-0"
					>
						<SheetHeader>
							<SheetTitle>Explorer</SheetTitle>
							<SheetDescription className="sr-only">
								Browse the active connection and change workbench controls.
							</SheetDescription>
						</SheetHeader>
						{statusBar}
						{connectionId && (
							<SheetClose asChild>
								<Link
									to="/connections/$connectionId"
									params={{ connectionId }}
									className="mx-3 flex min-h-11 items-center self-start text-link underline underline-offset-2"
								>
									Connection overview
								</Link>
							</SheetClose>
						)}
						{explorer}
					</SheetContent>
				)}
			</Sheet>
			<CommandPalette
				userId={userId}
				connectionId={connectionId}
				open={paletteOpen}
				setOpen={setPaletteOpen}
				restoreFocus={() => {
					if (
						paletteTrigger.current?.isConnected &&
						!paletteTrigger.current.closest("[inert]")
					)
						paletteTrigger.current.focus();
					else focusView();
				}}
				signOut={signOut}
				toggleExplorer={toggleExplorer}
			/>
		</TooltipProvider>
	);
}
