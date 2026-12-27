import type { Seat } from '@saulena/shared';

/**
 * Tracks live connections per room seat. A player may have several sockets
 * (two tabs, or a reconnect that overlaps the old socket), so we count them.
 * Presence is intentionally in-memory: it describes this process's connections.
 */
export class PresenceTracker {
  private readonly connections = new Map<string, [number, number]>();

  connect(roomId: string, seat: Seat): void {
    const counts = this.connections.get(roomId) ?? [0, 0];
    counts[seat]++;
    this.connections.set(roomId, counts);
  }

  disconnect(roomId: string, seat: Seat): void {
    const counts = this.connections.get(roomId);
    if (!counts) return;
    counts[seat] = Math.max(0, counts[seat] - 1);
    if (counts[0] === 0 && counts[1] === 0) this.connections.delete(roomId);
  }

  isConnected(roomId: string, seat: Seat): boolean {
    return (this.connections.get(roomId)?.[seat] ?? 0) > 0;
  }
}
