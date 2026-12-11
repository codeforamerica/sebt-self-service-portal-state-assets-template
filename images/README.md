# Images

The portal and the enrollment checker will read this state's images from this
folder. Until the portal can load them from here, copy them into the portal
by hand. `state.yaml` says which file fills each slot and, for the logo and
seal, the size it's laid out at.

## Logo

| File       | Where it appears    | Size in `state.yaml`                             |
| ---------- | ------------------- | ------------------------------------------------ |
| `logo.svg` | Header of both apps | `assets.logo.width` and `height`, from `viewBox` |

The logo is required. It starts as the Summer EBT logo, the main branding in
the [state-agnostic design][figma-design]. Keep it, or replace it with the
state's own logo.

## Optional

| Slot or folder | Slots in `state.yaml`                                     | Without a file           |
| -------------- | --------------------------------------------------------- | ------------------------ |
| A seal file    | `assets.seal`: `file`, `width`, `height`, `alt`           | No seal in the footer    |
| `icons/`       | `assets.icons`: `translate`, `faqs`, `contact`            | The portal's shared icon |
| `checker/`     | `assets.checker`: `landingLogo`, `formCard`, `reviewCard`, `resultsEnrolled`, `resultsNotEnrolled`, `resultsNotEnrolledClosed`, `errorCard` | No image. The card icons are decorative; without `landingLogo`, the landing page starts at its heading |

The state-agnostic design has no seal; add one only if the state's design
does. `checker/landing-logo.svg` is the Summer EBT logo, shown above the
landing page heading as in that design.

Add a file, then name it in `state.yaml`. One file can fill several slots.

## Rules

- SVG only, under 200 KB each
- No `<script>` elements, event handler attributes, or external references

[figma-design]: https://www.figma.com/design/RDzYgipvyD34fjrmG3Mkr5/ST-MM-DD-YY-%E2%9A%AA-Enrollment-Checker---Self-Service-Portal?node-id=118-15521
