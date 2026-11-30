import { useState, type FormEvent } from "react"
import { Building2Icon, HandHeartIcon } from "lucide-react"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { cn } from "@/lib/utils"
import type { Role } from "@/data/types"
import { useStore } from "@/store"

const demoAccounts: Record<Role, string> = {
  volunteer: "rana.haddad@example.com",
  ngo: "team@cedarrelief.example",
  admin: "admin@volunteerlink.example",
}

function Field({ id, label, ...props }: { id: string; label: string } & React.ComponentProps<typeof Input>) {
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...props} />
    </div>
  )
}

function SignIn() {
  const { dispatch } = useStore()
  const [role, setRole] = useState<Role>("volunteer")
  const [email, setEmail] = useState(demoAccounts.volunteer)

  function submit(e: FormEvent) {
    e.preventDefault()
    dispatch({ type: "signIn", role, email })
  }

  return (
    <form onSubmit={submit} className="grid gap-4">
      <div className="grid gap-2">
        <Label htmlFor="demo-role">Demo account</Label>
        <Select
          value={role}
          onValueChange={(v) => {
            setRole(v as Role)
            setEmail(demoAccounts[v as Role])
          }}
        >
          <SelectTrigger id="demo-role" className="w-full">
            <SelectValue>{(v: Role) => ({ volunteer: "Volunteer", ngo: "NGO", admin: "Admin" })[v]}</SelectValue>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="volunteer">Volunteer</SelectItem>
            <SelectItem value="ngo">NGO</SelectItem>
            <SelectItem value="admin">Admin</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <Field id="signin-email" label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      <Field id="signin-password" label="Password" type="password" defaultValue="demo-password" required />
      <Button type="submit" size="lg" className="mt-1">
        Sign in
      </Button>
    </form>
  )
}

function SignUp() {
  const { dispatch } = useStore()
  const [type, setType] = useState<"volunteer" | "ngo">("volunteer")
  const [email, setEmail] = useState("")
  const [step, setStep] = useState<"details" | "code">("details")
  const [code, setCode] = useState("")

  if (step === "code") {
    return (
      <form
        className="grid gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          dispatch({ type: "signIn", role: type, email, isNew: true })
        }}
      >
        <p className="text-sm text-muted-foreground">
          We emailed a 6-digit code to <span className="font-medium text-foreground">{email}</span>. In this demo any 6
          digits work.
        </p>
        <Field
          id="signup-code"
          label="Confirmation code"
          inputMode="numeric"
          pattern="[0-9]{6}"
          maxLength={6}
          required
          value={code}
          onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))}
        />
        <Button type="submit" size="lg">
          Confirm account
        </Button>
        <Button type="button" variant="ghost" onClick={() => setStep("details")}>
          Back
        </Button>
      </form>
    )
  }

  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault()
        setStep("code")
      }}
    >
      <fieldset className="grid gap-2">
        <legend className="mb-2 text-sm font-medium">Account type</legend>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              { value: "volunteer", label: "Volunteer", hint: "Find and apply", icon: HandHeartIcon },
              { value: "ngo", label: "NGO", hint: "Post and review", icon: Building2Icon },
            ] as const
          ).map((o) => (
            <label
              key={o.value}
              className={cn(
                "flex cursor-pointer flex-col gap-1 rounded-[10px] border p-3 transition-colors has-focus-visible:ring-3 has-focus-visible:ring-ring/50",
                type === o.value ? "border-primary bg-secondary" : "hover:bg-muted",
              )}
            >
              <input
                type="radio"
                name="account-type"
                value={o.value}
                checked={type === o.value}
                onChange={() => setType(o.value)}
                className="sr-only"
              />
              <o.icon className="size-4 text-primary" aria-hidden />
              <span className="text-sm font-medium">{o.label}</span>
              <span className="text-xs text-muted-foreground">{o.hint}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Field id="signup-email" label="Email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
      <Field id="signup-password" label="Password" type="password" minLength={8} required />
      <p className="-mt-2 text-xs text-muted-foreground">At least 8 characters.</p>
      <Button type="submit" size="lg">
        Create account
      </Button>
    </form>
  )
}

export function AuthPage() {
  return (
    <div className="grid min-h-[100dvh] lg:grid-cols-[1.1fr_1fr]">
      <section className="band-texture hidden flex-col justify-between p-10 text-band-foreground lg:flex">
        <p className="text-xl font-semibold tracking-tight">VolunteerLink</p>
        <div className="max-w-md">
          <h1 className="text-4xl font-semibold leading-tight tracking-tight">Your time can make a difference.</h1>
          <p className="mt-3 text-band-foreground/80">
            Connect with local NGOs across Lebanon and put your skills where they are needed.
          </p>
        </div>
        <p className="text-sm text-band-foreground/70">Demo build with sample data. Nothing is sent to AWS.</p>
      </section>

      <section className="flex items-center justify-center p-4 md:p-10">
        <Card className="w-full max-w-md">
          <CardHeader>
            <CardTitle className="text-xl lg:hidden">VolunteerLink</CardTitle>
            <CardDescription>Sign in, or create a volunteer or NGO account.</CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs defaultValue="signin">
              <TabsList className="mb-5 w-full">
                <TabsTrigger value="signin">Sign in</TabsTrigger>
                <TabsTrigger value="signup">Create account</TabsTrigger>
              </TabsList>
              <TabsContent value="signin">
                <SignIn />
              </TabsContent>
              <TabsContent value="signup">
                <SignUp />
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </section>
    </div>
  )
}
