import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { readTwitchChat } from "../../guide-recipes/twitch-chat.js";

class FakeSocket {
  static all: FakeSocket[] = [];
  sent: string[] = [];
  isClosed = false;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: string }) => void) | null = null;
  onclose: (() => void) | null = null;

  constructor(public url: string) {
    FakeSocket.all.push(this);
  }

  send(text: string) {
    this.sent.push(text);
  }

  close() {
    this.isClosed = true;
    this.onclose?.();
  }
}

describe("the guide's Twitch chat recipe", () => {
  beforeEach(() => {
    FakeSocket.all = [];
    vi.useFakeTimers();
    vi.stubGlobal("WebSocket", FakeSocket);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("joins the channel, answers pings and passes messages on", () => {
    const onMessage = vi.fn();
    readTwitchChat("https://www.twitch.tv/Some_Streamer?x=1", onMessage);
    const [socket] = FakeSocket.all;
    socket.onopen?.();
    expect(socket.sent.at(-1)).toBe("JOIN #some_streamer");

    socket.onmessage?.({
      data: [
        "PING :tmi.twitch.tv",
        ":tmi.twitch.tv 001 justinfan1 :Welcome, GLHF!",
        "@badges=;display-name=Ann;mod=1 :ann!ann@ann.tmi.twitch.tv PRIVMSG #some_streamer :!duel :) @Bob",
        ":some_streamer!s@s.tmi.twitch.tv PRIVMSG #some_streamer :hi",
        "",
      ].join("\r\n"),
    });

    expect(socket.sent.at(-1)).toBe("PONG :tmi.twitch.tv");
    expect(onMessage.mock.calls.map(([message]) => message)).toEqual([
      { user: "Ann", text: "!duel :) @Bob", isModerator: true, isBroadcaster: false },
      { user: "some_streamer", text: "hi", isModerator: false, isBroadcaster: true },
    ]);
  });

  it("connects again after a break, and not after it was stopped", () => {
    const stop = readTwitchChat("streamer", vi.fn());
    FakeSocket.all[0].close();
    vi.advanceTimersByTime(1000);
    expect(FakeSocket.all).toHaveLength(2);

    stop();
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(2);
    expect(FakeSocket.all[1].isClosed).toBe(true);
  });

  it("does nothing without a channel", () => {
    readTwitchChat("  ", vi.fn());
    expect(FakeSocket.all).toHaveLength(0);
  });
});
