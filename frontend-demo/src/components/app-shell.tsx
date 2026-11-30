import type { ReactNode } from "react"
import {
  BookmarkCheckIcon,
  ChevronsUpDownIcon,
  CompassIcon,
  LayoutDashboardIcon,
  LogOutIcon,
  ShieldCheckIcon,
  SparklesIcon,
  UserRoundIcon,
  UsersRoundIcon,
  type LucideIcon,
} from "lucide-react"
import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from "@/components/ui/sidebar"
import { TooltipProvider } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"
import { useStore, type Page } from "@/store"

interface NavItem {
  page: Page
  label: string
  icon: LucideIcon
  count?: number
  tone?: "attention"
}

function useNav(): NavItem[] {
  const { state } = useStore()
  const myNgo = state.ngos.find((n) => n.ngoId === state.ngoId)
  const myOpps = new Set(state.opportunities.filter((o) => o.ngoId === state.ngoId).map((o) => o.opportunityId))

  const explore: NavItem = {
    page: "explore",
    label: "Explore opportunities",
    icon: CompassIcon,
    count: state.opportunities.filter((o) => o.status === "open").length,
  }

  if (state.role === "volunteer") {
    return [
      { page: "dashboard", label: "Dashboard", icon: LayoutDashboardIcon },
      explore,
      { page: "recommendations", label: "Recommended for you", icon: SparklesIcon },
      {
        page: "applications",
        label: "My applications",
        icon: BookmarkCheckIcon,
        count: state.applications.filter((a) => a.volunteerId === state.volunteerId).length,
      },
      { page: "profile", label: "My profile", icon: UserRoundIcon },
    ]
  }
  if (state.role === "ngo") {
    const items: NavItem[] = [{ page: "dashboard", label: "NGO dashboard", icon: LayoutDashboardIcon }, explore]
    if (myNgo?.status === "approved") {
      items.push({
        page: "applicants",
        label: "Review applicants",
        icon: UsersRoundIcon,
        count: state.applications.filter((a) => myOpps.has(a.opportunityId) && a.status === "pending").length,
        tone: "attention",
      })
    }
    return items
  }
  return [
    {
      page: "approvals",
      label: "NGO approvals",
      icon: ShieldCheckIcon,
      count: state.ngos.filter((n) => n.status === "pending").length,
      tone: "attention",
    },
    explore,
  ]
}

const roleLabel = { volunteer: "Volunteer", ngo: "NGO", admin: "Admin" } as const

function AccountMenu() {
  const { state, dispatch } = useStore()
  const { isMobile } = useSidebar()
  const letter = state.email.slice(0, 1).toUpperCase() || "?"

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton size="lg" className="data-popup-open:bg-sidebar-accent" />}>
            <Avatar className="size-8 rounded-lg">
              <AvatarFallback className="rounded-lg bg-secondary text-secondary-foreground">{letter}</AvatarFallback>
            </Avatar>
            <span className="grid flex-1 gap-0.5 text-left leading-tight">
              <span className="truncate text-sm font-medium">{state.email}</span>
              <span className="truncate text-xs text-muted-foreground">{state.role && roleLabel[state.role]}</span>
            </span>
            <ChevronsUpDownIcon className="ml-auto" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent side={isMobile ? "bottom" : "right"} align="end" className="min-w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="grid gap-0.5">
                <span className="truncate text-sm font-medium text-foreground">{state.email}</span>
                <span className="text-xs font-normal">Signed in as {state.role && roleLabel[state.role]}</span>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => dispatch({ type: "signOut" })}>
              <LogOutIcon aria-hidden />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

function AppSidebar() {
  const { state, dispatch } = useStore()
  const { setOpenMobile } = useSidebar()
  const nav = useNav()

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="p-[15px] pb-2 group-data-[collapsible=icon]:px-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" className="pointer-events-none" render={<div />}>
              <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-primary text-sm font-semibold text-primary-foreground">
                VL
              </span>
              <span className="grid flex-1 gap-0.5 leading-tight">
                <span className="text-base font-semibold tracking-[-0.01em]">
                  Volunteer<span className="text-primary">Link</span>
                </span>
                <span className="truncate text-xs text-muted-foreground">Lebanon</span>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>

      <SidebarContent>
        <SidebarGroup className="px-[15px] group-data-[collapsible=icon]:px-2">
          <SidebarGroupContent>
            <SidebarMenu className="gap-1">
              {nav.map((item) => {
                // On a detail page, keep the section the user came from highlighted.
                const current = state.page === "opportunity" ? state.backPage : state.page
                const active = current === item.page
                return (
                  <SidebarMenuItem key={item.page}>
                    <SidebarMenuButton
                      isActive={active}
                      tooltip={item.label}
                      className="h-9 data-active:bg-primary data-active:text-primary-foreground data-active:shadow-sm"
                      onClick={() => {
                        dispatch({ type: "go", page: item.page })
                        setOpenMobile(false)
                      }}
                    >
                      <item.icon aria-hidden />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                    {item.count !== undefined && item.count > 0 && (
                      <SidebarMenuBadge
                        className={cn(
                          "top-2!",
                          active
                            ? "bg-primary-foreground/20 text-primary-foreground!"
                            : item.tone === "attention"
                              ? "bg-amber-100 text-amber-900 dark:bg-amber-400/15 dark:text-amber-200"
                              : "bg-secondary text-secondary-foreground",
                        )}
                      >
                        {item.count}
                      </SidebarMenuBadge>
                    )}
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="p-[15px] group-data-[collapsible=icon]:px-2">
        <AccountMenu />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <TooltipProvider>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset>
          <div className="mx-auto w-full max-w-[1400px] p-[15px]">
            <SidebarTrigger className="mb-[15px] -ml-1" />
            {children}
          </div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  )
}
