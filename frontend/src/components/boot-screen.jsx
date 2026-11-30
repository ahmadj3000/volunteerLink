/**
 * Full-screen loader while Amplify restores the Cognito session.
 * Same brand mark as the sidebar, so the hand-off into the app feels continuous.
 */
export function BootScreen({ label = 'Opening VolunteerLink…' }) {
  return (
    <div className="grid min-h-[100dvh] place-items-center bg-background p-[15px]">
      <div className="vl-boot grid justify-items-center gap-[15px]" role="status" aria-live="polite">
        <span className="grid size-14 place-items-center rounded-[14px] bg-primary text-xl font-semibold tracking-[-0.02em] text-primary-foreground shadow-sm shadow-primary/30">
          VL
        </span>
        <div className="grid justify-items-center gap-1">
          <p className="text-lg leading-tight font-semibold tracking-[-0.01em]">
            Volunteer<span className="text-primary">Link</span>
          </p>
          <p className="text-sm text-muted-foreground">{label}</p>
        </div>
        <div className="vl-boot-track h-1 w-40 rounded-full bg-secondary" aria-hidden>
          <span className="vl-boot-sweep" />
        </div>
      </div>
    </div>
  )
}
