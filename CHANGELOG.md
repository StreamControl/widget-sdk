# Changelog

Every release of `@streamcontrol/widget-sdk` (named `@streamcontrol/component-sdk` up to 1.0.1). StreamControl serves the newest release of a major
version to every widget, so each entry says what widgets get. Versions follow
[semantic versioning](https://semver.org).

## 1.2.0 - 2026-12-22

A widget can tell StreamControl what it plays.

- `ctx.reportPlayback({ event, id, state, durationMs })` reports that a stream event, such as a TTS message,
  began (`"started"`) or finished (`"ended"`) playing. StreamControl uses it to show what plays on stream.
- The page hears it as the new `playback` message; `ComponentFrameHost` passes it to `onPlayback`.
- The `tts` event's `id` is now documented.
- Nothing breaks: a widget that does not report keeps working, and an older page ignores the message.

## 1.1.0 - 2026-12-22

The SDK is now the widget SDK, to match what StreamControl calls widgets.

- The package is `@streamcontrol/widget-sdk`, and the repository is `StreamControl/widget-sdk`.
- `defineWidget` declares a widget; `WidgetContext`, `WidgetOptions` and the other `Widget*` types name
  the same types as before.
- Nothing breaks: `import ... from "@streamcontrol/component-sdk"` and `defineComponent` keep working in
  every 1.x release.
- The test page is saved as `widget-test.html`.

## 1.0.1 - 2026-12-22

Nothing changes for widgets. The first release published from GitHub Actions, with npm provenance
that links the package to this repository's source.

## 1.0.0 - 2026-12-22

The first public release: the SDK StreamControl widgets already run on.

- `defineComponent(methods, { onChange, onEvent })`.
- `ctx.fields`, `ctx.size`, `ctx.audio`, `ctx.timer`, `ctx.asset()` and `ctx.queue()`.
- `richTextToHtml`, `timerMs` and `formatTimerMs`.
- Protocol `streamcontrol.component/1`.
