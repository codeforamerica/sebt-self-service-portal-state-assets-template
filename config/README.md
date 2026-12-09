# Configuration

How this state's portal, enrollment checker and API are configured, beside
the branding in the rest of the repository.

> [!IMPORTANT]
> Apart from `state-backend.yaml`, the portal doesn't read these files yet.
> They record this state's configuration in one place, in the shape the
> portal will load once it supports state-owned configuration. Until then,
> copy values into the portal's own configuration by hand.

## Files

| File                       | Configures                                                                                     | Mirrors in the portal                                       |
| -------------------------- | ---------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `behavior.yaml`            | Sign-in method, card naming, address rules, checker flow                                       | `state.ts` and, from portal PR 878, `checkerStateConfig.ts` |
| `state-backend.yaml`       | How the API reaches the state's backend: address, sign-in, operations, field and code mappings | `SEBT.Portal.Api/state-backends/cbms.yml`                   |
| `appsettings.example.json` | The .NET API: state backend settings, sign-in, feature flags, outages, self-service rules      | `appsettings.{state}.example.json`                          |
| `portal.env.example`       | The portal web app's environment                                                               | `SEBT.Portal.Web/.env.example`                              |
| `checker.env.example`      | The enrollment checker's build environment                                                     | `SEBT.EnrollmentChecker.Web/.env.local.example`             |

`behavior.yaml` and `state-backend.yaml` are checked against the schemas in
`schemas/` when you run `npm run validate`.

## State backend

`state-backend.yaml` replaces a per-state connector. Instead of C# code built
in its own repository, the portal's API reads this file and translates its
requests and responses between the portal and the state's backend. The
backend must offer a JSON API over HTTPS.

The state owns this file, as it owns the portal's operation after handoff.
Write and review it with whoever runs the backend: it decides what the API
sends to the backend and how the portal reads the answers.

- **Where values go.** The file holds the mapping. The backend's address and
  credentials go in the API's settings, under `StateBackend` in
  `appsettings.example.json`, which the file names with its `...Ref` keys.
  Each environment can then point at its own backend, and no hostname or
  secret is committed.
- **What validation checks.** `npm run validate` checks the file's outline,
  its placeholders, and that it maps every identifier in
  `StateHouseholdId.PreferredHouseholdIdTypes`. The portal checks every
  mapping in detail when the API starts, and won't start with a bad file.
- **How to write it.** The portal's authoring guide,
  [`CONFIG-AUTHORING.md`][authoring-guide], explains every option, with
  Colorado's and DC's files as worked examples.
- **How it's deployed.** The build workflow uploads the file as the
  `state-backend-{state}` artifact. Deploy it with the API, at the path in
  `StateBackend:ConfigPath`, and turn on `use_configurable_state_backend`.

> [!NOTE]
> The portal's config-driven backend is still being proven against real
> backends; see its [ADR 0020][adr-0020]. Colorado and DC still run
> connectors.

## Secrets

Never commit a secret to this repository: not in `.env` files, not in
`appsettings`, not in workflow files.

- In the `.env.example` files, secrets appear as names with empty values.
  Validation fails if one of them has a value. Browser-facing keys, such as
  `SMARTY_EMBEDDED_KEY` and the analytics keys, aren't secret and may have
  values.
- In `appsettings.example.json`, secret values are `SECRET_...` placeholders.
- Set real values in the deployment's secret store (for example AWS Secrets
  Manager or GitHub Actions secrets) and pass them in as environment
  variables.

These secrets are needed in every deployment:

- `JWTSETTINGS__SECRETKEY`: signs session tokens, at least 32 characters
- `IDENTIFIERHASHER__SECRETKEY`: hashes identifiers such as phone numbers, at
  least 32 characters
- The database connection and PII encryption keys
- The state backend's credentials: `StateBackend__ClientId` and
  `StateBackend__ClientSecret`, or `StateBackend__ApiKey`, as
  `state-backend.yaml` names them

And for `loginMode: oidc`: the `OIDC_*` client secrets and
`OIDC_COMPLETE_LOGIN_SIGNING_KEY`.

[adr-0020]: https://github.com/codeforamerica/sebt-self-service-portal/blob/main/docs/adr/0020-config-driven-state-backend-adapter.md
[authoring-guide]: https://github.com/codeforamerica/sebt-self-service-portal/blob/main/apps/portal/src/SEBT.Portal.Infrastructure.StateBackends/CONFIG-AUTHORING.md
