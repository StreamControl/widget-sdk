# Contributing

Issues and pull requests are welcome: a bug, a missing piece of the context, a clearer example.

## Before you start

- Open an issue first for anything bigger than a fix, so we can agree on it before you write code.
- Some features need StreamControl itself to change, for example a new field type, new data in `ctx`
  or a new stream event. The SDK can only offer them once StreamControl sends them, so such a pull
  request waits for that work. Say in the issue what you need, and we plan both sides together.

## A pull request

- Keep every change backward compatible: StreamControl serves the newest release to every widget at
  once. A change that breaks an existing widget goes into the next major version.
- `installComponentSdk`, `richTextToHtml`, `timerMs`, `formatTimerMs` and `runComponentTestPage` are
  served as their own source text inside the widget's frame. They must use nothing from outside their
  body and only syntax every OBS browser runs (ES2017). The tests check this.
- Add or change a test with the code. `npm run typecheck`, `npm run test`, `npm run lint` and
  `npm run build` must pass; CI runs them.
- Do not change the version or the changelog: the maintainers do that when they release.

## Releases

A maintainer raises `version` in `package.json` and adds its section to `CHANGELOG.md`. When that
reaches `main`, the release workflow tags the commit, publishes the package to npm with provenance and
creates the GitHub release. StreamControl picks the release up within minutes.

A release that breaks widgets is taken out of service with `npm deprecate
@streamcontrol/component-sdk@<version> "<reason>"`: StreamControl goes back to the newest release before
it, and a fixed release follows.
