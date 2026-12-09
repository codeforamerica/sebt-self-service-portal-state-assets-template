# SEBT Portal State Assets Template

A starting point for a state's own copy of the files that make Code for
America's [Summer EBT self-service portal][portal] and enrollment checker its
own: design tokens, copy, styles, images and configuration.

Every file starts with generic, unbranded defaults. A state changes what it
needs and leaves the rest. Nothing here is branded for any one state; a few
comments name a state's setup as an example.

## How it fits together

```mermaid
flowchart LR
  subgraph cfa["Code for America infrastructure"]
    portal["SEBT portal + checker repository<br/>(code and generic defaults)"]
    template["This template"]
  end
  subgraph state["State infrastructure (AWS, Azure, etc.)"]
    assets["State's assets repository*"]
    build["State's build workflow"]
    app["State's deployed portal<br/>and checker"]
  end
  template -. "Use this template" .-> assets
  assets -- "overrides" --> portal
  build -- "checks out code" --> portal
  build -- "builds with its files" --> assets
  build -- "deploys" --> app
```

\* The state's repository holds build, environment, sign-in and feature-flag
configuration as well as branding and copy.

The portal repository is the shared engine. A state's repository holds only
the state's own files. The state's build workflow checks out the portal,
builds it with those files, and deploys the result to the state's hosting.

The generic defaults are coming to the portal repository in
[portal pull request 878][pr-878], which isn't merged yet:

- `packages/design-system/design/shared.json`, the generic theme. This
  template's `tokens/` file is a copy of it.
- `packages/design-system/content/shared.csv`, the generic copy, and the code
  that layers a state's copy over it.

They may move to a repository of their own later. The look they give follows
the [state-agnostic design][figma-design] in Figma, and
[portal pull request 880][pr-880] adds an unbranded demo state built from
them.

## Get started

1. On GitHub, select **Use this template** to create the state's repository.
1. Clone it, then set the state code. It must match the code in the portal's
   `STATE_CODES`:

    ```bash
    scripts/init.sh co
    ```

1. Install the validator and run it. It lists everything left to replace:

    ```bash
    npm ci
    npm run validate
    ```

1. Work through the list: names and links in `state.yaml`, the example rows
   in `content/`, and the placeholders in `config/`. The logo in `images/`
   starts as the Summer EBT logo; replace it only if the state's design
   calls for its own.
1. Ask Code for America to add the state code to the portal, if it isn't
   there yet. The build fails for a code the portal doesn't know.

## What's here

| Path                        | What it controls                                            | How it overrides the defaults                     | Portal reads it                   |
| --------------------------- | ----------------------------------------------------------- | ------------------------------------------------- | --------------------------------- |
| `tokens/{state}.json`       | Colors, fonts, buttons, spacing                             | Replaces the generic theme as a whole file        | Yes                               |
| `content/{language}.csv`    | Every piece of copy, one file per language                  | Row by row: each row replaces one default string  | Planned                           |
| `styles/_{state}.scss`      | Styles tokens can't express                                 | Added after the shared styles                     | Planned                           |
| `images/`                   | Logo, seal, icons, checker artwork                          | The logo is required; everything else is optional | Planned                           |
| `state.yaml`                | Names, links, image sizes, a few utility classes            | Required for every state                          | Planned                           |
| `config/`                   | Sign-in, behavior, feature flags, API settings, environment | See [`config/README.md`][config-readme]           | Planned                           |
| `config/state-backend.yaml` | How the API reaches the state's backend                     | Replaces a per-state connector                    | Yes, at `StateBackend:ConfigPath` |

"Planned" means the file has its final shape, but the portal needs a change
to load it from this repository. Until then, copy those values into the
portal by hand.

### Design tokens

`tokens/{state}.json` starts as a copy of the portal's generic theme. It uses
the format that [Tokens Studio][tokens-studio] exports from Figma, so a
designer can sync it from Figma or anyone can edit it by hand.

The portal uses this file instead of its generic theme, never merged with it.
So a later change to the generic theme doesn't reach this state until it's
copied here. The fonts named in `theme-font-type-sans` and
`theme-font-type-serif` must be ones the portal hosts; validation warns
otherwise.

### Copy

`content/` holds one file per language: `en.csv`, `es.csv`, and `am.csv` for
a state that offers Amharic. Each lists only the strings this state changes.
Every other string comes from the portal's generic copy, `shared.csv` (see
[How it fits together](#how-it-fits-together)). Until that's merged, a string
with no row here has no text.

- Each file starts with the header `source,target`. In each row, `source`
  is the key and `target` is the text.
- The key names the string to replace, using the portal's key names, such as
  `S1 - Disclaimer - Title`. Keep the ` - ` between parts; capital letters
  and extra spaces within a part don't matter.
- A row with text replaces the default in that language only.
- A row with empty text isn't translated yet, so that language shows the
  default. Weblate writes untranslated strings this way.
- `en.csv` lists every string this state changes, in any language. To change
  only the Spanish, add the string to `en.csv` with the default English text.
- `!N/A!` as the English text marks a string this state doesn't use. The
  portal leaves it out instead of using the default. In another language,
  `!N/A!` leaves the string out of that language only.

The files start with two example strings that explain these rules on the
page where they appear. Validation fails until they're changed or deleted.

[Weblate][weblate] will manage these files: translators edit copy there, and
Weblate opens pull requests here. Set up its component with:

- **File format:** CSV file
- **File mask:** `content/*.csv`
- **Monolingual base language file:** `content/en.csv`
- **Template for new translations:** `content/en.csv`
- **Language filter:** `^(en|es|am)$`, the languages the portal supports.
  Keep it in step with `LANGUAGE_NAMES` in `scripts/validate.mjs`.

The portal's build doesn't read these files yet. Its content merge in
[portal pull request 878][pr-878] reads one file with a column per language,
so it needs a change to read one file per language and to treat empty text
as the default.

### Images

See [`images/README.md`][images-readme] for each slot, its size and the rules
for SVG files.

## Checks and builds

- **Validate** (`.github/workflows/validate.yaml`) runs `npm run validate` on
  pushes to `main` and on every pull request. In the uninitialized template
  it checks structure only.
- **Build and deploy** (`.github/workflows/build.yaml`) builds the portal and
  enrollment checker with this state's files and uploads the output, along
  with `config/state-backend.yaml` for the API. Its deploy job is a stub:
  fill in your hosting's steps, then set the repository variable
  `DEPLOY_ENABLED` to `true`. It also uses the variables `PORTAL_URL` and
  `APPLICATION_URL`.

The build workflow uses the same Node.js and pnpm versions as the portal.
Keep them in step when the portal upgrades.

## Secrets

Never commit a secret to this repository. Keep secrets in GitHub Actions
secrets or your cloud's secret store. [`config/README.md`][config-readme]
lists the ones a deployment needs.

[config-readme]: config/README.md
[figma-design]: https://www.figma.com/design/RDzYgipvyD34fjrmG3Mkr5/ST-MM-DD-YY-%E2%9A%AA-Enrollment-Checker---Self-Service-Portal?node-id=118-15521
[images-readme]: images/README.md
[portal]: https://github.com/codeforamerica/sebt-self-service-portal
[pr-878]: https://github.com/codeforamerica/sebt-self-service-portal/pull/878
[pr-880]: https://github.com/codeforamerica/sebt-self-service-portal/pull/880
[tokens-studio]: https://tokens.studio/
[weblate]: https://weblate.org/
