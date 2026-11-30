# Images

The portal and the enrollment checker will read this state's images from this
folder. Until the portal can load them from here, copy them into the portal
by hand. `state.yaml` says which file fills each slot and, for the logo and
seal, the size it's laid out at.

## Required

| File       | Where it appears    | Size in `state.yaml`                             |
| ---------- | ------------------- | ------------------------------------------------ |
| `logo.svg` | Header of both apps | `assets.logo.width` and `height`, from `viewBox` |
| `seal.svg` | Footer of both apps | `assets.seal.width` and `height`, from `viewBox` |

The files here now are placeholders. Once `scripts/init.sh` has run,
validation fails until both are replaced.

## Optional

| Folder     | Slots in `state.yaml`                                     | Without a file           |
| ---------- | --------------------------------------------------------- | ------------------------ |
| `icons/`   | `assets.icons`: `translate`, `faqs`, `contact`            | The portal's shared icon |
| `checker/` | `assets.checker`: `landingLogo`, `formCard`, `reviewCard`, `resultsEnrolled`, `resultsNotEnrolled`, `resultsNotEnrolledClosed`, `errorCard` | No image. The card icons are decorative; without `landingLogo`, the landing page starts at its heading |

Add a file, then name it in `state.yaml`. One file can fill several slots.

## Rules

- SVG only, under 200 KB each
- No `<script>` elements, event handler attributes, or external references
