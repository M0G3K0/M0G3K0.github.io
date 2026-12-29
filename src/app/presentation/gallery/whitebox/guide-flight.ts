import * as THREE from 'three';

const CAMERA_CLEARANCE = 2.8;
const MAX_SPEED = 2.7;
const BRAKE = 5;
const angleDelta = (from: number, to: number) =>
  THREE.MathUtils.euclideanModulo(to - from + Math.PI, 2 * Math.PI) - Math.PI;

/** Reserve an XZ corridor. If the viewer enters it, allow only steps moving away. */
export function clearsGuideCamera(from: THREE.Vector3, to: THREE.Vector3, eye: THREE.Vector3): boolean {
  const x = from.x - eye.x, z = from.z - eye.z;
  const dx = to.x - from.x, dz = to.z - from.z;
  const lengthSq = dx * dx + dz * dz;
  const outward = x * dx + z * dz;
  if (x * x + z * z < CAMERA_CLEARANCE ** 2) return outward >= 0;
  const at = lengthSq ? THREE.MathUtils.clamp(-outward / lengthSq, 0, 1) : 0;
  return (x + at * dx) ** 2 + (z + at * dz) ** 2 >= CAMERA_CLEARANCE ** 2;
}


function nextGuideWaypoint(from: THREE.Vector3, to: THREE.Vector3, eye: THREE.Vector3): THREE.Vector3 | undefined {
  if (clearsGuideCamera(from, to, eye)) return to.clone();
  const x = from.x - eye.x, z = from.z - eye.z;
  const distance = Math.hypot(x, z);
  if (distance < 0.001) return;
  const yaw = Math.atan2(x, z);
  const radius = Math.max(CAMERA_CLEARANCE + 1.25, distance);
  // Take a short outward step or a waypoint around the viewer. Reassess at the next berth.
  const turn = distance < CAMERA_CLEARANCE ? [0] : [-Math.PI / 4, Math.PI / 4];
  return turn.map(offset => new THREE.Vector3(
    eye.x + Math.sin(yaw + offset) * radius, from.y, eye.z + Math.cos(yaw + offset) * radius,
  )).filter(waypoint => clearsGuideCamera(from, waypoint, eye))
    .sort((a, b) => a.distanceTo(to) - b.distanceTo(to))[0];
}

/** Hold destinations in world space while the camera moves or the guide turns. */
export class GuideFlight {
  readonly position = new THREE.Vector3();
  seeded = false;
  yaw = 0;
  pitch = 0;
  lift = 0;
  private goal?: THREE.Vector3;
  private destination?: THREE.Vector3;
  private speed = 0;
  private hold = 0;
  private reconsider = 0;
  private resting = 0.21;

  constructor(private readonly companion = false) {}

  seed(position: THREE.Vector3, yaw = this.yaw): void {
    this.position.copy(position);
    this.yaw = yaw;
    this.seeded = true;
    this.goal = this.destination = undefined;
    this.speed = 0;
    this.hold = 0;
    this.reconsider = 0;
    this.resting = 0.21;
    this.pitch = this.lift = 0;
  }

  update(target: THREE.Vector3 | undefined, eye: THREE.Vector3, dt: number, angularSpeed: number) {
    this.hold = angularSpeed > 2.4 ? (this.companion ? 0.18 : 0.32) : Math.max(0, this.hold - dt);
    this.reconsider -= dt;
    if (this.hold || (this.goal && !clearsGuideCamera(this.position, this.goal, eye))) {
      this.goal = this.destination = undefined;
    }
    if (this.companion && (!target || this.position.distanceTo(target) <= 0.55)
      && this.destination && (!target || this.destination.distanceTo(target) > 0.75)) {
      this.goal = this.destination = undefined;
    }
    const berthReached = !this.goal || this.position.distanceTo(this.goal) < 0.055;
    if (!this.hold && this.reconsider <= 0 && target && this.position.distanceTo(target) > 0.55
      && (berthReached || !this.destination || this.destination.distanceTo(target) > (this.companion ? 0.75 : 1.5))) {
      this.goal = nextGuideWaypoint(this.position, target, eye);
      this.destination = this.goal ? target.clone() : undefined;
      this.reconsider = this.companion ? 0.24 : 0.48;
    }

    const delta = this.goal?.clone().sub(this.position);
    const distance = delta?.length() ?? 0;
    const approaching = !!delta && distance > 0.055;
    const destinationYaw = approaching && delta && Math.hypot(delta.x, delta.z) > 0.05
      ? Math.atan2(delta.x, delta.z) : this.yaw;
    const aligned = Math.abs(angleDelta(this.yaw, destinationYaw)) < 0.34;
    const desiredSpeed = approaching && aligned ? Math.min(MAX_SPEED, Math.sqrt(2 * BRAKE * distance)) : 0;
    this.speed += THREE.MathUtils.clamp(desiredSpeed - this.speed, -BRAKE * dt, 3.7 * dt);
    const stopped = this.speed < 0.04;
    this.resting = stopped && !approaching ? this.resting + dt : 0;
    const viewerYaw = Math.atan2(eye.x - this.position.x, eye.z - this.position.z);
    const desiredYaw = approaching ? destinationYaw : this.resting > 0.20 ? viewerYaw : this.yaw;
    const yawRate = approaching ? (this.companion ? 4.2 : 3.6) : 1.65;
    if (aligned || stopped) {
      this.yaw += THREE.MathUtils.clamp(angleDelta(this.yaw, desiredYaw), -yawRate * dt, yawRate * dt);
    }
    if (!stopped) {
      const direction = approaching && delta && aligned ? delta.multiplyScalar(1 / distance)
        : new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
      const step = approaching && aligned ? Math.min(distance, this.speed * dt) : this.speed * dt;
      const next = this.position.clone().addScaledVector(direction, step);
      if (clearsGuideCamera(this.position, next, eye)) this.position.copy(next);
      else this.speed = 0;
      if (approaching && aligned && distance - step <= 0.055) this.speed = 0;
    }
    const flight = this.speed / MAX_SPEED;
    // Pitch into flight. Acceleration dips briefly before rising, and braking settles the lift.
    this.pitch = THREE.MathUtils.damp(this.pitch, flight * 0.18, 7, dt);
    const liftTarget = flight * 0.095 + (desiredSpeed > this.speed + 0.2 ? -0.035 : 0);
    this.lift = THREE.MathUtils.damp(this.lift, liftTarget, 6, dt);
    return this.hold ? 'turn-hold' : approaching ? (aligned ? 'drift' : 'turn') : stopped ? 'rest' : 'brake';
  }
}
