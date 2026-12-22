import { useEffect, useRef } from 'react'
import { useFrame } from '@react-three/fiber'
import * as THREE from 'three'
import type { BuiltProceduralGauntlet } from './buildGauntlet'

export type SnapPhase =
  | 'idle'
  | 'anticipation'
  | 'loading'
  | 'release'
  | 'contact'
  | 'aftermath'

interface SnapKey {
  t: number
  q: THREE.Quaternion
  /** Easing applied to the segment starting at this key. */
  ease?: 'smooth' | 'in' | 'out' | 'snap'
}

interface AnimatedJoint {
  group: THREE.Group
  keys: SnapKey[]
}

interface PoseRig {
  joints: AnimatedJoint[]
  base: Map<THREE.Group, THREE.Quaternion>
}

export const SNAP_DURATION = 5
export const SNAP_CONTACT_AT = 3.3
export const SNAP_FLICK_AT = 3.46

const q = (x: number, y: number, z: number) =>
  new THREE.Quaternion().setFromEuler(new THREE.Euler(x, y, z, 'XYZ'))

const easeCurve = {
  smooth: (t: number) => t * t * (3 - 2 * t),
  in: (t: number) => t * t,
  out: (t: number) => 1 - Math.pow(1 - t, 3),
  snap: (t: number) => t * t * t,
} as const

function sampleKeyframes(keys: SnapKey[], time: number): THREE.Quaternion {
  if (time <= keys[0].t) return keys[0].q.clone()
  for (let i = 0; i < keys.length - 1; i += 1) {
    const a = keys[i]
    const b = keys[i + 1]
    if (time <= b.t) {
      const raw = (time - a.t) / Math.max(b.t - a.t, 0.0001)
      const eased = easeCurve[a.ease ?? 'smooth'](THREE.MathUtils.clamp(raw, 0, 1))
      return a.q.clone().slerp(b.q, eased)
    }
  }
  return keys[keys.length - 1].q.clone()
}

