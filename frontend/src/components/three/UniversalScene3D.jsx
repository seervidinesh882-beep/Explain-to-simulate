import React, { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import { Html } from '@react-three/drei'
import { Move3d } from 'lucide-react'
import {
  AnalogyObject3D,
  ConnectorArrow3D,
  HeapObject3D,
  MemoryZonePlatforms3D,
  ReferenceWire3D,
  StackFramePedestal3D,
  StructureLink3D,
  StudioLighting,
} from './Primitives3D'

function CameraAutoFit({ centerX, centerY, targetZ, stepKey }) {
  const { camera } = useThree()
  const goalPos = useRef(new THREE.Vector3(centerX, centerY + 0.45, targetZ))
  const transitioning = useRef(false)

  useEffect(() => {
    goalPos.current.set(centerX, centerY + 0.45, targetZ)
    transitioning.current = true
  }, [centerX, centerY, targetZ, stepKey])

  useFrame((_, delta) => {
    if (!transitioning.current) return
    camera.position.lerp(goalPos.current, Math.min(1, delta * 4.2))
    if (camera.position.distanceTo(goalPos.current) < 0.06) {
      transitioning.current = false
    }
  })

  return null
}

/**
 * Universal 3D Studio canvas supporting:
 * - Stage 1 (`renderMode === 'analogy'`): Real-life comparison shapes & links
 * - Stage 2 & Teaching (`renderMode === 'memory' | 'code'`): Live Stack-to-Heap Memory Mapper
 */
export default function UniversalScene3D({
  renderMode = 'memory',
  // Stage 1 Analogy props
  items = [],
  links = [],
  // Stage 2 & Teaching Stack-to-Heap Memory Map props
  stackFrames = [],
  heapObjects = [],
  referenceWires = [],
  structureLinks = [],
  activeId = null,
  brokenNodeIds = [],
  breakLabel = '',
  isCorrect = null,
  statusBadgeText = '3D Studio View',
}) {
  const isAnalogy = renderMode === 'analogy'
  const brokenSet = useMemo(() => new Set(brokenNodeIds || []), [brokenNodeIds])
  const hasBroken = !isAnalogy && brokenSet.size > 0 && isCorrect === false

  const analogyPosMap = useMemo(() => {
    const map = {}
    items.forEach((item, idx) => {
      const x = typeof item.x === 'number' ? item.x : -2.2 + idx * 2.5
      const y = typeof item.y === 'number' ? item.y : 0.0
      const z = typeof item.z === 'number' ? item.z : 0.0
      map[item.id] = [x, y, z]
    })
    return map
  }, [items])

  const varPosMap = useMemo(() => {
    const map = {}
    ;(stackFrames || []).forEach((fr) => {
      ;(fr.variables || []).forEach((v) => {
        map[v.id] = [v.x ?? -4.2, v.y ?? 2.0, v.z ?? 0.0]
      })
    })
    return map
  }, [stackFrames])

  const heapPosMap = useMemo(() => {
    const map = {}
    ;(heapObjects || []).forEach((obj) => {
      map[obj.id] = [obj.x ?? 2.4, obj.y ?? 1.5, obj.z ?? 0.0]
    })
    return map
  }, [heapObjects])

  const { centerX, centerY, targetZ } = useMemo(() => {
    if (isAnalogy) {
      if (!items.length) return { centerX: 0, centerY: 0, targetZ: 9.8 }
      const coords = Object.values(analogyPosMap)
      const xs = coords.map((p) => p[0])
      const ys = coords.map((p) => p[1])
      const spanX = Math.max(...xs) - Math.min(...xs)
      return {
        centerX: (Math.min(...xs) + Math.max(...xs)) / 2,
        centerY: (Math.min(...ys) + Math.max(...ys)) / 2,
        targetZ: Math.max(9.2, Math.min(20, spanX * 1.12 + 4.8)),
      }
    }
    return {
      centerX: -0.15,
      centerY: 0.3,
      targetZ: 14.8,
    }
  }, [analogyPosMap, isAnalogy, items.length])

  const labelDistanceFactor = isAnalogy ? 10 : 12.8

  const hasAnyHeapBroken = useMemo(
    () => (heapObjects || []).some((o) => brokenSet.has(o.id)),
    [heapObjects, brokenSet],
  )

  const warningPosition = useMemo(() => {
    if (!hasBroken) return [2.5, 2.8, 0.5]
    const firstBrokenId = brokenNodeIds.find((id) => heapPosMap[id])
    if (firstBrokenId) {
      const [bx, by, bz] = heapPosMap[firstBrokenId]
      return [bx, by + 1.15, bz + 0.5]
    }
    return [2.5, 2.5, 0.5]
  }, [brokenNodeIds, hasBroken, heapPosMap])

  return (
    <div
      className={`relative w-full h-[430px] lg:h-[510px] rounded-3xl border overflow-hidden bg-gradient-to-br from-white/85 via-sky-50/45 to-amber-50/55 shadow-studio ${
        hasBroken
          ? 'border-rose-400/90 ring-2 ring-rose-500/25'
          : isCorrect === true
            ? 'border-emerald-400/90 ring-2 ring-emerald-500/20'
            : 'border-slate-200/80'
      }`}
    >
      {/* Top-Left Status Pill */}
      <div className="absolute top-4 left-4 z-10 pointer-events-none">
        <span
          className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-full text-xs font-semibold backdrop-blur-md border shadow-sm ${
            hasBroken
              ? 'bg-rose-500/95 text-white border-rose-300'
              : isCorrect === true
                ? 'bg-emerald-500/95 text-white border-emerald-300'
                : 'bg-white/92 text-slate-700 border-slate-200'
          }`}
        >
          <span
            className={`w-2 h-2 rounded-full ${
              hasBroken ? 'bg-white animate-ping' : isCorrect === true ? 'bg-white' : 'bg-orange-500'
            }`}
          />
          {statusBadgeText}
        </span>
      </div>

      {/* Top-Right Drag Hint */}
      <div className="absolute top-4 right-4 z-10 pointer-events-none">
        <span className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium backdrop-blur-md border bg-white/88 text-slate-600 border-slate-200">
          <Move3d className="w-3.5 h-3.5 text-orange-500" />
          Drag to rotate
        </span>
      </div>

      <Canvas shadows dpr={[1, 2]} camera={{ position: [0, 0.8, 14.8], fov: 44 }}>
        <StudioLighting
          target={[centerX, centerY, 0]}
          maxDistance={38}
          shadowY={-3.6}
        />
        <CameraAutoFit
          centerX={centerX}
          centerY={centerY}
          targetZ={targetZ}
          stepKey={isAnalogy ? `a-${items.length}` : 'memory'}
        />

        {isAnalogy ? (
          <>
            {items.map((obj, idx) => (
              <AnalogyObject3D
                key={obj.id}
                position={analogyPosMap[obj.id] || [0, 0, 0]}
                label={obj.label}
                shape={obj.shape || 'block'}
                color={obj.color || 'blue'}
                isActive={obj.id === activeId}
                phaseOffset={idx * 0.55}
              />
            ))}

            {links.map((lnk, idx) => {
              const startPos = analogyPosMap[lnk.from_id]
              const endPos = analogyPosMap[lnk.to_id]
              if (!startPos || !endPos) return null
              return (
                <ConnectorArrow3D
                  key={`${lnk.from_id}->${lnk.to_id}-${idx}`}
                  start={startPos}
                  end={endPos}
                  label={lnk.label || 'next link'}
                  color="#F97316"
                />
              )
            })}
          </>
        ) : (
          <>
            <MemoryZonePlatforms3D labelDistanceFactor={labelDistanceFactor} />

            {/* Left Zone: STACK (Functions & Variables) */}
            {(stackFrames || []).map((frame) => (
              <StackFramePedestal3D
                key={frame.id}
                frame={frame}
                activeTargetId={isCorrect === false ? null : activeId}
                labelDistanceFactor={labelDistanceFactor}
              />
            ))}

            {/* Right Zone: HEAP / MEMORY (Live Objects & Data) */}
            {(heapObjects || []).map((obj, idx) => {
              const isObjBroken = isCorrect === false && brokenSet.has(obj.id)
              return (
                <HeapObject3D
                  key={obj.id}
                  obj={obj}
                  isActive={obj.id === activeId && !isObjBroken}
                  isBroken={isObjBroken}
                  labelDistanceFactor={labelDistanceFactor}
                  phaseOffset={idx * 0.65}
                />
              )
            })}

            {/* Stack -> Heap Animated Mapping Wires (keyed by from_var_id so reassignment swings smoothly!) */}
            {(referenceWires || []).map((wire) => {
              const sPos = varPosMap[wire.from_var_id]
              const ePos = heapPosMap[wire.to_obj_id]
              if (!sPos || !ePos) return null
              const isWireBroken =
                isCorrect === false &&
                (brokenSet.has(wire.to_obj_id) || brokenSet.has(wire.from_var_id))
              const isWireActive =
                isCorrect === null &&
                (wire.from_var_id === activeId || wire.to_obj_id === activeId)
              return (
                <ReferenceWire3D
                  key={`ref-${wire.from_var_id}`}
                  start={sPos}
                  end={ePos}
                  label={wire.label || 'points to'}
                  isBroken={isWireBroken}
                  isNewest={isWireActive}
                  labelDistanceFactor={labelDistanceFactor}
                />
              )
            })}

            {/* Heap -> Heap Structural Pointer Links (left, right, next, index) */}
            {(structureLinks || []).map((lnk) => {
              const sPos = heapPosMap[lnk.from_obj_id]
              const ePos = heapPosMap[lnk.to_obj_id]
              if (!sPos || !ePos) return null
              const isLinkBroken =
                isCorrect === false &&
                (brokenSet.has(lnk.to_obj_id) ||
                  (!hasAnyHeapBroken ? false : brokenSet.has(lnk.from_obj_id) && brokenSet.size > 1))
              const isLinkActive =
                isCorrect === null &&
                (lnk.from_obj_id === activeId || lnk.to_obj_id === activeId)
              return (
                <StructureLink3D
                  key={`struct-${lnk.from_obj_id}-${lnk.to_obj_id}-${lnk.label || 'next'}`}
                  start={sPos}
                  end={ePos}
                  label={lnk.label || 'next'}
                  isBroken={isLinkBroken}
                  isNewest={isLinkActive}
                  labelDistanceFactor={labelDistanceFactor}
                />
              )
            })}
          </>
        )}

        {hasBroken && breakLabel && (
          <Html center position={warningPosition} zIndexRange={[9, 0]} style={{ pointerEvents: 'none' }}>
            <div className="px-3.5 py-1.5 rounded-full text-xs font-extrabold whitespace-nowrap border shadow-lg bg-rose-600/95 text-white border-rose-300 animate-pulse">
              {breakLabel}
            </div>
          </Html>
        )}
      </Canvas>
    </div>
  )
}
