import { createContext, useContext, useMemo, useReducer, type ReactNode } from "react"
import * as mock from "@/data/mock"
import type { Application, Ngo, Opportunity, Profile, Role } from "@/data/types"

// The demo clock is fixed so the sample dates always read as upcoming.
export const NOW = new Date("2026-11-30T12:00:00Z")

export type Page =
  | "dashboard"
  | "explore"
  | "recommendations"
  | "applications"
  | "profile"
  | "applicants"
  | "approvals"
  | "opportunity"

interface State {
  role: Role | null
  email: string
  /** The signed-in volunteer and NGO ids (a new account gets a fresh id). */
  volunteerId: string
  ngoId: string
  page: Page
  ngos: Ngo[]
  opportunities: Opportunity[]
  applications: Application[]
  volunteers: Profile[]
  focusOpportunityId: string | null
  /** The opportunity open on the detail page, and the page to go back to. */
  viewOpportunityId: string | null
  backPage: Page
}

type Action =
  | { type: "signIn"; role: Role; email: string; isNew?: boolean }
  | { type: "signOut" }
  | { type: "go"; page: Page; focusOpportunityId?: string }
  | { type: "view"; opportunityId: string }
  | { type: "apply"; opportunityId: string; message: string }
  | { type: "decide"; applicationId: string; decision: "accepted" | "rejected" }
  | { type: "saveProfile"; profile: Profile }
  | { type: "saveOpportunity"; opportunity: Opportunity }
  | { type: "closeOpportunity"; opportunityId: string }
  | { type: "registerNgo"; ngo: Omit<Ngo, "ngoId" | "status" | "submittedAt"> }
  | { type: "decideNgo"; ngoId: string; status: "approved" | "rejected" }

const initial: State = {
  role: null,
  email: "",
  volunteerId: mock.ME_VOLUNTEER,
  ngoId: mock.ME_NGO,
  page: "dashboard",
  ngos: mock.ngos,
  opportunities: mock.opportunities,
  applications: mock.applications,
  volunteers: mock.volunteers,
  focusOpportunityId: null,
  viewOpportunityId: null,
  backPage: "dashboard",
}

function reducer(s: State, a: Action): State {
  switch (a.type) {
    case "signIn":
      return {
        ...s,
        role: a.role,
        email: a.email,
        volunteerId: a.isNew ? "vol-new" : mock.ME_VOLUNTEER,
        ngoId: a.isNew ? "ngo-new" : mock.ME_NGO,
        page: a.role === "admin" ? "approvals" : "dashboard",
      }
    case "signOut":
      return { ...s, role: null, email: "" }
    case "go":
      return { ...s, page: a.page, focusOpportunityId: a.focusOpportunityId ?? s.focusOpportunityId }
    case "view":
      return {
        ...s,
        page: "opportunity",
        viewOpportunityId: a.opportunityId,
        backPage: s.page === "opportunity" ? s.backPage : s.page,
      }
    case "apply":
      return {
        ...s,
        applications: [
          {
            applicationId: `app-${Date.now()}`,
            opportunityId: a.opportunityId,
            volunteerId: s.volunteerId,
            message: a.message,
            status: "pending",
            appliedAt: new Date().toISOString(),
          },
          ...s.applications,
        ],
      }
    case "decide": {
      const app = s.applications.find((x) => x.applicationId === a.applicationId)
      if (!app || app.status !== "pending") return s
      return {
        ...s,
        applications: s.applications.map((x) =>
          x.applicationId === a.applicationId
            ? { ...x, status: a.decision, decidedAt: new Date().toISOString() }
            : x,
        ),
        opportunities:
          a.decision === "accepted"
            ? s.opportunities.map((o) =>
                o.opportunityId === app.opportunityId ? { ...o, acceptedCount: o.acceptedCount + 1 } : o,
              )
            : s.opportunities,
      }
    }
    case "saveProfile": {
      const exists = s.volunteers.some((v) => v.volunteerId === a.profile.volunteerId)
      return {
        ...s,
        volunteers: exists
          ? s.volunteers.map((v) => (v.volunteerId === a.profile.volunteerId ? a.profile : v))
          : [...s.volunteers, a.profile],
      }
    }
    case "saveOpportunity": {
      const exists = s.opportunities.some((o) => o.opportunityId === a.opportunity.opportunityId)
      return {
        ...s,
        opportunities: exists
          ? s.opportunities.map((o) => (o.opportunityId === a.opportunity.opportunityId ? a.opportunity : o))
          : [a.opportunity, ...s.opportunities],
      }
    }
    case "closeOpportunity":
      return {
        ...s,
        opportunities: s.opportunities.map((o) =>
          o.opportunityId === a.opportunityId ? { ...o, status: "closed" } : o,
        ),
      }
    case "registerNgo":
      return {
        ...s,
        ngos: [
          ...s.ngos.filter((n) => n.ngoId !== s.ngoId),
          { ...a.ngo, ngoId: s.ngoId, status: "pending", submittedAt: new Date().toISOString() },
        ],
      }
    case "decideNgo":
      return { ...s, ngos: s.ngos.map((n) => (n.ngoId === a.ngoId ? { ...n, status: a.status } : n)) }
  }
}

const Ctx = createContext<{ state: State; dispatch: React.Dispatch<Action> } | null>(null)

export function StoreProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(reducer, initial)
  const value = useMemo(() => ({ state, dispatch }), [state])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useStore() {
  const ctx = useContext(Ctx)
  if (!ctx) throw new Error("useStore must be used inside StoreProvider")
  return ctx
}
