import { useEffect, useRef } from "react";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import type { RemoteEvent } from "../domain/operations";
import "@xterm/xterm/css/xterm.css";

export default function RemoteTerminal({
  sessionId,
  onError,
}: {
  sessionId: string;
  onError: (message: string) => void;
}) {
  const container = useRef<HTMLDivElement>(null),
    error = useRef(onError);
  error.current = onError;
  useEffect(() => {
    const bridge = window.retech?.remote;
    if (!container.current || !bridge) return;
    const terminal = new Terminal({
      cursorBlink: true,
      fontSize: 13,
      fontFamily: 'Consolas,"Cascadia Mono",monospace',
      scrollback: 5000,
      screenReaderMode: true,
      theme: {
        background: "#ffffff",
        foreground: "#21395e",
        cursor: "#4263eb",
        selectionBackground: "#c8d6ff",
        black: "#21395e",
        blue: "#315fc9",
        brightBlue: "#4263eb",
        green: "#21866c",
        red: "#bf4f63",
      },
    });
    const fit = new FitAddon();
    terminal.loadAddon(fit);
    terminal.open(container.current);
    let active = true,
      ready = false,
      last = 0,
      queue: RemoteEvent[] = [];
    const write = (event: RemoteEvent) => {
      if (event.type === "data" && event.seq && event.seq > last) {
        terminal.write(event.data || "");
        last = event.seq;
      } else if (event.type === "closed")
        terminal.writeln("\r\n[Sesión cerrada]");
      else if (event.type === "error")
        terminal.writeln(`\r\n[${event.message}]`);
    };
    const off = bridge.onEvent((event) => {
      if (event.sessionId !== sessionId) return;
      if (ready) write(event);
      else queue.push(event);
    });
    bridge
      .history(sessionId)
      .then((history) => {
        if (!active) return;
        history.forEach(write);
        queue.forEach(write);
        queue = [];
        ready = true;
      })
      .catch((e) => {
        if (active) error.current(String(e));
      });
    const data = terminal.onData((value) => {
      void bridge
        .write(sessionId, value)
        .catch((e) => error.current(String(e)));
    });
    const resize = () => {
      try {
        fit.fit();
        if (terminal.cols >= 10 && terminal.rows >= 5)
          void bridge
            .resize(
              sessionId,
              Math.min(500, terminal.cols),
              Math.min(200, terminal.rows),
            )
            .catch(() => {});
      } catch {
        /* Hidden panels are fitted when visible. */
      }
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container.current);
    resize();
    terminal.focus();
    return () => {
      active = false;
      off();
      data.dispose();
      observer.disconnect();
      terminal.dispose();
    };
  }, [sessionId]);
  return (
    <div
      ref={container}
      className="remote-terminal"
      role="region"
      aria-label="Terminal SSH del equipo conectado"
    />
  );
}
