import { Toaster } from "@/components/ui/sonner"
import { AppShell } from "@/components/app-shell"
import { ApprovalsPage } from "@/pages/admin"
import { OpportunityPage } from "@/pages/opportunity"
import { AuthPage } from "@/pages/auth"
import { ApplicantsPage, NgoDashboard } from "@/pages/ngo"
import {
  ApplicationsPage,
  ExplorePage,
  ProfilePage,
  RecommendationsPage,
  VolunteerDashboard,
} from "@/pages/volunteer"
import { StoreProvider, useStore, type Page } from "@/store"
import type { Role } from "@/data/types"

const allowed: Record<Role, Page[]> = {
  volunteer: ["dashboard", "explore", "recommendations", "applications", "profile", "opportunity"],
  ngo: ["dashboard", "explore", "applicants", "opportunity"],
  admin: ["approvals", "explore", "opportunity"],
}

function Screen() {
  const { state } = useStore()
  if (!state.role) return <AuthPage />

  const page = allowed[state.role].includes(state.page) ? state.page : allowed[state.role][0]
  const view = (() => {
    switch (page) {
      case "dashboard":
        return state.role === "ngo" ? <NgoDashboard /> : <VolunteerDashboard />
      case "explore":
        return <ExplorePage />
      case "recommendations":
        return <RecommendationsPage />
      case "applications":
        return <ApplicationsPage />
      case "profile":
        return <ProfilePage key={state.volunteerId} />
      case "applicants":
        return <ApplicantsPage />
      case "approvals":
        return <ApprovalsPage />
      case "opportunity":
        return <OpportunityPage key={state.viewOpportunityId} />
    }
  })()

  return (
    <AppShell>
      <div key={page === "opportunity" ? `opp-${state.viewOpportunityId}` : page} className="animate-in fade-in-0 slide-in-from-bottom-1 duration-300">
        {view}
      </div>
    </AppShell>
  )
}

export default function App() {
  return (
    <StoreProvider>
      <Screen />
      <Toaster position="bottom-right" />
    </StoreProvider>
  )
}