export function captureSnapPose(rig: BuiltProceduralGauntlet): PoseRig {
  const base = new Map<THREE.Group, THREE.Quaternion>()
  const groups = [
    rig.thumb.root,
    rig.thumb.proximal,
    rig.thumb.distal,
    rig.fingers.middle.root,
    rig.fingers.middle.proximal,
    rig.fingers.middle.middle,
    rig.fingers.middle.distal,
    rig.fingers.index.proximal,
    rig.fingers.index.middle,
    rig.fingers.index.distal,
    rig.fingers.ring.proximal,
    rig.fingers.ring.middle,
    rig.fingers.ring.distal,
    rig.fingers.pinky.proximal,
    rig.fingers.pinky.middle,
    rig.fingers.pinky.distal,
    rig.handPivot,
  ]
  for (const group of groups) base.set(group, group.quaternion.clone())
  const baseQ = (group: THREE.Group) => base.get(group)!.clone()

  const thumb = rig.thumb
  const middle = rig.fingers.middle
  const index = rig.fingers.index
  const ring = rig.fingers.ring
  const pinky = rig.fingers.pinky

  // Thumb adducts inward (+Z on root/proximal + palmar -X flex) to press against middle distal pad
  // through t=2.4..3.3s, then releases upward/outward at t=3.46s while middle snaps into the palm heel
  // without over-rotating past 180°. Ring and pinky naturally half-curl for anatomical realism.
  const joints: AnimatedJoint[] = [
    {
      group: thumb.root,
      keys: [
        { t: 0, q: baseQ(thumb.root), ease: 'smooth' },
        { t: 1.2, q: q(-0.22, 0.28, -0.18), ease: 'smooth' },
        { t: 2.4, q: q(-0.46, 0.32, 0.14), ease: 'smooth' },
        { t: 3.3, q: q(-0.48, 0.34, 0.18), ease: 'in' },
        { t: SNAP_FLICK_AT, q: q(-0.04, 0.24, -0.46), ease: 'out' },
        { t: SNAP_DURATION, q: baseQ(thumb.root), ease: 'smooth' },
      ],
    },
    {
      group: thumb.proximal,
      keys: [
        { t: 0, q: baseQ(thumb.proximal), ease: 'smooth' },
        { t: 1.2, q: q(-0.14, 0.12, 0.12), ease: 'smooth' },
        { t: 2.4, q: q(-0.24, 0.16, 0.22), ease: 'smooth' },
        { t: 3.3, q: q(-0.26, 0.16, 0.22), ease: 'in' },
        { t: SNAP_FLICK_AT, q: q(-0.06, 0.1, -0.02), ease: 'out' },
        { t: SNAP_DURATION, q: baseQ(thumb.proximal), ease: 'smooth' },
      ],
    },
    {
      group: thumb.distal,
      keys: [
        { t: 0, q: baseQ(thumb.distal), ease: 'smooth' },
        { t: 1.2, q: q(-0.1, 0.06, 0.08), ease: 'smooth' },
        { t: 2.4, q: q(-0.16, 0.08, 0.12), ease: 'smooth' },
        { t: 3.3, q: q(-0.18, 0.08, 0.14), ease: 'in' },
        { t: SNAP_FLICK_AT, q: q(-0.08, 0.04, 0.04), ease: 'out' },
        { t: SNAP_DURATION, q: baseQ(thumb.distal), ease: 'smooth' },
      ],
    },
    {
      // Middle root stays planted; the three phalanx groups do the work.
      group: middle.root,
      keys: [
        { t: 0, q: baseQ(middle.root), ease: 'smooth' },
        { t: SNAP_DURATION, q: baseQ(middle.root), ease: 'smooth' },
      ],
    },
    {
      group: middle.proximal,
      keys: [
        { t: 0, q: baseQ(middle.proximal), ease: 'smooth' },
        { t: 1.2, q: q(-0.32, 0, 0), ease: 'smooth' },
        { t: 2.4, q: q(-0.98, 0, 0), ease: 'smooth' },
        { t: 2.9, q: q(-1.02, 0, 0), ease: 'smooth' },
        { t: 3.3, q: q(-1.04, 0, 0), ease: 'smooth' },
        { t: SNAP_FLICK_AT, q: q(-1.06, 0, 0), ease: 'snap' },
        { t: SNAP_DURATION, q: q(-0.98, 0, 0), ease: 'smooth' },
      ],
    },
    {
      group: middle.middle,
      keys: [
        { t: 0, q: baseQ(middle.middle), ease: 'smooth' },
        { t: 1.2, q: q(-0.38, 0, 0), ease: 'smooth' },
        { t: 2.4, q: q(-1.12, 0, 0), ease: 'smooth' },
        { t: 2.9, q: q(-1.16, 0, 0), ease: 'smooth' },
        { t: 3.3, q: q(-1.18, 0, 0), ease: 'smooth' },
        { t: SNAP_FLICK_AT, q: q(-1.18, 0, 0), ease: 'snap' },
        { t: SNAP_DURATION, q: q(-1.08, 0, 0), ease: 'smooth' },
      ],
    },
    {
      group: middle.distal,
      keys: [
        { t: 0, q: baseQ(middle.distal), ease: 'smooth' },
        { t: 1.2, q: q(-0.24, 0, 0), ease: 'smooth' },
        { t: 2.4, q: q(-0.56, 0, 0), ease: 'smooth' },
        { t: 2.9, q: q(-0.6, 0, 0), ease: 'smooth' },
        { t: 3.3, q: q(-0.62, 0, 0), ease: 'smooth' },
        { t: SNAP_FLICK_AT, q: q(-0.7, 0, 0), ease: 'snap' },
        { t: SNAP_DURATION, q: q(-0.64, 0, 0), ease: 'smooth' },
      ],
    },
    {
      group: index.proximal,
      keys: [
        { t: 0, q: baseQ(index.proximal), ease: 'smooth' },
        { t: 1.2, q: q(-0.12, 0, 0), ease: 'smooth' },
        { t: 3.3, q: q(-0.14, 0, 0), ease: 'smooth' },
        { t: SNAP_FLICK_AT, q: q(-0.22, 0, 0), ease: 'out' },
        { t: SNAP_DURATION, q: q(-0.14, 0, 0), ease: 'smooth' },
      ],
    },
    {
      group: index.middle,
      keys: [
        { t: 0, q: baseQ(index.middle), ease: 'smooth' },
        { t: 1.2, q: q(-0.18, 0, 0), ease: 'smooth' },
        { t: 3.3, q: q(-0.2, 0, 0), ease: 'smooth' },
        { t: SNAP_FLICK_AT, q: q(-0.28, 0, 0), ease: 'out' },
        { t: SNAP_DURATION, q: q(-0.18, 0, 0), ease: 'smooth' },
      ],
    },
    {
      group: index.distal,
      keys: [
        { t: 0, q: baseQ(index.distal), ease: 'smooth' },
        { t: 1.2, q: q(-0.12, 0, 0), ease: 'smooth' },
        { t: 3.3, q: q(-0.14, 0, 0), ease: 'smooth' },
        { t: SNAP_FLICK_AT, q: q(-0.2, 0, 0), ease: 'out' },
        { t: SNAP_DURATION, q: q(-0.14, 0, 0), ease: 'smooth' },
      ],
    },
    {
      group: ring.proximal,
      keys: [
        { t: 0, q: baseQ(ring.proximal), ease: 'smooth' },
        { t: 2.4, q: q(-0.34, 0, 0), ease: 'smooth' },
        { t: 3.3, q: q(-0.4, 0, 0), ease: 'smooth' },
        { t: SNAP_FLICK_AT, q: q(-0.52, 0, 0), ease: 'out' },
        { t: SNAP_DURATION, q: q(-0.44, 0, 0), ease: 'smooth' },
      ],
    },
    {
      group: ring.middle,
      keys: [
        { t: 0, q: baseQ(ring.middle), ease: 'smooth' },
        { t: 2.4, q: q(-0.42, 0, 0), ease: 'smooth' },
        { t: 3.3, q: q(-0.48, 0, 0), ease: 'smooth' },
        { t: SNAP_FLICK_AT, q: q(-0.58, 0, 0), ease: 'out' },
        { t: SNAP_DURATION, q: q(-0.48, 0, 0), ease: 'smooth' },
      ],
    },
    {
      group: ring.distal,
      keys: [
        { t: 0, q: baseQ(ring.distal), ease: 'smooth' },
        { t: 2.4, q: q(-0.28, 0, 0), ease: 'smooth' },
        { t: 3.3, q: q(-0.32, 0, 0), ease: 'smooth' },
        { t: SNAP_FLICK_AT, q: q(-0.4, 0, 0), ease: 'out' },
        { t: SNAP_DURATION, q: q(-0.34, 0, 0), ease: 'smooth' },
      ],
    },
    {
      group: pinky.proximal,
      keys: [
        { t: 0, q: baseQ(pinky.proximal), ease: 'smooth' },
        { t: 2.4, q: q(-0.42, 0, 0), ease: 'smooth' },
        { t: 3.3, q: q(-0.48, 0, 0), ease: 'smooth' },
        { t: SNAP_FLICK_AT, q: q(-0.6, 0, 0), ease: 'out' },
        { t: SNAP_DURATION, q: q(-0.52, 0, 0), ease: 'smooth' },
      ],
    },
    {
      group: pinky.middle,
      keys: [
        { t: 0, q: baseQ(pinky.middle), ease: 'smooth' },
        { t: 2.4, q: q(-0.48, 0, 0), ease: 'smooth' },
        { t: 3.3, q: q(-0.54, 0, 0), ease: 'smooth' },
        { t: SNAP_FLICK_AT, q: q(-0.64, 0, 0), ease: 'out' },
        { t: SNAP_DURATION, q: q(-0.56, 0, 0), ease: 'smooth' },
      ],
    },
    {
      group: pinky.distal,
      keys: [
        { t: 0, q: baseQ(pinky.distal), ease: 'smooth' },
        { t: 2.4, q: q(-0.3, 0, 0), ease: 'smooth' },
        { t: 3.3, q: q(-0.36, 0, 0), ease: 'smooth' },
        { t: SNAP_FLICK_AT, q: q(-0.44, 0, 0), ease: 'out' },
        { t: SNAP_DURATION, q: q(-0.38, 0, 0), ease: 'smooth' },
      ],
    },
    {
      // Tiny wrist recoil on contact, then a settle; the gauntlet stays planted.
      group: rig.handPivot,
      keys: [
        { t: 0, q: baseQ(rig.handPivot), ease: 'smooth' },
        { t: SNAP_CONTACT_AT, q: q(0.025, 0, 0), ease: 'out' },
        { t: 3.6, q: q(0, 0, 0), ease: 'smooth' },
        { t: SNAP_DURATION, q: q(0, 0, 0), ease: 'smooth' },
      ],
    },
  ]

  return { joints, base }
}

