// Demo stand-in for the real matcher. The live app embeds the profile and each
// opportunity with Amazon Titan (512 numbers) and ranks by cosine similarity.
// Here a word-overlap score in the same 0 to 1 range keeps the demo offline.
import type { Availability, Opportunity, Profile } from "@/data/types"

function words(parts: string[]): Set<string> {
  return new Set(
    parts
      .join(" ")
      .toLowerCase()
      .split(/[^a-z]+/)
      .filter((w) => w.length > 2),
  )
}

export function profileIsEmpty(p: Profile | undefined): boolean {
  return !p || (p.skills.length === 0 && !p.bio.trim())
}

/** Same rule as the backend: the availability words an opportunity's start fits, in Beirut time. */
export function slotOf(startAt: string): Availability[] {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Beirut",
    weekday: "short",
    hour: "numeric",
    hourCycle: "h23",
  }).formatToParts(new Date(startAt))
  const day = parts.find((p) => p.type === "weekday")?.value ?? ""
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0)
  const words: Availability[] = [day === "Sat" || day === "Sun" ? "weekends" : "weekdays"]
  if (hour >= 17) words.push("evenings")
  return words
}

export function availabilityFits(profile: Profile, opp: Opportunity): boolean {
  const wanted: Availability[] = profile.availability.filter((a) => a !== "emergency")
  if (wanted.length === 0) return true
  const slot = slotOf(opp.startAt)
  return wanted.includes(slot[0]) || (slot.includes("evenings") && wanted.includes("evenings"))
}

export function score(profile: Profile, opp: Opportunity): number {
  const a = words([...profile.skills, ...profile.skills, profile.bio, profile.location])
  const b = words([...opp.skills, ...opp.skills, opp.title, opp.description, opp.location])
  let shared = 0
  a.forEach((w) => b.has(w) && shared++)
  const cosine = shared / Math.sqrt(Math.max(a.size, 1) * Math.max(b.size, 1))
  const crisisBonus = opp.isCrisis && profile.availability.includes("emergency") ? 0.06 : 0
  const raw = Math.min(0.93, 0.3 + cosine * 1.15 + crisisBonus)
  // Outside the volunteer's availability: lowered, like the backend's AVAILABILITY_MISMATCH.
  return availabilityFits(profile, opp) ? raw : raw * 0.85
}

export function isRecommendable(opp: Opportunity, now: Date): boolean {
  return opp.status === "open" && new Date(opp.startAt) > now
}
