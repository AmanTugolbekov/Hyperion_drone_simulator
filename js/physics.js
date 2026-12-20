// Физика квадрокоптера: упрощённая, но честная модель.
// Оси: X — вправо, Y — вверх, Z — назад (правая система, как в Three.js).
// Управление как у настоящего аппарата в режиме Angle (self-level):
// стики задают ЖЕЛАЕМЫЕ углы крена/тангажа, автоматика их удерживает.

import * as THREE from 'three';

export const MODES = {
  ANGLE: 'angle',   // стик = угол наклона, отпустил — выровнялся (для новичка)
  ACRO: 'acro',     // стик = угловая скорость, сам не выравнивается (для опытных)
};

const G = 9.81;

export class DroneBody {
  constructor(opts = {}) {
    this.mass = opts.mass ?? 0.65;          // кг
    this.maxThrust = opts.maxThrust ?? 2.2; // отношение тяги к весу на полном газу
    this.dragLinear = opts.dragLinear ?? 0.55;
    this.dragVertical = opts.dragVertical ?? 0.9;
    this.maxAngleDeg = opts.maxAngleDeg ?? 22;   // предел наклона в режиме Angle
    this.maxRateDeg = opts.maxRateDeg ?? 150;    // град/с в Acro
    this.yawRateDeg = opts.yawRateDeg ?? 80;     // град/с рыскания
    this.mode = MODES.ANGLE;

    this.reset();
  }

  reset(position = new THREE.Vector3(0, 0.25, 0)) {
    this.position = position.clone();
    this.velocity = new THREE.Vector3();
    this.quaternion = new THREE.Quaternion();
    this.euler = { roll: 0, pitch: 0, yaw: 0 };   // радианы
    this.angularVelocity = { roll: 0, pitch: 0, yaw: 0 };
    this.landed = true;
    this.crashed = false;
    this.rotorSpin = 0;
    this.throttleOut = 0;
    this.batteryWh = 100;   // проценты
  }

  /**
   * @param {object} input {throttle:0..1, yaw:-1..1, pitch:-1..1, roll:-1..1}
   * @param {number} dt секунды
   * @param {object} env {windVector: THREE.Vector3}
   */
  step(input, dt, env = {}) {
    if (this.crashed) { this.rotorSpin *= 0.92; return; }

    dt = Math.min(dt, 0.05); // защита от скачков при сворачивании вкладки

    const maxAngle = THREE.MathUtils.degToRad(this.maxAngleDeg);
    const yawRate = THREE.MathUtils.degToRad(this.yawRateDeg);

    // Знак: чтобы «стик вперёд» давал движение вперёд (нос дрона смотрит в -Z),
    // наклон по тангажу должен быть отрицательным, по крену — тоже.
    const rollCmd = -input.roll;
    const pitchCmd = -input.pitch;
    const yawCmd = -input.yaw;   // стик вправо = поворот вправо

    // --- угловая динамика ---
    if (this.mode === MODES.ANGLE) {
      // ПД-регулятор подтягивает текущий угол к заданному стиком
      const targetRoll = rollCmd * maxAngle;
      const targetPitch = pitchCmd * maxAngle;
      const kP = 6.5, kD = 3.6;
      const aRoll = kP * (targetRoll - this.euler.roll) - kD * this.angularVelocity.roll;
      const aPitch = kP * (targetPitch - this.euler.pitch) - kD * this.angularVelocity.pitch;
      this.angularVelocity.roll += aRoll * dt;
      this.angularVelocity.pitch += aPitch * dt;
    } else {
      // Acro: стик — это скорость вращения напрямую
      const maxRate = THREE.MathUtils.degToRad(this.maxRateDeg);
      const tau = 0.08;
      this.angularVelocity.roll += (rollCmd * maxRate - this.angularVelocity.roll) * (dt / tau);
      this.angularVelocity.pitch += (pitchCmd * maxRate - this.angularVelocity.pitch) * (dt / tau);
    }
    this.angularVelocity.yaw += (yawCmd * yawRate - this.angularVelocity.yaw) * (dt / 0.12);

    this.euler.roll += this.angularVelocity.roll * dt;
    this.euler.pitch += this.angularVelocity.pitch * dt;
    this.euler.yaw += this.angularVelocity.yaw * dt;

    if (this.mode === MODES.ANGLE) {
      this.euler.roll = THREE.MathUtils.clamp(this.euler.roll, -maxAngle * 1.2, maxAngle * 1.2);
      this.euler.pitch = THREE.MathUtils.clamp(this.euler.pitch, -maxAngle * 1.2, maxAngle * 1.2);
    }

    const e = new THREE.Euler(this.euler.pitch, this.euler.yaw, this.euler.roll, 'YXZ');
    this.quaternion.setFromEuler(e);

    // --- тяга ---
    // Газ 0..1 → ускорение вдоль «верха» самого дрона.
    const thrustAcc = input.throttle * this.maxThrust * G;
    this.throttleOut = input.throttle;
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.quaternion);
    const accel = up.multiplyScalar(thrustAcc);

    accel.y -= G;

    // сопротивление воздуха
    accel.x -= this.velocity.x * this.dragLinear;
    accel.z -= this.velocity.z * this.dragLinear;
    accel.y -= this.velocity.y * this.dragVertical;

    // ветер
    if (env.windVector) {
      accel.x += env.windVector.x;
      accel.y += env.windVector.y;
      accel.z += env.windVector.z;
    }

    this.velocity.addScaledVector(accel, dt);
    this.position.addScaledVector(this.velocity, dt);

    // --- земля ---
    const groundY = 0.18;
    if (this.position.y <= groundY) {
      const impact = -this.velocity.y;
      this.position.y = groundY;
      if (impact > 4.5) {
        this.crash('жёсткая посадка');
      } else {
        this.velocity.y = 0;
        this.velocity.x *= 0.75;
        this.velocity.z *= 0.75;
        this.landed = true;
        if (this.mode === MODES.ANGLE && input.throttle < 0.15) {
          // стоим на земле — выравниваемся
          this.euler.roll *= 0.85;
          this.euler.pitch *= 0.85;
        }
      }
    } else {
      this.landed = false;
    }

    // визуальная скорость винтов и расход «батареи»
    this.rotorSpin += (8 + input.throttle * 45) * dt;
    this.batteryWh = Math.max(0, this.batteryWh - (0.35 + input.throttle * 1.6) * dt);
  }

  crash(reason = 'столкновение') {
    if (this.crashed) return;
    this.crashed = true;
    this.crashReason = reason;
    this.velocity.multiplyScalar(0.1);
  }

  get speed() { return this.velocity.length(); }
  get altitude() { return this.position.y; }
}