export function applySnapPose(pose: PoseRig, time: number) {
  for (const joint of pose.joints) {
    joint.group.quaternion.copy(sampleKeyframes(joint.keys, time))
  }
}

function resetPose(pose: PoseRig) {
  for (const joint of pose.joints) {
    joint.group.quaternion.copy(pose.base.get(joint.group)!)
  }
}

function phaseAt(time: number): SnapPhase {
  if (time < 1.2) return 'anticipation'
  if (time < 2.4) return 'loading'
  if (time < SNAP_CONTACT_AT) return 'release'
  if (time < SNAP_FLICK_AT) return 'contact'
  return 'aftermath'
}

function energyAt(time: number): number {
  if (time < 1.2) return 0.1 + 0.12 * (time / 1.2)
  if (time < 2.4) return 0.22 + 0.28 * ((time - 1.2) / 1.2)
  if (time < SNAP_CONTACT_AT) return 0.5 + 0.3 * ((time - 2.4) / 0.9)
  if (time < SNAP_FLICK_AT) return 1
  return 1
}

interface GauntletSnapAnimationProps {
  rig: BuiltProceduralGauntlet | null
  active: boolean
  sequenceKey?: string
  reducedMotion: boolean
  onPhase: (phase: SnapPhase, energy: number) => void
  onContact: () => void
  onComplete: () => void
}

