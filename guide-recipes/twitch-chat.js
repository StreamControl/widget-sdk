const MAX_DELAY_MS = 30000;

/**
 * Reads a Twitch channel's chat without an account. `onMessage` gets { user, text, isModerator,
 * isBroadcaster }. Returns a function that stops reading. manifest.json needs
 * "network": ["irc-ws.chat.twitch.tv"].
 */
export function readTwitchChat(channel, onMessage) {
  // The streamer may paste a link or write @name.
  const name = channel
    .trim()
    .toLowerCase()
    .replace(/^(https?:\/\/)?(www\.)?twitch\.tv\//, "")
    .replace(/[^a-z0-9_].*$/, "");
  let socket = null;
  let timer = 0;
  let delay = 1000;
  let isStopped = false;

  const read = (line) => {
    if (line.startsWith("PING")) socket.send(line.replace("PING", "PONG"));
    const match = /^(?:@(\S+) )?:(\w+)!\S+ PRIVMSG #\w+ :(.*)$/.exec(line);
    if (!match) return;
    const tags = Object.fromEntries((match[1] ?? "").split(";").map((tag) => tag.split("=")));
    onMessage({
      user: tags["display-name"] || match[2],
      text: match[3],
      isModerator: tags.mod === "1",
      isBroadcaster: match[2] === name,
    });
  };

  const connect = () => {
    socket = new WebSocket("wss://irc-ws.chat.twitch.tv");
    socket.onopen = () => {
      delay = 1000;
      socket.send("CAP REQ :twitch.tv/tags");
      // Twitch lets this kind of name read without a password.
      socket.send(`NICK justinfan${Math.floor(10000 + Math.random() * 80000)}`);
      socket.send(`JOIN #${name}`);
    };

    socket.onmessage = (event) => event.data.split("\r\n").forEach(read);
    socket.onclose = () => {
      if (isStopped) return;
      timer = setTimeout(connect, delay);
      delay = Math.min(delay * 2, MAX_DELAY_MS);
    };
  };

  if (name) connect();

  return () => {
    isStopped = true;
    clearTimeout(timer);
    socket?.close();
  };
}
