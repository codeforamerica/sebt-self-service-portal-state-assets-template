# Configuration

How this state's portal, enrollment checker and API are configured, beside
the branding in the rest of the repository.

> [!IMPORTANT]
> The portal doesn't read these files yet. They record this state's
> configuration in one place, in the shape the portal will load once it
> supports state-owned configuration. Until then, copy values into the
> portal's own configuration by hand.

## Files

| File                       | Configures                                 | Mirrors in the portal                                                |
| -------------------------- | ------------------------------------------ | -------------------------------------------------------------------- |
| `behavior.yaml`            | Sign-in method, card naming, address rules, checker flow | `state.ts` and, from portal PR 878, `checkerStateConfig.ts` |
| `appsettings.example.json` | The .NET API: connector, sign-in, feature flags, outages, self-service rules | `appsettings.{state}.example.json`      |
| `portal.env.example`       | The portal web app's environment           | `SEBT.Portal.Web/.env.example`                                       |
| `checker.env.example`      | The enrollment checker's build environment | `SEBT.EnrollmentChecker.Web/.env.local.example`                      |

`behavior.yaml` is checked against `schemas/behavior.schema.json` when you run
`npm run validate`.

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
- The connector's credentials, as its README lists

And for `loginMode: oidc`: the `OIDC_*` client secrets and
`OIDC_COMPLETE_LOGIN_SIGNING_KEY`.