export function GauntletSnapAnimation({
  rig,
  active,
  sequenceKey,
  reducedMotion,
  onPhase,
  onContact,
  onComplete,
}: GauntletSnapAnimationProps) {
  const poseRef = useRef<PoseRig | null>(null)
  const startRef = useRef<number | null>(null)
  const lastPhaseRef = useRef<SnapPhase>('idle')
  const completedRef = useRef(false)
  const lastKeyRef = useRef<string | null>(null)
  const callbacksRef = useRef({ onPhase, onContact, onComplete })
  const debugRef = useRef(false)

  useEffect(() => {
    callbacksRef.current = { onPhase, onContact, onComplete }
    debugRef.current =
      typeof window !== 'undefined' &&
      new URLSearchParams(window.location.search).has('debugSnap')
  }, [onPhase, onContact, onComplete])

  // Capture the rest pose whenever the procedural rig is built/replaced.
  useEffect(() => {
    if (!rig) {
      poseRef.current = null
      startRef.current = null
      completedRef.current = false
      lastPhaseRef.current = 'idle'
      lastKeyRef.current = null
      return
    }
    const pose = captureSnapPose(rig)
    poseRef.current = pose
    resetPose(pose)
    startRef.current = null
    completedRef.current = false
    lastPhaseRef.current = 'idle'
    lastKeyRef.current = null
    callbacksRef.current.onPhase('idle', 0)
  }, [rig])

  // Start/reset on a new snap sequence, or restore the idle pose when the
  // execution scene is no longer active.
  useEffect(() => {
    if (!active) {
      if (rig && poseRef.current) {
        resetPose(poseRef.current)
        callbacksRef.current.onPhase('idle', 0)
      }
      startRef.current = null
      completedRef.current = false
      lastPhaseRef.current = 'idle'
      lastKeyRef.current = null
      return
    }
    if (!rig || !poseRef.current) return

    const key = sequenceKey ?? 'snap'
    if (lastKeyRef.current === key && completedRef.current) return

    if (lastKeyRef.current !== key || !completedRef.current) {
      resetPose(poseRef.current)
      startRef.current = null
      completedRef.current = false
      lastPhaseRef.current = 'idle'
      lastKeyRef.current = key

      if (reducedMotion) {
        // Apply the completed snap pose immediately and announce aftermath/contact,
        // without dismissing ExecutionView synchronously on frame 0.
        applySnapPose(poseRef.current, SNAP_DURATION)
        callbacksRef.current.onPhase('aftermath', 1)
        callbacksRef.current.onContact()
        completedRef.current = true
        startRef.current = 0
      }
    }
  }, [active, rig, sequenceKey, reducedMotion])

  useFrame((state) => {
    if (!active || !rig || !poseRef.current) return

    if (startRef.current == null) {
      startRef.current = state.clock.elapsedTime
      if (reducedMotion) return
    }

    const elapsed = state.clock.elapsedTime - startRef.current
    if (elapsed < 0) return

    if (elapsed >= SNAP_DURATION) {
      applySnapPose(poseRef.current, SNAP_DURATION)
      if (!completedRef.current) {
        completedRef.current = true
        callbacksRef.current.onPhase('aftermath', 1)
        callbacksRef.current.onComplete()
      }
      return
    }

    applySnapPose(poseRef.current, elapsed)
    const phase = phaseAt(elapsed)
    if (phase !== lastPhaseRef.current) {
      lastPhaseRef.current = phase
      callbacksRef.current.onPhase(phase, energyAt(elapsed))
      if (phase === 'contact') callbacksRef.current.onContact()
    }

    if (debugRef.current && rig) {
      const debugWindow = window as unknown as {
        __thanosSnapDebug?: unknown
      }
      debugWindow.__thanosSnapDebug = {
        active,
        elapsed,
        phase,
        energy: energyAt(elapsed),
        middleProximalX: rig.fingers.middle.proximal.rotation.x,
        middleMiddleX: rig.fingers.middle.middle.rotation.x,
        middleDistalX: rig.fingers.middle.distal.rotation.x,
        thumbRootX: rig.thumb.root.rotation.x,
        thumbRootY: rig.thumb.root.rotation.y,
        thumbRootZ: rig.thumb.root.rotation.z,
      }
    }
  })

  return null
}