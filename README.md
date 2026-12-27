# @streamcontrol/widget-sdk

The SDK for [StreamControl](https://streamcontrol.io) overlay widgets. A widget is a small web page
(`index.html`, scripts, styles, images and a `manifest.json`) that runs in a sandboxed frame on the
streamer's OBS page. This package is what the widget imports to talk to that page.

```js
import { defineWidget } from "@streamcontrol/widget-sdk";

defineWidget(
  {
    // A method a channel-points reward or a button calls.
    async tip({ viewer, cost }, ctx) {
      await ctx.queue(() => showCard(viewer, cost), { concurrency: 3 });
    },
  },
  {
    // Runs when the settings arrive and whenever a field or the size changes.
    onChange(ctx) {
      document.body.style.color = ctx.fields.color;
    },
  },
);
```

The guide for widget authors, with the manifest and every field type, is on
[docs.streamcontrol.io](https://docs.streamcontrol.io/en/widget-sdk). A complete example widget is in
[`guide-example/`](guide-example).

## Install

Inside StreamControl there is nothing to install: the OBS page maps the import to the SDK it serves.
Install the package to get types and editor hints while you write a widget:

```bash
npm install --save-dev @streamcontrol/widget-sdk
```

## Renamed from the component SDK

Up to 1.0.1 the package was `@streamcontrol/component-sdk` and its main function `defineComponent`.
Both names keep working in every 1.x release: StreamControl maps the old import to the same SDK, and
`defineComponent` is the same function as `defineWidget`. New widgets use the new names.

## Versions

StreamControl always runs the newest release of a major version. A release reaches every widget on
every OBS page within a few minutes, without a StreamControl deploy, so a minor or patch release never
breaks a widget that works today. A change that would break one waits for a new major version, and
widgets made for the old one keep running on it.

The changes of every release are in [CHANGELOG.md](CHANGELOG.md).

## The context

A method receives its parameters and `ctx`; `onChange` and `onEvent` receive `ctx` too.

| Member                         | What it gives                                                                               |
| ------------------------------ | ------------------------------------------------------------------------------------------- |
| `ctx.fields`                   | The streamer's settings, defaults included                                                  |
| `ctx.size`                     | The drawing area: 1920x1080 (or 1080x1920) for a background widget, else its element's size |
| `ctx.audio`                    | `false` when this page must stay silent: check it before playing a sound                    |
| `ctx.timer`                    | The element's server-kept timer when the manifest asks for one, else `null`                 |
| `ctx.asset(path)`              | The URL of one of the widget's own files                                                    |
| `ctx.queue(task, options)`     | Runs tasks one at a time, or `concurrency` at once, per `key`                               |
| `ctx.reportPlayback(report)`   | Tells StreamControl that a stream event began or finished playing (see below)               |
| `ctx.meterAudio(audio, event)` | Lets StreamControl show how loud an event's audio plays (see below)                         |

The module also exports `richTextToHtml`, `timerMs` and `formatTimerMs`.

## Fields

`fields` in `manifest.json` are the streamer's settings, shown in the order they are written. Every field
has a `type` and a `label` in ru, en and uk; all but a button may have a `default`. The widget reads the
values from `ctx.fields`.

| `type`     | Also                                   | The streamer sees                             | `ctx.fields` holds    |
| ---------- | -------------------------------------- | --------------------------------------------- | --------------------- |
| `string`   | -                                      | a text input                                  | a string              |
| `string`   | `options`: `[{ value, label }]`, 1-300 | a searchable list                             | one of the values     |
| `number`   | -                                      | a number input                                | a number              |
| `number`   | `min` and `max`, optional `step`       | a slider                                      | a number in the range |
| `boolean`  | -                                      | a checkbox                                    | `true` or `false`     |
| `color`    | -                                      | a color picker                                | `#rrggbb`             |
| `list`     | `fields`, optional `maxItems` (1-100)  | records to add, edit, remove and put in order | an array of objects   |
| `button`   | `method`, optional `params`            | a button that calls the method                | nothing               |
| `richText` | optional `tokens`: `timer`, `counter`  | the overlay's rich text editor                | the editor's JSON     |

- **List** - `fields` names the fields of one record (up to 20) like the settings themselves, without lists
  and buttons inside. A new record starts with their defaults. `default` is an array of records.
- **Button** - calls `method` with `params`; a parameter it leaves out gets a sample value. A source
  widget's button plays only on the element whose settings are open.
- **Rich text** - the streamer formats the text in the same editor as a text source; `tokens` lets the
  editor insert a timer or a counter, which the streamer cannot delete. Draw it with
  `richTextToHtml(ctx.fields.text, { timer: "01:02:03", counter: 7 })` from the SDK: it gives the same
  HTML as the OBS page's text sources, escaped, to set as an element's `innerHTML`. A `default` is the
  editor's JSON as a string (up to 12000 characters).

```json
"goals": {
  "type": "list",
  "maxItems": 10,
  "label": { "ru": "Цели", "en": "Goals", "uk": "Цілі" },
  "fields": {
    "name": { "type": "string", "default": "", "label": { "ru": "Название", "en": "Name", "uk": "Назва" } },
    "done": { "type": "boolean", "default": false, "label": { "ru": "Готово", "en": "Done", "uk": "Готово" } }
  }
},
"preview": {
  "type": "button",
  "method": "show",
  "params": { "text": "Hello!" },
  "label": { "ru": "Показать пример", "en": "Show an example", "uk": "Показати приклад" }
}
```

```js
onChange(ctx) {
  for (const { name, done } of ctx.fields.goals) { /* in the streamer's order */ }
}
```

## Timer and stream events

- **Timer** - a source widget whose manifest has `"timer": { "donations": true }` gets `ctx.timer`, the
  timer the server keeps for its element: the editor starts, stops and adjusts it, and donations add time.
  `onChange` runs when it changes, not as time passes, so redraw it on an interval with
  `formatTimerMs(timerMs(ctx.timer), ctx.timer.displayFormat)`.
- **Events** - `"events": ["tts"]` makes the OBS page pass each TTS message to
  `onEvent("tts", { id, audioUrl, volume, speed, voice, text, requestedBy }, ctx)` and lets the frame load
  the audio. Play nothing while `ctx.audio` is false.
- **Playback** - a widget that plays an event tells StreamControl when it begins and ends:
  `ctx.reportPlayback({ event: "tts", id, state: "started", durationMs })`, then `state: "ended"` when it
  has finished or failed. `id` is the one the event came with. StreamControl uses it to know what plays on
  stream right now, so report only what really plays.
- **Level** - `ctx.meterAudio(audio, "tts")` lets StreamControl show how loud the audio plays, on the
  level meters of the OBS plugin's overlay mixer. Set `audio.crossOrigin = "anonymous"` before it loads
  and play it from a server that allows CORS (the platform's TTS audio does); otherwise it is not
  measured and plays as before. The sound keeps going to the speakers.

## What a widget cannot do

A widget runs in an isolated frame and cannot see the overlay page, the editor or the user's data.
Scripts, images, sounds and fonts load only from the widget's own files; requests go only to the
domains the manifest lists in `network`, over `https` or `wss`. A blocked request shows up in the
editor's console.

## Protocol

The page and the widget talk through `postMessage`. Every message carries
`protocol: "streamcontrol.component/1"`; the types are in [`src/protocol.ts`](src/protocol.ts).

| Direction      | Message                                     | Meaning                                                        |
| -------------- | ------------------------------------------- | -------------------------------------------------------------- |
| page -> widget | `init { fields, size, audio, timer }`       | After `ready` and whenever they change                         |
| page -> widget | `invoke { method, params, runId }`          | Call a method; a repeated `runId` is ignored                   |
| page -> widget | `event { name, data }`                      | A stream event the manifest's `events` names                   |
| page -> widget | `measure`                                   | Asks where the widget has drawn                                |
| widget -> page | `ready`                                     | `defineWidget` ran                                             |
| widget -> page | `done { runId }`                            | The method's promise resolved                                  |
| widget -> page | `error { runId, message }`                  | It threw, or the method does not exist                         |
| widget -> page | `bounds { bounds }`                         | The answer to `measure`                                        |
| widget -> page | `log { level, message }`                    | A script error, failed load, blocked request or console error  |
| widget -> page | `playback { event, id, state, durationMs }` | A stream event began (`started`) or finished (`ended`) playing |

## What else is here

The package also holds the page side, which StreamControl's own apps use, so the OBS page and the
editor's preview run a widget the same way:

- `buildComponentDocument`, `ComponentFrameHost` and `componentViewport`: the frame's document with
  its policy and import map, and the page's end of the protocol.
- `componentTestPageSource` (saved as `widget-test.html`): a page you save next to a widget's files to try it on your own computer.
- `COMPONENT_SDK_TYPES`: the declarations for editors without a package resolver.
- `@streamcontrol/widget-sdk/server`: `latestComponentSdk()`, which gives a server the newest
  published runtime of its major version, checked against the registry's integrity.

## Development

Node 22.18 or newer.

```bash
npm ci
npm run typecheck
npm run test
npm run lint
npm run build
```

See [CONTRIBUTING.md](CONTRIBUTING.md) before you open a pull request.

## License

[MIT](LICENSE)
