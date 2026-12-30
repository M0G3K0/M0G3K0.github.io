import * as THREE from 'three';

export const GUIDE_FOLLOW_SPEED = 3.6;

export class GuideFollow {
  readonly position = new THREE.Vector3();
  private readonly velocity = new THREE.Vector3();
  private readonly goal = new THREE.Vector3();
  private turnHold = 0;
  seeded = false;

  get travelYaw(): number | undefined {
    const { x, z } = this.velocity;
    return x * x + z * z >= 0.12 ** 2 ? Math.atan2(x, z) : undefined;
  }

  seed(position: THREE.Vector3): void {
    this.position.copy(position);
    this.goal.copy(position);
    this.velocity.set(0, 0, 0);
    this.seeded = true;
  }

  update(target: THREE.Vector3 | undefined, dt: number, angularSpeed: number, speed = GUIDE_FOLLOW_SPEED) {
    if (!this.seeded) return 'waiting';
    this.turnHold = angularSpeed > 2.4 ? 0.32 : Math.max(0, this.turnHold - dt);
    if (target && this.turnHold === 0) this.goal.copy(target);
    const delta = this.goal.clone().sub(this.position);
    if (delta.lengthSq() < 0.0001 && this.velocity.lengthSq() < 0.001) {
      this.velocity.set(0, 0, 0);
      return this.turnHold > 0 ? 'turn-hold' : 'rest';
    }
    this.velocity.lerp(delta.multiplyScalar(3.3).clampLength(0, speed), 1 - Math.exp(-5 * dt));
    this.position.addScaledVector(this.velocity, dt);
    return this.turnHold > 0 ? 'turn-hold' : 'drift';
  }
}

/** Orient the model from measured horizontal velocity, independently of its trajectory. */
export class GuideHeading {
  private quiet = 0;

  update(yaw: number, travelYaw: number | undefined, viewerYaw: number, dt: number): number {
    this.quiet = travelYaw === undefined ? this.quiet + dt : 0;
    if (travelYaw === undefined && this.quiet < 0.22) return yaw;
    const target = travelYaw ?? viewerYaw;
    const difference = THREE.MathUtils.euclideanModulo(target - yaw + Math.PI, 2 * Math.PI) - Math.PI;
    const step = (travelYaw === undefined ? 2.5 : 8) * dt;
    return yaw + THREE.MathUtils.clamp(difference, -step, step);
  }

  reset(): void {
    this.quiet = 0;
  }
}
