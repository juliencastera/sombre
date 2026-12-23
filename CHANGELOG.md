# Changelog

## [1.1.1](https://github.com/juliencastera/sombre/compare/v1.1.0...v1.1.1) (2026-12-23)


### Bug Fixes

* **engine:** canvas, embedded content and 27 compatibility bugs ([6b81232](https://github.com/juliencastera/sombre/commit/6b8123278f4aed84b022caad84fb6bc0b1354c40))
* **engine:** fix 27 bugs found in a compatibility audit ([2cfcdd8](https://github.com/juliencastera/sombre/commit/2cfcdd8c49be5245b2c76ad402d73857a578164b))
* **engine:** ignore canvas and turn embedded content off with the page ([af8b90b](https://github.com/juliencastera/sombre/commit/af8b90bbb655bcc344a3a082304666127f2ee0ff))
* move the default shortcut to Alt+Shift+S for Chrome 160 ([769e3d3](https://github.com/juliencastera/sombre/commit/769e3d3ffad6ac4708d91ae3a0b957c579d3542f))

## [1.1.0](https://github.com/juliencastera/sombre/compare/v1.0.2...v1.1.0) (2026-11-01)


### Features

* add a schedule mode ([9167291](https://github.com/juliencastera/sombre/commit/9167291d08fce945a3452832f7256d16e88da499))
* add an option to dim images ([1c82c76](https://github.com/juliencastera/sombre/commit/1c82c765a9c182c9221a0617be0f741b1f435202))
* ask why on uninstall ([e8a94ea](https://github.com/juliencastera/sombre/commit/e8a94ea4bde2cbe090ef6f37054cbc6912bc50d5))
* grey out the toolbar icon where Sombre is off ([352fbdc](https://github.com/juliencastera/sombre/commit/352fbdc913e55dd762bc83ac69dee221d04980e1))
* let users pick the tone of dark surfaces ([c7f91f5](https://github.com/juliencastera/sombre/commit/c7f91f5338d743e4162d46b77b12e91247547f69))
* **manifest:** put the main keywords in the store name ([9fd682b](https://github.com/juliencastera/sombre/commit/9fd682bc6113dad6e473e014d21ad9798fe090a6))
* open a welcome page on first install ([8f9614d](https://github.com/juliencastera/sombre/commit/8f9614d4aa00efd537b60d61c7433b567c74d741))
* **popup:** ask once for a store review after two weeks ([cdfe87d](https://github.com/juliencastera/sombre/commit/cdfe87d965a1517ae7286d805ebd842d0d1cd893))


### Bug Fixes

* **engine:** darken var() backgrounds split by a later longhand ([e2b8288](https://github.com/juliencastera/sombre/commit/e2b82880eb646068e5667d4596a96aa6e4c63d03))
* **engine:** invert pictures the site marks for dark mode ([4a6306d](https://github.com/juliencastera/sombre/commit/4a6306d0364172f1a9d7ec14ad55b0cfdda50c02))
* **engine:** leave icons alone where the page inverts them itself ([0d2dcf2](https://github.com/juliencastera/sombre/commit/0d2dcf20d753d4d64913037c6b302b0b72611867))
* **engine:** show pictures whose gallery is blended into the card ([2b628af](https://github.com/juliencastera/sombre/commit/2b628af6e4fe77ca922d8be5c28ef5681884a654))

## [1.0.2](https://github.com/juliencastera/sombre/compare/v1.0.1...v1.0.2) (2026-10-30)


### Bug Fixes

* **engine:** answer frames through a private port ([b227580](https://github.com/juliencastera/sombre/commit/b227580cf173b6d7477e8f001ece423596dd5fc4))
* **engine:** darken Bootstrap's comma-separated channel variables ([e954bdc](https://github.com/juliencastera/sombre/commit/e954bdc1db16a99f76cfb73b4862f32bbfce5314))
* **engine:** give wide outlines the background role ([7e0578a](https://github.com/juliencastera/sombre/commit/7e0578a7ee1ae6473a4f4cb5b2b00ceedef8e960))
* **engine:** keep every color of logos that carry their own backdrop ([a9ff402](https://github.com/juliencastera/sombre/commit/a9ff4025e9bd9a16fd927b237d991e163a2d1d25))
* **engine:** keep logo colors drawn in an SVG's own stylesheet ([63f6999](https://github.com/juliencastera/sombre/commit/63f69998d898ac8c1bdb9070be628284736457fd))
* **engine:** keep transparent iframes see-through ([23a5501](https://github.com/juliencastera/sombre/commit/23a5501b95c67d14d2ec5457e2a5d4cd250d5558))
* **engine:** leave the canvas to &lt;body&gt; when the page paints it ([0cfe9b6](https://github.com/juliencastera/sombre/commit/0cfe9b6f321e6e4a1edce95d322aa3c8bd30057c))
* **engine:** lighten faint tinted overlays and keep colored glows vivid ([5bd74da](https://github.com/juliencastera/sombre/commit/5bd74da73a93b5404b0e4362043614aec77afecd))
* **engine:** show pictures blended into light cards ([8ee39c0](https://github.com/juliencastera/sombre/commit/8ee39c02d9e6940a5ccfbd480c287409ebdc0bf3))
* **engine:** treat inline SVG paints as artwork ([24e93a5](https://github.com/juliencastera/sombre/commit/24e93a58080a0050b3f3a4b5fd39307903a48373))

## [1.0.1](https://github.com/juliencastera/sombre/compare/v1.0.0...v1.0.1) (2026-10-27)


### Bug Fixes

* **manifest:** require Chrome 137 and link the project homepage ([245a146](https://github.com/juliencastera/sombre/commit/245a14643a6a944b1ec6e111f196c4faf13a5913))

## 1.0.0 (2026-10-28)

First release.

### Features

- **Dark mode without a white flash**: a base layer is injected before first paint, then every
  page stylesheet gets a dark mirror with role-based colors (backgrounds, text, borders,
  shadows) computed in OKLCH.
- **Dynamic pages**: cross-origin stylesheets (fetched by the background), `<style>` and
  `<link>` added later, CSS-in-JS (`insertRule`, constructed sheets), open shadow roots, inline
  styles, SVG and legacy color attributes, Tailwind and shadcn/ui color variables.
- **Guaranteed text contrast**: an APCA floor per contrast level (Soft, Standard, High), at rule
  level and on the rendered text.
- **Native dark themes**: sites with their own dark theme are detected or switched to it, and
  only their light leftovers are fixed.
- **Speed**: per-site cache of stylesheet mirrors, instant toggle with a View Transition.
- **Popup and options page** in English and French: global mode (auto, dark, light), per-site
  exceptions, contrast level, keyboard shortcut (Alt+Shift+D).
- **Site fixes**: an element picker (keep original, invert, force dark), a signed shared fix
  list refreshed daily, and a "Report this site" link.
- **Dark icons**: dark icons on transparent backgrounds are inverted, as in Dark Reader, and
  `mask-image` icons are drawn in a light ink.
