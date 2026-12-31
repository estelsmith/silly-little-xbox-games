/**
 * Keeps how hard and how long a camera is still shaking. How that moves the camera (which axes, how
 * fast) is each game's own feel and stays in the game.
 */
export class CameraShake {
  private intensity = 0;
  private secondsLeft = 0;

  /** Seconds of shake left. Games use it as the phase of the wobble. */
  get remainingSec(): number {
    return this.secondsLeft;
  }

  /** Adds a jolt. A weaker or shorter one never cuts a stronger or longer one short. */
  add(intensity: number, durationSec: number): void {
    this.intensity = Math.max(this.intensity, intensity);
    this.secondsLeft = Math.max(this.secondsLeft, durationSec);
  }

  /**
   * Moves the shake on by `dtSec` and returns its strength now. It fades out over the last
   * `1 / fadePerSec` seconds.
   */
  advance(dtSec: number, fadePerSec: number): number {
    this.secondsLeft = Math.max(0, this.secondsLeft - dtSec);
    if (this.secondsLeft === 0) {
      this.intensity = 0;
      return 0;
    }
    return this.intensity * Math.min(1, this.secondsLeft * fadePerSec);
  }

  reset(): void {
    this.intensity = 0;
    this.secondsLeft = 0;
  }
}
