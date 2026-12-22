import { useCallback, useEffect, useState } from 'react'
import type { ExecutionStage, StoneId } from '../types/thanos'
import { ORDERED_SOCKET_STONES } from './gauntlet/socketAnchors'

export interface ExecutionPlacementState {
  activeExecutionKey: string | null
  /** Stones queued/currently in flight toward their sockets in ORDERED_SOCKET_STONES order. */
  flyingQueue: StoneId[]
  /** Stones that completed flight (or were already manually seated) for the current execution. */
  landedStones: StoneId[]
  skipped: boolean
}

export const INITIAL_EXECUTION_PLACEMENT: ExecutionPlacementState = {
  activeExecutionKey: null,
  flyingQueue: [],
  landedStones: [],
  skipped: false,
}

export function isActiveExecutionStage(stage: ExecutionStage): boolean {
  return (
    stage === 'analyzing' ||
    stage === 'channeling' ||
    stage === 'executing' ||
    stage === 'failover'
  )
}

/**
 * Computes initial six-stone flight queue in canonical ORDERED_SOCKET_STONES order.
 * Pure transition helper (no side effects).
 */
export function startExecutionPlacement(
  manuallyAssembled: StoneId[],
  executionKey: string,
  immediate: boolean
): ExecutionPlacementState {
  const assembledSet = new Set(manuallyAssembled)
  const remaining = ORDERED_SOCKET_STONES.filter((id) => !assembledSet.has(id))

  if (immediate || remaining.length === 0) {
    return {
      activeExecutionKey: executionKey,
      flyingQueue: [],
      landedStones: [...ORDERED_SOCKET_STONES],
      skipped: true,
    }
  }

  return {
    activeExecutionKey: executionKey,
    flyingQueue: remaining,
    landedStones: ORDERED_SOCKET_STONES.filter((id) => assembledSet.has(id)),
    skipped: false,
  }
}

/**
 * Records that one stone's 3D flight reached its Gauntlet socket (`t >= 1`).
 */
export function completeStoneFlight(
  state: ExecutionPlacementState,
  stoneId: StoneId
): ExecutionPlacementState {
  const nextFlying = state.flyingQueue.filter((id) => id !== stoneId)
  const landedSet = new Set(state.landedStones)
  landedSet.add(stoneId)
  const nextLanded = ORDERED_SOCKET_STONES.filter((id) => landedSet.has(id))

  if (
    nextFlying.length === state.flyingQueue.length &&
    nextLanded.length === state.landedStones.length
  ) {
    return state
  }

  return {
    ...state,
    flyingQueue: nextFlying,
    landedStones: nextLanded,
  }
}

/**
 * Immediately lands any remaining flying stones (used for Skip CTA, reduced motion, or WebGL fallback).
 */
export function skipExecutionPlacement(
  state: ExecutionPlacementState
): ExecutionPlacementState {
  if (state.flyingQueue.length === 0 && state.landedStones.length === ORDERED_SOCKET_STONES.length) {
    return state
  }
  return {
    ...state,
    flyingQueue: [],
    landedStones: [...ORDERED_SOCKET_STONES],
    skipped: true,
  }
}

/**
 * Cancels execution placement cleanly when user stops execution or backend fails.
 */
export function cancelExecutionPlacement(): ExecutionPlacementState {
  return INITIAL_EXECUTION_PLACEMENT
}

/**
 * Pure React hook coordinating the ordered six-stone execution flight with zero
 * side effects inside setState updaters.
 */
export function useExecutionPlacementQueue(
  stage: ExecutionStage,
  executionId: string | undefined,
  manuallyAssembled: StoneId[],
  immediate: boolean
) {
  const [placement, setPlacement] = useState<ExecutionPlacementState>(
    INITIAL_EXECUTION_PLACEMENT
  )

  useEffect(() => {
    if (isActiveExecutionStage(stage)) {
      const execKey = executionId ?? '__active_execution__'
      setPlacement((prev) => {
        if (prev.activeExecutionKey === execKey) {
          return prev
        }
        return startExecutionPlacement(manuallyAssembled, execKey, immediate)
      })
      return
    }

    if (stage === 'snap_success') {
      if (immediate) {
        setPlacement((prev) => skipExecutionPlacement(prev))
      }
      return
    }

    // Idle or failed: cancel active flight queue cleanly and restore state
    setPlacement((prev) =>
      prev.activeExecutionKey === null &&
      prev.flyingQueue.length === 0 &&
      prev.landedStones.length === 0
        ? prev
        : cancelExecutionPlacement()
    )
  }, [stage, executionId, manuallyAssembled, immediate])

  const completeFlight = useCallback((stoneId: StoneId) => {
    setPlacement((prev) => completeStoneFlight(prev, stoneId))
  }, [])

  const skipFlight = useCallback(() => {
    setPlacement((prev) => skipExecutionPlacement(prev))
  }, [])

  const allSixLanded =
    placement.landedStones.length >= ORDERED_SOCKET_STONES.length &&
    placement.flyingQueue.length === 0

  return {
    ...placement,
    allSixLanded,
    completeFlight,
    skipFlight,
  }
}
