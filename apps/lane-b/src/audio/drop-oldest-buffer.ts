/**
 * Bounded non-blocking buffer. When full, the oldest item is dropped so audio
 * producers never block on a slow ASR consumer (D-06).
 */
export class DropOldestBuffer<T> {
  private items: T[] = [];
  private dropped = 0;

  constructor(readonly capacity: number) {
    if (!Number.isInteger(capacity) || capacity <= 0) {
      throw new RangeError("capacity must be a positive integer");
    }
  }

  get size(): number {
    return this.items.length;
  }

  get droppedCount(): number {
    return this.dropped;
  }

  /** Returns how many items were dropped to make room for this push. */
  push(item: T): number {
    let droppedNow = 0;
    while (this.items.length >= this.capacity) {
      this.items.shift();
      this.dropped += 1;
      droppedNow += 1;
    }
    this.items.push(item);
    return droppedNow;
  }

  drain(): T[] {
    const drained = this.items;
    this.items = [];
    return drained;
  }

  clear(): void {
    this.items = [];
  }

  reset(): void {
    this.items = [];
    this.dropped = 0;
  }
}
