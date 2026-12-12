// RiderBike — journal Bluetooth (affiché en mode debug, copiable).
// SPDX-License-Identifier: AGPL-3.0-or-later

export type LogListener = (line: string) => void;

const MAX = 1000;
const lines: string[] = [];
const listeners = new Set<LogListener>();

export function hex(data: DataView | ArrayBuffer | Uint8Array | number[]): string {
  let bytes: Uint8Array;
  if (data instanceof DataView) bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  else if (data instanceof ArrayBuffer) bytes = new Uint8Array(data);
  else if (data instanceof Uint8Array) bytes = data;
  else bytes = Uint8Array.from(data);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
}

export function log(message: string): void {
  const t = new Date();
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  const line = `${p(t.getHours())}:${p(t.getMinutes())}:${p(t.getSeconds())}.${p(t.getMilliseconds(), 3)}  ${message}`;
  lines.push(line);
  if (lines.length > MAX) lines.splice(0, lines.length - MAX);
  for (const l of listeners) l(line);
}

export function onLog(listener: LogListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function logText(): string {
  return lines.join('\n');
}

export function logLines(): readonly string[] {
  return lines;
}

export function clearLog(): void {
  lines.length = 0;
}
