// Shapes mirror the real VolunteerLink APIs (NGO backend + Volunteer backend).

export type Role = "volunteer" | "ngo" | "admin"

export type Availability = "weekdays" | "weekends" | "evenings" | "emergency"
export const AVAILABILITY: Availability[] = ["weekdays", "weekends", "evenings", "emergency"]

export type OpportunityStatus = "open" | "closed"

export interface Opportunity {
  opportunityId: string
  ngoId: string
  title: string
  description: string
  location: string
  skills: string[]
  startAt: string
  endAt: string
  capacity: number
  acceptedCount: number
  isCrisis: boolean
  status: OpportunityStatus
}

export type ApplicationStatus = "pending" | "accepted" | "rejected" | "expired"

export interface Application {
  applicationId: string
  opportunityId: string
  volunteerId: string
  message: string
  status: ApplicationStatus
  appliedAt: string
  decidedAt?: string
}

export interface Profile {
  volunteerId: string
  fullName: string
  skills: string[]
  location: string
  availability: Availability[]
  bio: string
}

export type NgoStatus = "pending" | "approved" | "rejected"

export interface Ngo {
  ngoId: string
  name: string
  description: string
  location: string
  contactEmail: string
  status: NgoStatus
  submittedAt: string
}
