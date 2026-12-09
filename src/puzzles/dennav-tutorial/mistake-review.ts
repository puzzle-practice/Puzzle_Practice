import { clonePosition, type Position } from './engine';
import type { Scene } from './animation';

export interface ReviewFrame {
  position: Position;
  label: string;
  clearing: number[];
}

/** Stills from the actual attempt, including its real drops, targets and clear sequence. */
export class MistakeReview {
  frames: ReviewFrame[] = [];
  at = 0;
  active = false;
  private moves = 0;

  get current(): ReviewFrame | undefined { return this.frames[this.at]; }

  reset(position?: Position): void {
    this.frames = []; this.at = 0; this.moves = 0; this.active = false;
    if (position) this.add(position, 'Starting board');
  }

  add(position: Position, label: string, clearing: number[] = []): void {
    this.frames.push({ position: clonePosition(position), label, clearing: [...clearing] });
  }

  move(before: Position, action: string, scenes: Scene[], after: Position, captions: Map<Scene, string>): void {
    if (!this.frames.length) this.reset(before);
    this.add(before, `Move ${++this.moves}: ${action}`);
    for (const scene of scenes) {
      if (!scene.clear && !scene.falls?.length) continue;
      this.add({ cells: scene.cells, targets: scene.targets, entry: before.entry },
        captions.get(scene) ?? 'Stars fall in.',
        scene.clear?.cells.map((c) => c.ring * 8 + c.octant));
    }
    this.add(after, `After move ${this.moves}`);
  }

  pause(position: Position, message: string, cells: number[]): void {
    if (!this.frames.length) this.reset(position);
    this.add(position, message, cells);
    this.at = this.frames.length - 1; this.active = true;
  }

  step(by: number): void {
    if (this.active) this.at = Math.max(0, Math.min(this.frames.length - 1, this.at + by));
  }
}
