import { useEffect, useMemo, useRef } from 'react'
import { useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import type { StoneId } from '../types/thanos'
import {
  getExecutionCameraPose,
  getGauntletHeroPose,
  getInspectCameraPose,
  getOverviewCameraPose,
  solveCubicBezier,
} from './chamberLayout'

export type AtelierCameraMode = 'collection' | 'inspect' | 'assembling' | 'gauntlet' | 'execution'

interface AtelierCameraControllerProps {
  mode: AtelierCameraMode
  inspectedStoneId: StoneId | null
  assemblingCurve: THREE.QuadraticBezierCurve3 | null
  assemblyStartRef: React.MutableRefObject<number | null>
  isSuccess: boolean
  isMobile: boolean
  reducedMotion: boolean
}

const DOLLY_IN_DURATION_SEC = 1.4 // 1400ms exact open / prev / next dolly
const DOLLY_OUT_DURATION_SEC = 1.25 // 1250ms exact back-to-collection return

/**
 * Controls real world-space camera dolly (`1400ms cubic-bezier(0.55, 0, 0.22, 1)` forward,
 * `1250ms cubic-bezier(0.5, 0, 0.3, 1)` return), Stone-to-Gauntlet flight tracking, and Snap recoil.
 */
export function AtelierCameraController({
  mode,
  inspectedStoneId,
  assemblingCurve,
  assemblyStartRef,
  isSuccess,
  isMobile,
  reducedMotion,
}: AtelierCameraControllerProps) {
  const { camera, size } = useThree()
  const aspect = size.width / Math.max(size.height, 1)

  const currentLookAt = useRef(new THREE.Vector3(0, 0.16, -0.15))
  const startPos = useRef(new THREE.Vector3(0, 0.28, 8.75))
  const startLookAt = useRef(new THREE.Vector3(0, 0.16, -0.15))
  const targetPos = useRef(new THREE.Vector3(0, 0.28, 8.75))
  const targetLookAt = useRef(new THREE.Vector3(0, 0.16, -0.15))
  const animElapsed = useRef<number>(DOLLY_IN_DURATION_SEC)
  const animDuration = useRef<number>(DOLLY_IN_DURATION_SEC)
  const animBezier = useRef<[number, number, number, number]>([0.55, 0, 0.22, 1])
  const prevModeRef = useRef<AtelierCameraMode>(mode)
  const snapPulseStart = useRef<number | null>(null)
  const initializedRef = useRef(false)

  const followPos = useMemo(() => new THREE.Vector3(), [])
  const followStart = useMemo(() => new THREE.Vector3(), [])
  const followLook = useMemo(() => new THREE.Vector3(), [])
  const tmpStonePos = useMemo(() => new THREE.Vector3(), [])

  // Snap camera target when mode or inspected Stone changes
  useEffect(() => {
    const desired =
      mode === 'inspect' && inspectedStoneId
        ? getInspectCameraPose(inspectedStoneId, isMobile, aspect)
        : mode === 'execution'
          ? getExecutionCameraPose(aspect, isMobile)
          : mode === 'gauntlet' || mode === 'assembling'
            ? getGauntletHeroPose(isMobile)
            : getOverviewCameraPose(aspect, isMobile)

    if (!initializedRef.current) {
      initializedRef.current = true
      camera.position.copy(desired.position)
      currentLookAt.current.copy(desired.lookAt)
      camera.lookAt(currentLookAt.current)
      startPos.current.copy(desired.position)
      startLookAt.current.copy(desired.lookAt)
      targetPos.current.copy(desired.position)
      targetLookAt.current.copy(desired.lookAt)
      animElapsed.current = DOLLY_IN_DURATION_SEC
      prevModeRef.current = mode
      return
    }

    const returningToShelf =
      mode === 'collection' &&
      (prevModeRef.current === 'inspect' || prevModeRef.current === 'gauntlet')
    prevModeRef.current = mode

    startPos.current.copy(camera.position)
    startLookAt.current.copy(currentLookAt.current)
    targetPos.current.copy(desired.position)
    targetLookAt.current.copy(desired.lookAt)
    animElapsed.current = 0
    animDuration.current = reducedMotion
      ? 0.01
      : returningToShelf
        ? DOLLY_OUT_DURATION_SEC
        : DOLLY_IN_DURATION_SEC
    animBezier.current = returningToShelf ? [0.5, 0, 0.3, 1] : [0.55, 0, 0.22, 1]
  }, [mode, inspectedStoneId, aspect, isMobile, reducedMotion, camera])

  useEffect(() => {
    if (!isSuccess) {
      snapPulseStart.current = null
    }
  }, [isSuccess])

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05)

    // Continuous world-space camera follow during `Select this stone` assembly flight
    if (mode === 'assembling' && assemblingCurve && assemblyStartRef.current != null && !reducedMotion) {
      const flightElapsed = Math.max(0, state.clock.elapsedTime - assemblyStartRef.current)
      const u = Math.min(1, flightElapsed / 1.35)
      const eased = solveCubicBezier(u, 0.45, 0.05, 0.2, 1)
      assemblingCurve.getPoint(eased, tmpStonePos)

      const hero = getGauntletHeroPose(isMobile)
      // Pan gaze from moving gemstone smoothly toward Gauntlet center while pulling camera to Hero framing
      followLook.lerpVectors(tmpStonePos, hero.lookAt, Math.min(1, eased * 1.15))
      followStart.set(tmpStonePos.x * 0.45, Math.max(0.2, tmpStonePos.y + 0.12), tmpStonePos.z + 3.1)
      followPos.lerpVectors(
        followStart,
        hero.position,
        eased
      )

      camera.position.lerp(followPos, 1 - Math.exp(-6.5 * dt))
      currentLookAt.current.lerp(followLook, 1 - Math.exp(-7.5 * dt))
      camera.lookAt(currentLookAt.current)
      return
    }

    // Standard 1400ms forward / 1250ms return cubic-bezier dolly transition
    if (animElapsed.current < animDuration.current) {
      animElapsed.current = Math.min(animDuration.current, animElapsed.current + dt)
      const rawT = animElapsed.current / Math.max(animDuration.current, 0.001)
      const [p1x, p1y, p2x, p2y] = animBezier.current
      const eased = solveCubicBezier(rawT, p1x, p1y, p2x, p2y)

      camera.position.lerpVectors(startPos.current, targetPos.current, eased)
      currentLookAt.current.lerpVectors(startLookAt.current, targetLookAt.current, eased)
    }

    // Subtle snap camera push strictly on backend-confirmed `snap_success`
    if (isSuccess && !reducedMotion) {
      if (snapPulseStart.current == null) {
        snapPulseStart.current = state.clock.elapsedTime
      }
      const age = state.clock.elapsedTime - snapPulseStart.current
      if (age >= 0.45 && age <= 1.75) {
        const snapWave = Math.sin(((age - 0.45) / 1.3) * Math.PI)
        camera.position.z = targetPos.current.z - snapWave * 0.18
      }
    }

    camera.lookAt(currentLookAt.current)
  })

  return null
}
