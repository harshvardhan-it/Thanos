import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import { STONE_SOCKET_ANCHORS } from '../assetManifest'
import {
  getChamberTransform,
  getGauntletHeroPose,
  getInspectCameraPose,
  getOverviewCameraPose,
  solveCubicBezier,
} from '../chamberLayout'
import {
  cancelExecutionPlacement,
  completeStoneFlight,
  isActiveExecutionStage,
  skipExecutionPlacement,
  startExecutionPlacement,
} from '../executionPlacementQueue'
import { buildProceduralGauntlet } from './buildGauntlet'
import { applySnapPose, captureSnapPose, SNAP_CONTACT_AT, SNAP_FLICK_AT } from './GauntletSnapAnimation'
import { createGauntletMaterialSet } from './materials'
import {
  GAUNTLET_SOCKET_ANCHORS,
  ORDERED_SOCKET_STONES,
  getSocketOrientation,
  getSocketWorldTransform,
  validateGlbSockets,
} from './socketAnchors'

describe('Infinity Gauntlet socket & procedural rig architecture', () => {
  it('aligns all six socket anchors to Reference B left-hand anatomy', () => {
    // Dorsal view (+Z facing camera, thumb on right +X): Pinky(Soul), Ring(Reality), Middle(Space), Index(Power), Thumb(Time), Center(Mind)
    expect(GAUNTLET_SOCKET_ANCHORS.soul.localPosition[0]).toBeLessThan(0)
    expect(GAUNTLET_SOCKET_ANCHORS.reality.localPosition[0]).toBeLessThan(0)
    expect(GAUNTLET_SOCKET_ANCHORS.space.localPosition[0]).toBeGreaterThan(
      GAUNTLET_SOCKET_ANCHORS.reality.localPosition[0],
    )
    expect(GAUNTLET_SOCKET_ANCHORS.power.localPosition[0]).toBeGreaterThan(
      GAUNTLET_SOCKET_ANCHORS.space.localPosition[0],
    )
    expect(GAUNTLET_SOCKET_ANCHORS.time.localPosition[0]).toBeGreaterThan(
      GAUNTLET_SOCKET_ANCHORS.power.localPosition[0],
    )

    // Mind stone sits on the central dorsal plate and has the largest socket radius
    expect(GAUNTLET_SOCKET_ANCHORS.mind.socketRadius).toBeGreaterThan(
      GAUNTLET_SOCKET_ANCHORS.space.socketRadius,
    )

    // Sync check with shared manifest
    expect(STONE_SOCKET_ANCHORS.power.fallbackPosition[0]).toBeGreaterThan(0)
    expect(STONE_SOCKET_ANCHORS.soul.fallbackPosition[0]).toBeLessThan(0)
    expect(STONE_SOCKET_ANCHORS.time.fallbackPosition[0]).toBeGreaterThan(0)
  })

  it('produces normalized unit outward normals and valid orientations for every socket', () => {
    for (const stoneId of ORDERED_SOCKET_STONES) {
      const anchor = GAUNTLET_SOCKET_ANCHORS[stoneId]
      const normal = new THREE.Vector3(...anchor.outwardNormal)
      expect(normal.length()).toBeCloseTo(1, 3)

      const q = getSocketOrientation(anchor.outwardNormal)
      const rotatedUp = new THREE.Vector3(0, 0, 1).applyQuaternion(q)
      expect(rotatedUp.distanceTo(normal)).toBeLessThan(1e-4)
    }
  })

  it('constructs the complete procedural anatomical hand, sockets, and finger joints cleanly', () => {
    const rig = buildProceduralGauntlet()

    expect(rig.cuffGroup.children.length).toBeGreaterThan(0)
    expect(rig.palmGroup.children.length).toBeGreaterThan(0)
    expect(rig.fingers.pinky.distal).toBeTruthy()
    expect(rig.fingers.ring.distal).toBeTruthy()
    expect(rig.fingers.middle.distal).toBeTruthy()
    expect(rig.fingers.index.distal).toBeTruthy()
    expect(rig.thumb.distal).toBeTruthy()

    expect(rig.palmAssembly.innerPalm.children.length).toBeGreaterThan(0)
    expect(rig.palmAssembly.thenarArmor.children.length).toBeGreaterThan(0)
    expect(rig.wristAssembly.innerLining.children.length).toBeGreaterThan(0)

    // Verify true anatomical parent-child socket hierarchy
    expect(rig.sockets.mind.group.parent).toBe(rig.palmAssembly.dorsalArmor)
    expect(rig.sockets.time.group.parent).toBe(rig.thumb.proximal)
    expect(rig.sockets.power.group.parent).toBe(rig.fingers.index.root)
    expect(rig.sockets.space.group.parent).toBe(rig.fingers.middle.root)
    expect(rig.sockets.reality.group.parent).toBe(rig.fingers.ring.root)
    expect(rig.sockets.soul.group.parent).toBe(rig.fingers.pinky.root)

    // Rotating the thumb moves TimeSocket's live world transform directly
    rig.root.updateWorldMatrix(true, true)
    const timeBefore = getSocketWorldTransform(
      rig.handPivot,
      GAUNTLET_SOCKET_ANCHORS.time,
      rig.sockets.time.gemAnchor
    ).worldPosition.clone()
    rig.thumb.proximal.rotation.x += 0.45
    rig.root.updateWorldMatrix(true, true)
    const timeAfter = getSocketWorldTransform(
      rig.handPivot,
      GAUNTLET_SOCKET_ANCHORS.time,
      rig.sockets.time.gemAnchor
    ).worldPosition.clone()
    expect(timeAfter.distanceTo(timeBefore)).toBeGreaterThan(0.01)

    const validation = validateGlbSockets(rig.root)
    expect(validation.valid).toBe(true)
    expect(validation.missing).toHaveLength(0)

    rig.root.position.set(1, 2, -0.5)
    rig.root.rotation.y = Math.PI * 0.25
    const mindWorld = getSocketWorldTransform(rig.handPivot, GAUNTLET_SOCKET_ANCHORS.mind)
    expect(mindWorld.worldPosition.x).not.toBeCloseTo(GAUNTLET_SOCKET_ANCHORS.mind.localPosition[0])

    rig.dispose()
  })

  it('creates six distinct physical PBR metallic finishes and disposes cleanly', () => {
    const mats = createGauntletMaterialSet()
    expect(mats.burnishedGold.metalness).toBeGreaterThanOrEqual(0.84)
    expect(mats.agedBronze.roughness).toBeGreaterThan(mats.burnishedGold.roughness)
    expect(mats.filigreeGold.clearcoat).toBeGreaterThan(0.3)
    expect(mats.recessedBronze.roughness).toBeGreaterThan(mats.filigreeGold.roughness)
    expect(mats.jointGunmetal.color.getHexString()).not.toBe(mats.filigreeGold.color.getHexString())
    expect(mats.innerLining.roughness).toBeGreaterThan(mats.jointGunmetal.roughness)
    mats.dispose()
  })

  it('only enters active placement stages during genuine execution phases', () => {
    expect(isActiveExecutionStage('idle')).toBe(false)
    expect(isActiveExecutionStage('failed')).toBe(false)
    expect(isActiveExecutionStage('snap_success')).toBe(false)
    expect(isActiveExecutionStage('analyzing')).toBe(true)
    expect(isActiveExecutionStage('channeling')).toBe(true)
    expect(isActiveExecutionStage('executing')).toBe(true)
    expect(isActiveExecutionStage('failover')).toBe(true)
  })

  it('solves smooth cubic-bezier(.55, 0, .22, 1) dolly curve and chamber positions', () => {
    expect(solveCubicBezier(0)).toBe(0)
    expect(solveCubicBezier(1)).toBe(1)
    const early = solveCubicBezier(0.15)
    const mid = solveCubicBezier(0.5)
    const late = solveCubicBezier(0.85)
    expect(early).toBeGreaterThan(0)
    expect(mid).toBeGreaterThan(early)
    expect(late).toBeGreaterThan(mid)
    expect(late).toBeLessThan(1)

    // Desktop horizontal arrangement strictly monotonic across x (SPACE .. SOUL)
    const spacePos = getChamberTransform('space', false, 1.6).position
    const soulPos = getChamberTransform('soul', false, 1.6).position
    expect(spacePos[0]).toBeLessThan(0)
    expect(soulPos[0]).toBeGreaterThan(0)
    expect(spacePos[1]).toBeCloseTo(soulPos[1], 4)

    // Mobile 2x3 grid splits columns and drops rows
    const mob0 = getChamberTransform('space', true).position
    const mob1 = getChamberTransform('mind', true).position
    const mob2 = getChamberTransform('reality', true).position
    expect(mob0[0]).toBeLessThan(0)
    expect(mob1[0]).toBeGreaterThan(0)
    expect(mob0[1]).toBeCloseTo(mob1[1], 4)
    expect(mob2[1]).toBeLessThan(mob0[1])

    // Desktop inspect pose shifts lookAt left so the crystal frames prominently on the right
    const inspectPose = getInspectCameraPose('space', false, 1.6)
    const spaceCrystal = getChamberTransform('space', false, 1.6).crystalPosition
    expect(inspectPose.lookAt.x).toBeLessThan(spaceCrystal[0])

    expect(getOverviewCameraPose(1.6, false).position.z).toBeGreaterThan(7)
    expect(getGauntletHeroPose(false).position.z).toBeLessThan(4)
  })

  it('brings thumb tip and middle distal pad together at snap contact without over-curling middle past 180 deg', () => {
    const rig = buildProceduralGauntlet()
    const pose = captureSnapPose(rig)

    applySnapPose(pose, 0)
    rig.root.updateMatrixWorld(true)
    const restThumbTip = new THREE.Vector3(0, 0.19, -0.02)
      .applyMatrix4(rig.thumb.distal.matrixWorld)
    const restMidTip = new THREE.Vector3(0, 0.16, -0.04)
      .applyMatrix4(rig.fingers.middle.distal.matrixWorld)
    const restDist = restThumbTip.distanceTo(restMidTip)

    applySnapPose(pose, SNAP_CONTACT_AT)
    rig.root.updateMatrixWorld(true)
    const contactThumbTip = new THREE.Vector3(0, 0.19, -0.02)
      .applyMatrix4(rig.thumb.distal.matrixWorld)
    const contactMidTip = new THREE.Vector3(0, 0.16, -0.04)
      .applyMatrix4(rig.fingers.middle.distal.matrixWorld)
    const contactDist = contactThumbTip.distanceTo(contactMidTip)

    // Adduction must close the gap tightly vs rest pose
    expect(contactDist).toBeLessThan(restDist * 0.4)
    expect(contactDist).toBeLessThan(0.2)

    // Ring and pinky engage naturally rather than remaining completely rigid
    const ringCurled = new THREE.Euler().setFromQuaternion(rig.fingers.ring.middle.quaternion)
    expect(ringCurled.x).toBeLessThan(-0.3)

    // Post-snap middle finger total curl stays safely anatomical (< pi radians)
    applySnapPose(pose, SNAP_FLICK_AT)
    const totalMidCurl =
      Math.abs(new THREE.Euler().setFromQuaternion(rig.fingers.middle.proximal.quaternion).x) +
      Math.abs(new THREE.Euler().setFromQuaternion(rig.fingers.middle.middle.quaternion).x) +
      Math.abs(new THREE.Euler().setFromQuaternion(rig.fingers.middle.distal.quaternion).x)
    expect(totalMidCurl).toBeLessThan(Math.PI)
  })

  it('orchestrates the six-stone flight queue in ORDERED_SOCKET_STONES order without mounting early', () => {
    // 1. Pre-assembled space stays seated; remaining five queue in ORDERED_SOCKET_STONES order
    const started = startExecutionPlacement(['space'], 'exec-100', false)
    expect(started.flyingQueue).toEqual(['soul', 'reality', 'power', 'time', 'mind'])
    expect(started.landedStones).toEqual(['space'])

    // 2. Stones do NOT become mounted until their flight completes
    const afterOne = completeStoneFlight(started, 'soul')
    expect(afterOne.flyingQueue).toEqual(['reality', 'power', 'time', 'mind'])
    expect(afterOne.landedStones).toEqual(['soul', 'space'])

    // 3. Skip immediately seats all six stones
    const skipped = skipExecutionPlacement(afterOne)
    expect(skipped.flyingQueue).toEqual([])
    expect(skipped.landedStones).toEqual(ORDERED_SOCKET_STONES)

    // 4. Failure / stop cancels queue cleanly
    const cancelled = cancelExecutionPlacement()
    expect(cancelled.flyingQueue).toEqual([])
    expect(cancelled.landedStones).toEqual([])
    expect(cancelled.activeExecutionKey).toBeNull()

    // 5. Reduced-motion / WebGL fallback immediate mode seats all six stones right away
    const immediate = startExecutionPlacement([], 'exec-101', true)
    expect(immediate.flyingQueue).toEqual([])
    expect(immediate.landedStones).toEqual(ORDERED_SOCKET_STONES)
  })
})
