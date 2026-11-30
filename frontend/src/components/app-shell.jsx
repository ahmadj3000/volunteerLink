import { NavLink, useLocation } from 'react-router-dom'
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
} from 'lucide-react'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'

// Same role rules as before: Cognito groups only decide what the menu shows.
// Every backend route still checks the token, role and ownership itself.
function navFor({ isVolunteer, isNgo, isAdmin }) {
  const items = []
  if (isVolunteer) items.push({ to: '/', label: 'Dashboard', icon: LayoutDashboardIcon, end: true })
  items.push({ to: '/explore', label: 'Explore opportunities', icon: CompassIcon })
  if (isVolunteer) {
    items.push(
      { to: '/recommendations', label: 'Recommended for you', icon: SparklesIcon },
      { to: '/applications', label: 'My applications', icon: BookmarkCheckIcon },
      { to: '/profile', label: 'My profile', icon: UserRoundIcon },
    )
  }
  if (isNgo) {
    items.push(
      { to: '/ngo', label: 'NGO dashboard', icon: LayoutDashboardIcon },
      { to: '/applicants', label: 'Review applicants', icon: UsersRoundIcon },
    )
  }
  if (isAdmin) items.push({ to: '/admin', label: 'NGO approvals', icon: ShieldCheckIcon })
  return items
}

function isActive(pathname, item) {
  // A detail page belongs to Explore in the menu.
  if (item.to === '/explore' && pathname.startsWith('/opportunities/')) return true
  return item.end ? pathname === item.to : pathname === item.to || pathname.startsWith(`${item.to}/`)
}

function AccountMenu({ email, groups, busy, onSignOut }) {
  const { isMobile } = useSidebar()
  const roles = groups.length ? groups.map((g) => (g === 'ngo' ? 'NGO' : g[0].toUpperCase() + g.slice(1))).join(', ') : 'No role assigned'

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton size="lg" className="data-popup-open:bg-sidebar-accent" />}>
            <Avatar className="size-8 rounded-lg">
              <AvatarFallback className="rounded-lg bg-secondary text-secondary-foreground">
                {email.slice(0, 1).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <span className="grid flex-1 gap-0.5 text-left leading-tight">
              <span className="truncate text-sm font-medium">{email}</span>
              <span className="truncate text-xs text-muted-foreground">{roles}</span>
            </span>
            <ChevronsUpDownIcon className="ml-auto" aria-hidden />
          </DropdownMenuTrigger>
          <DropdownMenuContent side={isMobile ? 'bottom' : 'right'} align="end" className="min-w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="grid gap-0.5">
                <span className="truncate text-sm font-medium text-foreground">{email}</span>
                <span className="text-xs font-normal">{roles}</span>
              </DropdownMenuLabel>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem disabled={busy} onClick={onSignOut}>
              <LogOutIcon aria-hidden />
              {busy ? 'Signing out…' : 'Sign out'}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

function AppSidebar({ roles, email, groups, busy, onSignOut }) {
  const { pathname } = useLocation()
  const { setOpenMobile } = useSidebar()
  const nav = navFor(roles)

  return (
    <Sidebar collapsible="icon">
      <SidebarHeader className="p-[15px] pb-2 group-data-[collapsible=icon]:px-2">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<NavLink to="/" onClick={() => setOpenMobile(false)} />}>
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
              {nav.map((item) => (
                <SidebarMenuItem key={item.to}>
                  <SidebarMenuButton
                    isActive={isActive(pathname, item)}
                    tooltip={item.label}
                    className="h-9 data-active:bg-primary data-active:text-primary-foreground data-active:shadow-sm"
                    render={<NavLink to={item.to} end={item.end} onClick={() => setOpenMobile(false)} />}
                  >
                    <item.icon aria-hidden />
                    <span>{item.label}</span>
                  </SidebarMenuButton>
                </SidebarMenuItem>
              ))}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter className="p-[15px] group-data-[collapsible=icon]:px-2">
        <AccountMenu email={email} groups={groups} busy={busy} onSignOut={onSignOut} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

export function AppShell({ roles, email, groups, busy, onSignOut, children }) {
  return (
    <TooltipProvider>
      <SidebarProvider>
        <AppSidebar roles={roles} email={email} groups={groups} busy={busy} onSignOut={onSignOut} />
        <SidebarInset>
          <div className="mx-auto grid w-full max-w-[1400px] gap-[15px] p-[15px]">
            <SidebarTrigger className="-ml-1" />
            {children}
          </div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  )
}
