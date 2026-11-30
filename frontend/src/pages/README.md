# Frontend page ownership

- malek/: opportunities, NGO dashboard, admin approvals.
- ahmad/: profile, applications, applicants and decisions.
- tarek/: recommendations, volunteer dashboard (`/`).

App.jsx owns navigation and route registration.
LoginScreen.jsx preserves the initial Cognito sign-in flow.
aws-config.js configures the existing Cognito resources.

UI: Tailwind v4 + shadcn/ui (base-nova, JavaScript). Generated components
live in src/components/ui (add more with `npx shadcn@latest add <name>`).
Shared pieces: src/components (app shell, page header, opportunity row,
skills pills, date and time picker). Theme tokens are in src/index.css.
Pages keep their own API calls; only the markup uses these components.

Routes use HashRouter, e.g. /#/applications (Explore is /#/explore), so static hosting does
not need path rewrites for these routes.

Cognito groups control frontend navigation only.
The backend must independently validate tokens, roles, approval
status, and ownership on every protected operation.

Coordinate shared App.jsx changes before merging.
