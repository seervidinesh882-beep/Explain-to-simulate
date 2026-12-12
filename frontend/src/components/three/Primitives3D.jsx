import React, { useEffect, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { ContactShadows, Html, OrbitControls, RoundedBox } from '@react-three/drei'

const COLOR_HEX_MAP = {
  blue: '#0284C7',
  orange: '#F97316',
  green: '#10B981',
  purple: '#6366F1',
  teal: '#0D9488',
  red: '#EF4444',
}

export function resolveBlockColor(colorName) {
  if (!colorName) return COLOR_HEX_MAP.blue
  if (colorName.startsWith('#')) return colorName
  return COLOR_HEX_MAP[colorName.toLowerCase()] || COLOR_HEX_MAP.blue
}

/**
 * Offline-safe high-DPI CanvasTexture for crisp 3D labels.
 */
export function useLabelTexture({
  title,
  subtitle = '',
  bgColor = '#FFFFFF',
  titleColor = '#0F172A',
  subtitleColor = '#475569',
  badgeColor = '#0284C7',
  width = 512,
  height = 300,
}) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')

    if (ctx) {
      ctx.clearRect(0, 0, width, height)
      const pad = 16
      const r = 34

      ctx.fillStyle = bgColor
      ctx.beginPath()
      ctx.roundRect(pad, pad, width - pad * 2, height - pad * 2, r)
      ctx.fill()

      ctx.fillStyle = badgeColor
      ctx.fillRect(pad + 34, pad + 26, width - (pad + 34) * 2, 10)

      const safeTitle = String(title || '').trim()
      const lineMatch = safeTitle.match(/^(L\d+)\s*:\s*(.+)$/i)

      if (lineMatch) {
        const lineTag = lineMatch[1].toUpperCase()
        const bodyText = lineMatch[2].trim()

        // Crisp top-left line-number badge (L1, L2, ...)
        ctx.fillStyle = badgeColor
        ctx.beginPath()
        ctx.roundRect(pad + 24, pad + 52, 98, 44, 16)
        ctx.fill()

        ctx.fillStyle = '#FFFFFF'
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        ctx.font = '800 24px "SF Mono", Menlo, monospace'
        ctx.fillText(lineTag, pad + 73, pad + 74)

        if (subtitle) {
          ctx.fillStyle = subtitleColor
          ctx.textAlign = 'right'
          ctx.font = '800 20px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
          ctx.fillText(subtitle, width - pad - 28, pad + 74, width - 190)
        }

        // Action / code expression with smart 2-line wrap for readability
        ctx.fillStyle = titleColor
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        const maxTextWidth = width - 84
        ctx.font = '700 38px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'

        if (ctx.measureText(bodyText).width <= maxTextWidth) {
          ctx.fillText(bodyText, width / 2, height * 0.64, maxTextWidth)
        } else {
          ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
          const mid = Math.ceil(bodyText.length / 2)
          let splitAt = bodyText.lastIndexOf(' ', mid)
          if (splitAt < 4) splitAt = bodyText.indexOf(' ', mid)
          if (splitAt > 3 && splitAt < bodyText.length - 2) {
            const topLine = bodyText.slice(0, splitAt).trim()
            const botLine = bodyText.slice(splitAt + 1).trim()
            ctx.fillText(topLine, width / 2, height * 0.54, maxTextWidth)
            ctx.fillText(botLine, width / 2, height * 0.75, maxTextWidth)
          } else {
            ctx.fillText(bodyText, width / 2, height * 0.64, maxTextWidth)
          }
        }
      } else {
        ctx.fillStyle = titleColor
        ctx.textAlign = 'center'
        ctx.textBaseline = 'middle'
        const fontSize = safeTitle.length > 18 ? 34 : safeTitle.length > 12 ? 42 : 48
        ctx.font = `700 ${fontSize}px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif`
        ctx.fillText(safeTitle, width / 2, subtitle ? height * 0.48 : height * 0.55, width - 72)

        if (subtitle) {
          ctx.fillStyle = subtitleColor
          ctx.font = '600 26px "SF Mono", Menlo, monospace'
          ctx.fillText(subtitle, width / 2, height * 0.74, width - 72)
        }
      }
    }

    const tex = new THREE.CanvasTexture(canvas)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.anisotropy = 8
    tex.needsUpdate = true
    return tex
  }, [title, subtitle, bgColor, titleColor, subtitleColor, badgeColor, width, height])

  useEffect(() => {
    return () => {
      texture.dispose()
    }
  }, [texture])

  return texture
}

/**
 * Crisp 3D rounded diamond prism geometry centered at origin with flat front face.
 */
function createDiamondGeometry(halfW = 1.54, halfH = 0.86, depth = 0.44) {
  const shape = new THREE.Shape()
  const r = 0.14
  // Approaching top (0, halfH), right (halfW, 0), bottom (0, -halfH), left (-halfW, 0)
  shape.moveTo(-r, halfH - r * 0.56)
  shape.quadraticCurveTo(0, halfH, r, halfH - r * 0.56)
  shape.lineTo(halfW - r, r * 0.56)
  shape.quadraticCurveTo(halfW, 0, halfW - r, -r * 0.56)
  shape.lineTo(r, -(halfH - r * 0.56))
  shape.quadraticCurveTo(0, -halfH, -r, -(halfH - r * 0.56))
  shape.lineTo(-(halfW - r), -r * 0.56)
  shape.quadraticCurveTo(-halfW, 0, -(halfW - r), r * 0.56)
  shape.closePath()

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.05,
    bevelSegments: 3,
  })
  geo.translate(0, 0, -depth / 2)
  geo.computeVertexNormals()
  return geo
}

/**
 * Shape-aware 3D Flowchart Node (`start_oval`, `process_rect`, `decision_diamond`, `end_terminator`)
 * with crisp high-contrast dark typography (#0F172A), active highlight, and broken shake state.
 */
export function DataBlock3D({
  position = [0, 0, 0],
  size = [2.52, 1.06, 0.48],
  shape = 'process_rect',
  label,
  sublabel = '',
  color = 'blue',
  isActive = false,
  isBroken = false,
  labelDistanceFactor = 13,
  driftOffset = [0, -1.25, 0.2],
  phaseOffset = 0,
}) {
  const groupRef = useRef(null)
  const matRef = useRef(null)

  useLayoutEffect(() => {
    if (groupRef.current) {
      groupRef.current.scale.setScalar(0.08)
    }
  }, [])

  const diamondGeo = useMemo(
    () => (shape === 'decision_diamond' ? createDiamondGeometry(1.56, 0.88, 0.42) : null),
    [shape],
  )

  useEffect(() => {
    return () => {
      if (diamondGeo) diamondGeo.dispose()
    }
  }, [diamondGeo])

  const shapePalette = useMemo(() => {
    if (isBroken) {
      return {
        body: '#FEE2E2',
        rim: '#EF4444',
        emissive: '#FF2E63',
        badgeBg: 'bg-rose-50/95 border-rose-300',
        pillTagBg: 'bg-rose-600 text-white',
      }
    }
    if (shape === 'start_oval') {
      return {
        body: '#CCFBF1',
        rim: isActive ? '#F97316' : '#0F766E',
        emissive: isActive ? '#F97316' : '#14B8A6',
        badgeBg: 'bg-teal-50/92 border-teal-300/80',
        pillTagBg: 'bg-teal-700 text-white',
      }
    }
    if (shape === 'decision_diamond') {
      return {
        body: '#FEF3C7',
        rim: isActive ? '#F97316' : '#D97706',
        emissive: isActive ? '#F97316' : '#F59E0B',
        badgeBg: 'bg-amber-50/95 border-amber-300/90',
        pillTagBg: 'bg-amber-600 text-white',
      }
    }
    if (shape === 'end_terminator') {
      return {
        body: '#DCFCE7',
        rim: isActive ? '#F97316' : '#15803D',
        emissive: isActive ? '#F97316' : '#22C55E',
        badgeBg: 'bg-emerald-50/95 border-emerald-300/90',
        pillTagBg: 'bg-emerald-700 text-white',
      }
    }
    return {
      body: '#F8FAFF',
      rim: isActive ? '#F97316' : '#334155',
      emissive: isActive ? '#F97316' : '#4F46E5',
      badgeBg: 'bg-white/95 border-slate-300/90',
      pillTagBg: 'bg-indigo-600 text-white',
    }
  }, [isActive, isBroken, shape])

  useFrame((state, delta) => {
    const group = groupRef.current
    if (!group) return
    const t = state.clock.getElapsedTime()
    const lerpSpeed = Math.min(1, delta * 5.5)

    const targetX = position[0] + (isBroken ? driftOffset[0] : 0)
    const targetY =
      position[1] +
      (isBroken ? driftOffset[1] : 0) +
      Math.sin(t * 1.6 + phaseOffset) * 0.045
    const targetZ = position[2] + (isBroken ? driftOffset[2] : isActive ? 0.28 : 0)

    group.position.x = THREE.MathUtils.lerp(group.position.x, targetX, lerpSpeed)
    group.position.y = THREE.MathUtils.lerp(group.position.y, targetY, lerpSpeed)
    group.position.z = THREE.MathUtils.lerp(group.position.z, targetZ, lerpSpeed)

    const targetScale = isActive && !isBroken ? 1.1 + Math.sin(t * 4) * 0.025 : 1
    group.scale.setScalar(THREE.MathUtils.lerp(group.scale.x, targetScale, lerpSpeed))

    if (isBroken) {
      group.position.x += Math.sin(t * 42 + phaseOffset) * 0.03
      group.position.y += Math.cos(t * 36 + phaseOffset) * 0.02
      group.rotation.z = THREE.MathUtils.lerp(
        group.rotation.z,
        Math.sin(t * 16 + phaseOffset) * 0.1 - 0.09,
        lerpSpeed,
      )
    } else {
      group.rotation.z = THREE.MathUtils.lerp(group.rotation.z, 0, lerpSpeed)
    }

    if (matRef.current) {
      const targetEmissive = isBroken
        ? 0.38 + Math.sin(t * 10) * 0.12
        : isActive
          ? 0.22 + Math.sin(t * 5) * 0.07
          : 0.05
      matRef.current.emissiveIntensity = THREE.MathUtils.lerp(
        matRef.current.emissiveIntensity,
        targetEmissive,
        lerpSpeed,
      )
    }
  })

  return (
    <group ref={groupRef} position={position}>
      {shape === 'start_oval' && (
        <>
          <RoundedBox args={[2.54, 0.94, 0.48]} radius={0.45} smoothness={6} castShadow receiveShadow>
            <meshStandardMaterial
              ref={matRef}
              color={shapePalette.body}
              emissive={shapePalette.emissive}
              emissiveIntensity={0.08}
              roughness={0.22}
              metalness={0.05}
            />
          </RoundedBox>
          <RoundedBox args={[2.64, 1.04, 0.36]} radius={0.48} smoothness={6}>
            <meshStandardMaterial
              color={shapePalette.rim}
              emissive={shapePalette.rim}
              emissiveIntensity={isActive ? 0.55 : 0.18}
              roughness={0.3}
            />
          </RoundedBox>
        </>
      )}

      {shape === 'process_rect' && (
        <>
          <RoundedBox args={size} radius={0.14} smoothness={4} castShadow receiveShadow>
            <meshStandardMaterial
              ref={matRef}
              color={shapePalette.body}
              emissive={shapePalette.emissive}
              emissiveIntensity={0.06}
              roughness={0.2}
              metalness={0.05}
            />
          </RoundedBox>
          <RoundedBox args={[size[0] + 0.1, size[1] + 0.1, size[2] - 0.12]} radius={0.16} smoothness={4}>
            <meshStandardMaterial
              color={shapePalette.rim}
              emissive={shapePalette.rim}
              emissiveIntensity={isActive ? 0.55 : 0.15}
              roughness={0.32}
            />
          </RoundedBox>
        </>
      )}

      {shape === 'decision_diamond' && diamondGeo && (
        <>
          <mesh geometry={diamondGeo} castShadow receiveShadow>
            <meshStandardMaterial
              ref={matRef}
              color={shapePalette.body}
              emissive={shapePalette.emissive}
              emissiveIntensity={0.08}
              roughness={0.22}
              metalness={0.06}
            />
          </mesh>
          <mesh geometry={diamondGeo} position={[0, 0, -0.04]} scale={[1.05, 1.06, 0.72]}>
            <meshStandardMaterial
              color={shapePalette.rim}
              emissive={shapePalette.rim}
              emissiveIntensity={isActive ? 0.55 : 0.18}
              roughness={0.3}
            />
          </mesh>
        </>
      )}

      {shape === 'end_terminator' && (
        <group rotation={[Math.PI / 2, 0, 0]} scale={[1.18, 1, 0.72]}>
          <mesh rotation={[0, Math.PI / 8, 0]} castShadow receiveShadow>
            <cylinderGeometry args={[0.84, 0.84, 0.46, 8]} />
            <meshStandardMaterial
              ref={matRef}
              color={shapePalette.body}
              emissive={shapePalette.emissive}
              emissiveIntensity={0.08}
              roughness={0.22}
              metalness={0.06}
            />
          </mesh>
          <mesh position={[0, -0.02, 0]} rotation={[0, Math.PI / 8, 0]} scale={[1.06, 0.74, 1.07]}>
            <cylinderGeometry args={[0.84, 0.84, 0.46, 8]} />
            <meshStandardMaterial
              color={shapePalette.rim}
              emissive={shapePalette.rim}
              emissiveIntensity={isActive ? 0.55 : 0.18}
              roughness={0.3}
            />
          </mesh>
        </group>
      )}

      {/* High-contrast crisp readable DOM label directly centered on the 3D shape */}
      <Html
        center
        position={[0, 0, 0.34]}
        distanceFactor={labelDistanceFactor}
        zIndexRange={[6, 0]}
        style={{ pointerEvents: 'none' }}
      >
        <div
          className={`px-3 py-1.5 rounded-xl border shadow-sm text-center backdrop-blur-sm select-none ${shapePalette.badgeBg} ${
            shape === 'end_terminator' ? 'min-w-[80px] max-w-[130px]' : 'min-w-[126px] max-w-[200px]'
          } ${isActive && !isBroken ? 'ring-2 ring-orange-500/60' : ''}`}
        >
          {isActive && !isBroken && (
            <span className="inline-block px-2 py-0.5 mb-1 rounded-full bg-orange-500 text-white text-[9px] font-extrabold uppercase tracking-wider">
              Active Line
            </span>
          )}
          <div className="font-mono text-[13px] font-extrabold leading-snug text-slate-900 break-words">
            {label}
          </div>
          {sublabel && (
            <div className="text-[10px] font-bold text-slate-600 mt-0.5">{sublabel}</div>
          )}
        </div>
      </Html>
    </group>
  )
}

/**
 * Distinct real-life analogy 3D shapes: train_engine, train_coach, plate, shelf, token, block.
 */
export function AnalogyObject3D({
  position = [0, 0, 0],
  label,
  shape = 'block',
  color = 'blue',
  isActive = false,
  phaseOffset = 0,
}) {
  const groupRef = useRef(null)
  const hex = resolveBlockColor(color)

  useFrame((state, delta) => {
    const group = groupRef.current
    if (!group) return
    const t = state.clock.getElapsedTime()
    const lerpSpeed = Math.min(1, delta * 5.5)

    const targetY = position[1] + Math.sin(t * 1.8 + phaseOffset) * 0.06
    const targetZ = position[2] + (isActive ? 0.28 : 0)
    const targetScale = isActive ? 1.1 : 1.0

    group.position.x = THREE.MathUtils.lerp(group.position.x, position[0], lerpSpeed)
    group.position.y = THREE.MathUtils.lerp(group.position.y, targetY, lerpSpeed)
    group.position.z = THREE.MathUtils.lerp(group.position.z, targetZ, lerpSpeed)
    group.scale.setScalar(THREE.MathUtils.lerp(group.scale.x, targetScale, lerpSpeed))
  })

  return (
    <group ref={groupRef} position={position}>
      {shape === 'train_engine' && (
        <group>
          <RoundedBox args={[1.65, 0.72, 0.86]} radius={0.12} position={[0, -0.05, 0]} castShadow>
            <meshStandardMaterial color={hex} emissive={hex} emissiveIntensity={isActive ? 0.25 : 0.08} roughness={0.25} />
          </RoundedBox>
          <RoundedBox args={[0.72, 0.55, 0.8]} radius={0.1} position={[-0.38, 0.45, 0]} castShadow>
            <meshStandardMaterial color="#FFF7ED" roughness={0.3} />
          </RoundedBox>
          <mesh position={[0.45, 0.52, 0]} castShadow>
            <cylinderGeometry args={[0.14, 0.18, 0.42, 16]} />
            <meshStandardMaterial color="#334155" roughness={0.35} />
          </mesh>
          {[-0.5, 0.5].map((wx) => (
            <mesh key={wx} position={[wx, -0.46, 0.36]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.18, 0.18, 0.14, 20]} />
              <meshStandardMaterial color="#1E293B" />
            </mesh>
          ))}
        </group>
      )}

      {shape === 'train_coach' && (
        <group>
          <RoundedBox args={[1.6, 0.82, 0.84]} radius={0.14} position={[0, 0.02, 0]} castShadow>
            <meshStandardMaterial color={hex} emissive={hex} emissiveIntensity={isActive ? 0.25 : 0.08} roughness={0.25} />
          </RoundedBox>
          <RoundedBox args={[1.4, 0.14, 0.76]} radius={0.05} position={[0, 0.48, 0]}>
            <meshStandardMaterial color="#F8FAFC" roughness={0.3} />
          </RoundedBox>
          {[-0.48, 0.48].map((wx) => (
            <mesh key={wx} position={[wx, -0.45, 0.35]} rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.17, 0.17, 0.14, 20]} />
              <meshStandardMaterial color="#1E293B" />
            </mesh>
          ))}
        </group>
      )}

      {shape === 'plate' && (
        <group>
          <mesh castShadow receiveShadow>
            <cylinderGeometry args={[1.05, 0.85, 0.24, 32]} />
            <meshStandardMaterial color={hex} emissive={hex} emissiveIntensity={isActive ? 0.25 : 0.08} roughness={0.2} />
          </mesh>
          <mesh position={[0, 0.12, 0]}>
            <cylinderGeometry args={[0.78, 0.78, 0.06, 32]} />
            <meshStandardMaterial color="#FFFFFF" roughness={0.18} />
          </mesh>
        </group>
      )}

      {shape === 'shelf' && (
        <group>
          <RoundedBox args={[1.85, 0.22, 0.95]} radius={0.06} position={[0, -0.25, 0]} castShadow>
            <meshStandardMaterial color="#D97706" roughness={0.4} />
          </RoundedBox>
          <RoundedBox args={[1.25, 0.65, 0.65]} radius={0.12} position={[0, 0.18, 0]} castShadow>
            <meshStandardMaterial color={hex} emissive={hex} emissiveIntensity={isActive ? 0.25 : 0.08} roughness={0.24} />
          </RoundedBox>
        </group>
      )}

      {shape === 'token' && (
        <group rotation={[Math.PI / 2, 0, 0]}>
          <mesh castShadow>
            <cylinderGeometry args={[0.75, 0.75, 0.24, 32]} />
            <meshStandardMaterial color={hex} emissive={hex} emissiveIntensity={isActive ? 0.28 : 0.08} roughness={0.2} metalness={0.15} />
          </mesh>
        </group>
      )}

      {shape === 'block' && (
        <RoundedBox args={[1.55, 0.9, 0.72]} radius={0.16} smoothness={4} castShadow receiveShadow>
          <meshStandardMaterial color={hex} emissive={hex} emissiveIntensity={isActive ? 0.25 : 0.08} roughness={0.24} />
        </RoundedBox>
      )}

      {/* Clean crisp pill label above object */}
      <Html center position={[0, shape === 'plate' ? 0.45 : 0.82, 0.2]} distanceFactor={8}>
        <div
          className={`px-3 py-1 rounded-full text-xs font-bold whitespace-nowrap border shadow-sm transition ${
            isActive
              ? 'bg-orange-500 text-white border-orange-300 ring-2 ring-orange-500/30'
              : 'bg-white/95 text-slate-800 border-slate-200'
          }`}
        >
          {label}
        </div>
      </Html>
    </group>
  )
}

/**
 * Build a smooth rounded-corner orthogonal CurvePath through 3D waypoints so flowchart elbows look crisp.
 */
function buildRoundedOrthogonalPath(waypoints) {
  const path = new THREE.CurvePath()
  if (waypoints.length < 2) return path

  const pts = waypoints.map((p) => (p instanceof THREE.Vector3 ? p : new THREE.Vector3(...p)))
  if (pts.length === 2) {
    path.add(new THREE.LineCurve3(pts[0], pts[1]))
    return path
  }

  const cornerRadius = 0.26
  let prevEnd = pts[0]

  for (let i = 1; i < pts.length - 1; i += 1) {
    const a = pts[i - 1]
    const b = pts[i]
    const c = pts[i + 1]
    const vIn = new THREE.Vector3().subVectors(b, a)
    const vOut = new THREE.Vector3().subVectors(c, b)
    const lenIn = vIn.length()
    const lenOut = vOut.length()
    const r = Math.min(cornerRadius, lenIn * 0.35, lenOut * 0.35)

    if (r < 0.02 || lenIn < 0.01 || lenOut < 0.01) {
      path.add(new THREE.LineCurve3(prevEnd, b))
      prevEnd = b
      continue
    }

    const beforeCorner = b.clone().addScaledVector(vIn.normalize(), -r)
    const afterCorner = b.clone().addScaledVector(vOut.normalize(), r)

    if (prevEnd.distanceTo(beforeCorner) > 0.01) {
      path.add(new THREE.LineCurve3(prevEnd, beforeCorner))
    }
    path.add(new THREE.QuadraticBezierCurve3(beforeCorner, b, afterCorner))
    prevEnd = afterCorner
  }

  const last = pts[pts.length - 1]
  if (prevEnd.distanceTo(last) > 0.01) {
    path.add(new THREE.LineCurve3(prevEnd, last))
  }
  return path
}

/**
 * 3D Orthogonal / Curved Flowchart Arrow supporting Yes (Green), No (Red), Loop (Purple), and Flow (Blue).
 */
export function ConnectorArrow3D({
  start = [0, 0, 0],
  end = [1, 0, 0],
  startShape = 'process_rect',
  endShape = 'process_rect',
  branchType = 'flow',
  isBroken = false,
  isNewest = false,
  label = '',
  labelDistanceFactor = 13,
  color = '#2563EB',
  thickness = 0.056,
}) {
  const groupRef = useRef(null)
  const pulseRef = useRef(null)
  const shaftMatRef = useRef(null)
  const headMatRef = useRef(null)

  const bType = String(branchType || 'flow').toLowerCase()
  const isLoop = bType === 'loop' || String(label || '').toLowerCase().includes('loop')
  const isYes = bType === 'yes'
  const isNo = bType === 'no'

  const arrowColor = isBroken
    ? '#FF2E63'
    : isYes
      ? '#16A34A'
      : isNo
        ? '#DC2626'
        : isLoop
          ? '#7C3AED'
          : color

  const displayLabel = isBroken
    ? 'Broken link!'
    : label || (isYes ? 'Yes' : isNo ? 'No' : isLoop ? 'loop' : '')

  const arrowGeometry = useMemo(() => {
    const startVec = new THREE.Vector3(...start)
    const endVec = new THREE.Vector3(...end)
    const delta = new THREE.Vector3().subVectors(endVec, startVec)
    const rawDist = delta.length()
    if (rawDist < 0.05) return null

    const dx = delta.x
    const dy = delta.y

    const startSideX = startShape === 'decision_diamond' ? 1.56 : 1.32
    const startBotY = startShape === 'decision_diamond' ? 0.88 : 0.62
    const endTopY = endShape === 'decision_diamond' ? 0.92 : 0.64
    const endSideX = endShape === 'decision_diamond' ? 1.58 : 1.34

    // Case 0: Horizontal / analogy objects (|dy| < 0.35 and |dx| > 0.5)
    if (Math.abs(dy) < 0.35 && Math.abs(dx) > 0.5 && !isLoop) {
      const dir = delta.clone().normalize()
      const totalLen = Math.max(0.32, rawDist - 1.48)
      const mid = new THREE.Vector3().addVectors(startVec, endVec).multiplyScalar(0.5)
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir)
      return {
        isPath: false,
        length: totalLen,
        quaternion: quat,
        baseOffset: [mid.x, mid.y, mid.z],
        pillLocal: [0, 0.28, 0.14],
      }
    }

    let pathCurve = null
    let pillPos = [0, 0, 0]

    // Case 1: Loop edge curving cleanly around the outer left gutter back up to loop diamond
    if (isLoop || dy > 0.25) {
      const p0 = new THREE.Vector3(startVec.x - startSideX, startVec.y, 0.08)
      const gutterX = Math.min(startVec.x, endVec.x) - 2.35
      const p1 = new THREE.Vector3(gutterX, startVec.y, 0.18)
      const p2 = new THREE.Vector3(gutterX, endVec.y, 0.18)
      const p3 = new THREE.Vector3(endVec.x - endSideX, endVec.y, 0.08)
      pathCurve = buildRoundedOrthogonalPath([p0, p1, p2, p3])
      pillPos = [gutterX - 0.15, (startVec.y + endVec.y) * 0.5, 0.26]
    }
    // Case 2: Straight vertical drop down
    else if (Math.abs(dx) < 0.35 && Math.abs(dy) < 3.4) {
      const p0 = new THREE.Vector3(startVec.x, startVec.y - startBotY, 0)
      const p1 = new THREE.Vector3(endVec.x, endVec.y + endTopY, 0)
      pathCurve = buildRoundedOrthogonalPath([p0, p1])
      pillPos = [startVec.x + 0.42, (p0.y + p1.y) * 0.5, 0.16]
    }
    // Case 3: Diamond Yes (left) or No (right) orthogonal side-exit elbow
    else if ((isYes && dx < -0.35) || (isNo && dx > 0.35)) {
      const sideSign = dx < 0 ? -1 : 1
      const p0 = new THREE.Vector3(startVec.x + sideSign * startSideX, startVec.y, 0)
      const p1 = new THREE.Vector3(endVec.x, startVec.y, 0)
      const p2 = new THREE.Vector3(endVec.x, endVec.y + endTopY, 0)
      pathCurve = buildRoundedOrthogonalPath([p0, p1, p2])
      pillPos = [(p0.x + p1.x) * 0.5, startVec.y + 0.22, 0.16]
    }
    // Case 4: Long vertical/No bypass jumping over intermediate rows -> sweep safely around right side
    else if (isNo && Math.abs(dx) < 0.35 && Math.abs(dy) >= 3.4) {
      const p0 = new THREE.Vector3(startVec.x + startSideX, startVec.y, 0.1)
      const bypassX = startVec.x + 2.35
      const p1 = new THREE.Vector3(bypassX, startVec.y, 0.25)
      const p2 = new THREE.Vector3(bypassX, endVec.y + endTopY + 0.65, 0.25)
      const p3 = new THREE.Vector3(endVec.x, endVec.y + endTopY + 0.65, 0.1)
      const p4 = new THREE.Vector3(endVec.x, endVec.y + endTopY, 0)
      pathCurve = buildRoundedOrthogonalPath([p0, p1, p2, p3, p4])
      pillPos = [(p0.x + p1.x) * 0.5 + 0.2, startVec.y + 0.22, 0.3]
    }
    // Case 5: Branch merge / diagonal flow into merge block or End terminator
    else {
      const p0 = new THREE.Vector3(startVec.x, startVec.y - startBotY, 0)
      const elbowY = Math.min(startVec.y - startBotY - 0.55, endVec.y + endTopY + 0.65)
      const p1 = new THREE.Vector3(startVec.x, elbowY, 0.05)
      const p2 = new THREE.Vector3(endVec.x, elbowY, 0.05)
      const p3 = new THREE.Vector3(endVec.x, endVec.y + endTopY, 0)
      pathCurve = buildRoundedOrthogonalPath([p0, p1, p2, p3])
      pillPos = [(p1.x + p2.x) * 0.5, elbowY + 0.2, 0.16]
    }

    const headLen = 0.28
    const tipPt = pathCurve.getPoint(1)
    const tipDir = pathCurve.getTangent(1).normalize()
    const shaftEnd = tipPt.clone().addScaledVector(tipDir, -headLen * 0.72)

    // Trim tube slightly before cone tip so cone sits flush cleanly at end edge
    const tubeGeo = new THREE.TubeGeometry(pathCurve, 44, thickness * 0.78, 10, false)
    const tipQuat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), tipDir)

    return {
      isPath: true,
      pathCurve,
      tubeGeo,
      headLen,
      tipPt: [shaftEnd.x, shaftEnd.y, shaftEnd.z],
      tipQuat,
      baseOffset: [0, 0, 0],
      pillLocal: pillPos,
    }
  }, [start, end, startShape, endShape, isLoop, isYes, isNo, thickness])

  useEffect(() => {
    const geo = arrowGeometry?.tubeGeo
    return () => {
      if (geo) geo.dispose()
    }
  }, [arrowGeometry])

  const length = arrowGeometry?.length ?? 0.5
  const baseOffset = arrowGeometry?.baseOffset ?? [0, 0, 0]
  const quaternion = arrowGeometry?.quaternion
  const headLength = Math.min(0.32, length * 0.42)
  const shaftLength = Math.max(0.14, length - headLength)

  useFrame((state, delta) => {
    const group = groupRef.current
    if (!group || !arrowGeometry) return
    const t = state.clock.getElapsedTime()
    const lerpSpeed = Math.min(1, delta * 6)

    group.position.x = THREE.MathUtils.lerp(group.position.x, baseOffset[0], lerpSpeed)
    group.position.y = THREE.MathUtils.lerp(
      group.position.y,
      baseOffset[1] + (isBroken ? -0.45 : 0),
      lerpSpeed,
    )
    group.position.z = THREE.MathUtils.lerp(group.position.z, baseOffset[2], lerpSpeed)

    if (isBroken) {
      group.rotation.z = THREE.MathUtils.lerp(
        group.rotation.z,
        -0.38 + Math.sin(t * 28) * 0.08,
        lerpSpeed,
      )
    } else {
      group.rotation.z = THREE.MathUtils.lerp(group.rotation.z, 0, lerpSpeed)
    }

    const pulseEmission = isBroken
      ? 0.72
      : isNewest
        ? 0.55 + Math.sin(t * 7.5) * 0.22
        : 0.22
    if (shaftMatRef.current) {
      shaftMatRef.current.emissiveIntensity = pulseEmission
    }
    if (headMatRef.current) {
      headMatRef.current.emissiveIntensity = pulseEmission + 0.08
    }

    if (pulseRef.current && !isBroken && (isNewest || isLoop)) {
      const phase = (t * 0.9) % 1
      if (arrowGeometry.isPath && arrowGeometry.pathCurve) {
        pulseRef.current.position.copy(arrowGeometry.pathCurve.getPoint(phase))
      } else {
        pulseRef.current.position.set(
          0,
          THREE.MathUtils.lerp(-length * 0.45, length * 0.36, phase),
          0,
        )
      }
    }
  })

  if (!arrowGeometry) return null

  return (
    <group ref={groupRef} position={baseOffset}>
      {arrowGeometry.isPath ? (
        <>
          <mesh geometry={arrowGeometry.tubeGeo} castShadow>
            <meshStandardMaterial
              ref={shaftMatRef}
              color={arrowColor}
              emissive={arrowColor}
              emissiveIntensity={0.22}
              roughness={0.22}
            />
          </mesh>
          <mesh position={arrowGeometry.tipPt} quaternion={arrowGeometry.tipQuat} castShadow>
            <coneGeometry args={[thickness * 2.4, arrowGeometry.headLen, 20]} />
            <meshStandardMaterial
              ref={headMatRef}
              color={arrowColor}
              emissive={arrowColor}
              emissiveIntensity={0.28}
              roughness={0.2}
            />
          </mesh>
          {!isBroken && (isNewest || isLoop) && (
            <mesh ref={pulseRef}>
              <sphereGeometry args={[thickness * 1.95, 16, 16]} />
              <meshStandardMaterial
                color="#FFFFFF"
                emissive={arrowColor}
                emissiveIntensity={1.1}
                roughness={0.1}
              />
            </mesh>
          )}
        </>
      ) : (
        <group quaternion={quaternion}>
          <mesh position={[0, -headLength * 0.5, 0]} castShadow>
            <cylinderGeometry args={[thickness, thickness, shaftLength, 16]} />
            <meshStandardMaterial
              ref={shaftMatRef}
              color={arrowColor}
              emissive={arrowColor}
              emissiveIntensity={isBroken ? 0.65 : isNewest ? 0.55 : 0.24}
              roughness={0.22}
            />
          </mesh>
          <mesh position={[0, shaftLength * 0.5, 0]} castShadow>
            <coneGeometry args={[thickness * 2.45, headLength, 20]} />
            <meshStandardMaterial
              ref={headMatRef}
              color={arrowColor}
              emissive={arrowColor}
              emissiveIntensity={isBroken ? 0.72 : isNewest ? 0.65 : 0.28}
              roughness={0.2}
            />
          </mesh>
          {!isBroken && isNewest && (
            <mesh ref={pulseRef}>
              <sphereGeometry args={[thickness * 1.9, 16, 16]} />
              <meshStandardMaterial
                color="#FFFFFF"
                emissive={arrowColor}
                emissiveIntensity={1.1}
                roughness={0.1}
              />
            </mesh>
          )}
        </group>
      )}

      {displayLabel && (
        <Html
          center
          position={arrowGeometry.pillLocal}
          distanceFactor={labelDistanceFactor}
          zIndexRange={[7, 0]}
          style={{ pointerEvents: 'none' }}
        >
          <div
            className={`px-2.5 py-0.5 rounded-full text-[11px] font-extrabold whitespace-nowrap border shadow-sm select-none ${
              isBroken
                ? 'bg-rose-600 text-white border-rose-300'
                : isYes
                  ? 'bg-green-600 text-white border-green-300'
                  : isNo
                    ? 'bg-red-600 text-white border-red-300'
                    : isLoop
                      ? 'bg-violet-600 text-white border-violet-300'
                      : 'bg-white/95 text-slate-800 border-slate-300'
            }`}
          >
            {displayLabel}
          </div>
        </Html>
      )}
    </group>
  )
}

/**
 * Two labeled 3D Memory Zones:
 * - Left pedestal: STACK (Functions & Variables) centered at x = -4.2
 * - Right pedestal: HEAP / MEMORY (Live Objects & Data) spanning x = 0.5..5.5
 */
export function MemoryZonePlatforms3D({
  labelDistanceFactor = 14,
}) {
  return (
    <group>
      {/* Left STACK Pedestal */}
      <RoundedBox args={[3.75, 6.8, 0.22]} radius={0.22} smoothness={4} position={[-4.2, 0.15, -0.68]} receiveShadow>
        <meshStandardMaterial color="#EEF2FF" roughness={0.55} metalness={0.04} />
      </RoundedBox>
      <RoundedBox args={[3.86, 6.9, 0.14]} radius={0.24} smoothness={4} position={[-4.2, 0.15, -0.76]}>
        <meshStandardMaterial color="#6366F1" emissive="#4F46E5" emissiveIntensity={0.14} roughness={0.4} />
      </RoundedBox>

      {/* Center Frosted Zone Divider Bar */}
      <RoundedBox args={[0.08, 6.4, 0.3]} radius={0.04} position={[-1.45, 0.15, -0.5]}>
        <meshStandardMaterial color="#CBD5E1" transparent opacity={0.65} roughness={0.3} />
      </RoundedBox>

      {/* Right HEAP / MEMORY Pedestal */}
      <RoundedBox args={[6.4, 6.8, 0.22]} radius={0.22} smoothness={4} position={[3.0, 0.15, -0.68]} receiveShadow>
        <meshStandardMaterial color="#F0F9FF" roughness={0.52} metalness={0.04} />
      </RoundedBox>
      <RoundedBox args={[6.52, 6.9, 0.14]} radius={0.24} smoothness={4} position={[3.0, 0.15, -0.76]}>
        <meshStandardMaterial color="#0284C7" emissive="#0EA5E9" emissiveIntensity={0.14} roughness={0.4} />
      </RoundedBox>

      {/* Top Zone Banner Labels */}
      <Html center position={[-4.2, 3.92, -0.2]} distanceFactor={labelDistanceFactor} zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
        <div className="px-3.5 py-1 rounded-full bg-indigo-600/95 text-white border border-indigo-300 shadow-md text-[11px] font-extrabold uppercase tracking-wider whitespace-nowrap select-none">
          STACK (Functions &amp; Variables)
        </div>
      </Html>

      <Html center position={[3.0, 3.92, -0.2]} distanceFactor={labelDistanceFactor} zIndexRange={[5, 0]} style={{ pointerEvents: 'none' }}>
        <div className="px-3.5 py-1 rounded-full bg-sky-600/95 text-white border border-sky-300 shadow-md text-[11px] font-extrabold uppercase tracking-wider whitespace-nowrap select-none">
          HEAP / MEMORY (Live Objects &amp; Data)
        </div>
      </Html>
    </group>
  )
}

/**
 * Single 3D variable tile inside a Stack Frame pedestal.
 */
export function StackVariable3D({
  variable,
  isActive = false,
  labelDistanceFactor = 14,
}) {
  const groupRef = useRef(null)
  const matRef = useRef(null)

  useLayoutEffect(() => {
    if (groupRef.current) {
      groupRef.current.scale.setScalar(0.1)
    }
  }, [])

  const targetPos = [variable.x ?? -4.2, variable.y ?? 2.0, variable.z ?? 0.0]

  useFrame((state, delta) => {
    const g = groupRef.current
    if (!g) return
    const t = state.clock.getElapsedTime()
    const lerpSpeed = Math.min(1, delta * 6.5)

    g.position.x = THREE.MathUtils.lerp(g.position.x, targetPos[0], lerpSpeed)
    g.position.y = THREE.MathUtils.lerp(g.position.y, targetPos[1], lerpSpeed)
    g.position.z = THREE.MathUtils.lerp(g.position.z, targetPos[2] + (isActive ? 0.24 : 0.04), lerpSpeed)

    const targetScale = isActive ? 1.07 + Math.sin(t * 4.5) * 0.02 : 1.0
    g.scale.setScalar(THREE.MathUtils.lerp(g.scale.x, targetScale, lerpSpeed))

    if (matRef.current) {
      matRef.current.emissiveIntensity = THREE.MathUtils.lerp(
        matRef.current.emissiveIntensity,
        isActive ? 0.35 : 0.06,
        lerpSpeed,
      )
    }
  })

  return (
    <group ref={groupRef} position={targetPos}>
      <RoundedBox args={[2.54, 0.78, 0.36]} radius={0.14} smoothness={4} castShadow receiveShadow>
        <meshStandardMaterial
          ref={matRef}
          color={isActive ? '#FFF7ED' : '#FFFFFF'}
          emissive={isActive ? '#F97316' : '#6366F1'}
          emissiveIntensity={0.08}
          roughness={0.24}
        />
      </RoundedBox>
      <RoundedBox args={[2.62, 0.86, 0.26]} radius={0.16} smoothness={4}>
        <meshStandardMaterial
          color={isActive ? '#F97316' : '#4F46E5'}
          emissive={isActive ? '#F97316' : '#4F46E5'}
          emissiveIntensity={isActive ? 0.55 : 0.16}
          roughness={0.35}
        />
      </RoundedBox>

      <Html
        center
        position={[0, 0, 0.24]}
        distanceFactor={labelDistanceFactor}
        zIndexRange={[6, 0]}
        style={{ pointerEvents: 'none' }}
      >
        <div
          className={`w-[196px] px-2.5 py-1 rounded-xl border shadow-sm flex items-center justify-between gap-2 select-none ${
            isActive
              ? 'bg-orange-50/95 border-orange-400 ring-2 ring-orange-400/40'
              : 'bg-white/95 border-indigo-200'
          }`}
        >
          <span className="font-mono text-xs font-extrabold text-slate-900 truncate">
            {variable.name}
          </span>
          <span
            className={`px-2 py-0.5 rounded-md font-mono text-[10px] font-bold truncate max-w-[106px] ${
              isActive ? 'bg-orange-500 text-white' : 'bg-indigo-100 text-indigo-800'
            }`}
          >
            {variable.value_display}
          </span>
        </div>
      </Html>
    </group>
  )
}

/**
 * Translucent Stack Frame pedestal holding live local variables and function name badge.
 */
export function StackFramePedestal3D({
  frame,
  activeTargetId = null,
  labelDistanceFactor = 14,
}) {
  const vars = frame.variables || []
  const ys = vars.map((v) => v.y ?? 0)
  const minY = ys.length ? Math.min(...ys) : 1.0
  const maxY = ys.length ? Math.max(...ys) : 1.0
  const centerY = (minY + maxY) / 2
  const spanH = Math.max(1.38, maxY - minY + 1.25)

  return (
    <group>
      {/* Translucent frosted glass pedestal behind this frame's variables */}
      <RoundedBox args={[3.05, spanH, 0.26]} radius={0.18} smoothness={4} position={[-4.2, centerY, -0.26]}>
        <meshStandardMaterial
          color="#C7D2FE"
          emissive="#4F46E5"
          emissiveIntensity={0.08}
          transparent
          opacity={0.42}
          roughness={0.22}
        />
      </RoundedBox>

      <Html
        center
        position={[-4.2, maxY + 0.62, 0.05]}
        distanceFactor={labelDistanceFactor}
        zIndexRange={[6, 0]}
        style={{ pointerEvents: 'none' }}
      >
        <div className="px-2.5 py-0.5 rounded-lg bg-slate-900/92 text-amber-200 border border-slate-700 font-mono text-[10px] font-bold whitespace-nowrap shadow-sm select-none">
          {frame.function_name}
        </div>
      </Html>

      {vars.map((v) => (
        <StackVariable3D
          key={v.id}
          variable={v}
          isActive={v.id === activeTargetId}
          labelDistanceFactor={labelDistanceFactor}
        />
      ))}
    </group>
  )
}

/**
 * Glossy 3D Heap Memory Object (`node_sphere`, `array_cell`, or `null_badge`) with broken shake & detach.
 */
export function HeapObject3D({
  obj,
  isActive = false,
  isBroken = false,
  labelDistanceFactor = 14,
  phaseOffset = 0,
}) {
  const groupRef = useRef(null)
  const matRef = useRef(null)

  useLayoutEffect(() => {
    if (groupRef.current) {
      groupRef.current.scale.setScalar(0.1)
    }
  }, [])

  const shape = obj.shape || 'node_sphere'
  const baseHex = isBroken ? '#EF4444' : resolveBlockColor(obj.color || 'blue')
  const emissiveHex = isBroken ? '#FF2E63' : isActive ? '#F97316' : baseHex
  const pos = [obj.x ?? 2.4, obj.y ?? 1.5, obj.z ?? 0.0]

  useFrame((state, delta) => {
    const g = groupRef.current
    if (!g) return
    const t = state.clock.getElapsedTime()
    const lerpSpeed = Math.min(1, delta * 5.8)

    const driftX = isBroken ? (phaseOffset % 2 === 0 ? 0.35 : -0.25) : 0
    const driftY = isBroken ? -1.4 : Math.sin(t * 1.8 + phaseOffset) * 0.055
    const driftZ = isBroken ? 0.35 : isActive ? 0.28 : 0

    g.position.x = THREE.MathUtils.lerp(g.position.x, pos[0] + driftX, lerpSpeed)
    g.position.y = THREE.MathUtils.lerp(g.position.y, pos[1] + driftY, lerpSpeed)
    g.position.z = THREE.MathUtils.lerp(g.position.z, pos[2] + driftZ, lerpSpeed)

    const targetScale = isActive && !isBroken ? 1.13 + Math.sin(t * 4.5) * 0.03 : 1.0
    g.scale.setScalar(THREE.MathUtils.lerp(g.scale.x, targetScale, lerpSpeed))

    if (isBroken) {
      g.position.x += Math.sin(t * 40 + phaseOffset) * 0.035
      g.position.y += Math.cos(t * 34 + phaseOffset) * 0.025
      g.rotation.z = THREE.MathUtils.lerp(g.rotation.z, Math.sin(t * 16) * 0.1 - 0.12, lerpSpeed)
    } else {
      g.rotation.z = THREE.MathUtils.lerp(g.rotation.z, 0, lerpSpeed)
    }

    if (matRef.current) {
      const targetEmissive = isBroken
        ? 0.55 + Math.sin(t * 10) * 0.14
        : isActive
          ? 0.36 + Math.sin(t * 5) * 0.08
          : 0.16
      matRef.current.emissiveIntensity = THREE.MathUtils.lerp(
        matRef.current.emissiveIntensity,
        targetEmissive,
        lerpSpeed,
      )
    }
  })

  return (
    <group ref={groupRef} position={pos}>
      {shape === 'node_sphere' && (
        <>
          <mesh castShadow receiveShadow>
            <sphereGeometry args={[0.6, 32, 32]} />
            <meshStandardMaterial
              ref={matRef}
              color={baseHex}
              emissive={emissiveHex}
              emissiveIntensity={0.18}
              roughness={0.16}
              metalness={0.14}
            />
          </mesh>
          <mesh rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.7, 0.03, 12, 40]} />
            <meshStandardMaterial
              color={isBroken ? '#FF2E63' : isActive ? '#F97316' : '#FFFFFF'}
              emissive={isBroken ? '#FF2E63' : isActive ? '#F97316' : baseHex}
              emissiveIntensity={isActive || isBroken ? 0.85 : 0.25}
              transparent
              opacity={isActive || isBroken ? 0.92 : 0.45}
            />
          </mesh>
        </>
      )}

      {shape === 'array_cell' && (
        <RoundedBox args={[1.22, 0.92, 0.6]} radius={0.16} smoothness={4} castShadow receiveShadow>
          <meshStandardMaterial
            ref={matRef}
            color={baseHex}
            emissive={emissiveHex}
            emissiveIntensity={0.16}
            roughness={0.2}
            metalness={0.1}
          />
        </RoundedBox>
      )}

      {shape === 'null_badge' && (
        <RoundedBox args={[1.16, 0.62, 0.38]} radius={0.26} smoothness={4} castShadow receiveShadow>
          <meshStandardMaterial
            ref={matRef}
            color={isBroken ? '#EF4444' : '#64748B'}
            emissive={isBroken ? '#FF2E63' : '#475569'}
            emissiveIntensity={0.2}
            roughness={0.28}
          />
        </RoundedBox>
      )}

      <Html
        center
        position={[0, 0, 0.68]}
        distanceFactor={labelDistanceFactor}
        zIndexRange={[6, 0]}
        style={{ pointerEvents: 'none' }}
      >
        <div
          className={`px-2.5 py-1 rounded-xl border shadow-md text-center select-none ${
            isBroken
              ? 'bg-rose-50/95 border-rose-400 ring-2 ring-rose-500/40'
              : isActive
                ? 'bg-white/98 border-orange-400 ring-2 ring-orange-400/50'
                : 'bg-white/95 border-slate-200'
          }`}
        >
          <div className="font-mono text-xs font-extrabold text-slate-900 whitespace-nowrap">
            {obj.value}
          </div>
          {obj.role && (
            <div
              className={`text-[9px] font-bold uppercase tracking-wider whitespace-nowrap mt-0.5 ${
                isBroken ? 'text-rose-600' : 'text-sky-700'
              }`}
            >
              {obj.role}
            </div>
          )}
        </div>
      </Html>
    </group>
  )
}

/**
 * Animated Stack -> Heap curved 3D mapping wire that smoothly swings to new Heap objects when reassigned.
 */
export function ReferenceWire3D({
  start = [-4.2, 2.0, 0],
  end = [2.4, 2.0, 0],
  label = 'points to',
  isBroken = false,
  isNewest = false,
  labelDistanceFactor = 14,
}) {
  const tubeRef = useRef(null)
  const coneRef = useRef(null)
  const pulseRef = useRef(null)
  const pillRef = useRef(null)
  const tubeMatRef = useRef(null)
  const coneMatRef = useRef(null)

  const curStart = useRef(new THREE.Vector3(start[0] + 1.28, start[1], start[2]))
  const curEnd = useRef(new THREE.Vector3(end[0] - 0.68, end[1], end[2]))
  const activeCurve = useRef(null)

  const wireColor = isBroken ? '#FF2E63' : isNewest ? '#F97316' : '#F59E0B'

  const rebuildGeometry = (pStartVec, pEndVec, brokenFlag) => {
    const dir = new THREE.Vector3().subVectors(pEndVec, pStartVec).normalize()
    const tipTarget = pEndVec.clone().addScaledVector(dir, -0.14)
    const mid = new THREE.Vector3().addVectors(pStartVec, tipTarget).multiplyScalar(0.5)
    mid.z += brokenFlag ? -0.25 : 1.28
    mid.y += brokenFlag ? -0.65 : 0.42

    const curve = new THREE.QuadraticBezierCurve3(pStartVec.clone(), mid, tipTarget)
    activeCurve.current = curve

    const tubeGeo = new THREE.TubeGeometry(curve, 26, 0.048, 10, false)
    if (tubeRef.current) {
      const old = tubeRef.current.geometry
      tubeRef.current.geometry = tubeGeo
      if (old) old.dispose()
    } else {
      tubeGeo.dispose()
    }

    const endPt = curve.getPoint(1)
    const endTangent = curve.getTangent(1).normalize()
    if (coneRef.current) {
      coneRef.current.position.copy(endPt)
      coneRef.current.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), endTangent)
    }
    if (pillRef.current) {
      const mPt = curve.getPoint(0.5)
      pillRef.current.position.set(mPt.x, mPt.y + 0.18, mPt.z + 0.12)
    }
  }

  useLayoutEffect(() => {
    const p0 = new THREE.Vector3(start[0] + 1.28, start[1], start[2])
    const p1 = new THREE.Vector3(end[0] - 0.68, end[1], end[2])
    curStart.current.copy(p0)
    curEnd.current.copy(p1)
    rebuildGeometry(p0, p1, isBroken)

    return () => {
      if (tubeRef.current?.geometry) {
        tubeRef.current.geometry.dispose()
      }
    }
  }, [])

  useFrame((state, delta) => {
    const t = state.clock.getElapsedTime()
    const lerpSpeed = Math.min(1, delta * 7.2)

    const rawStart = new THREE.Vector3(start[0] + 1.28, start[1], start[2])
    const rawEndCenter = new THREE.Vector3(end[0], end[1], end[2])
    const dirToHeap = new THREE.Vector3().subVectors(rawEndCenter, rawStart).normalize()
    const goalEnd = rawEndCenter.clone().addScaledVector(dirToHeap, -0.66)
    if (isBroken) {
      goalEnd.y -= 1.05
      goalEnd.x += Math.sin(t * 32) * 0.08
    }

    const distSq =
      curStart.current.distanceToSquared(rawStart) + curEnd.current.distanceToSquared(goalEnd)

    if (distSq > 0.0004 || isBroken) {
      curStart.current.lerp(rawStart, lerpSpeed)
      curEnd.current.lerp(goalEnd, lerpSpeed)
      rebuildGeometry(curStart.current, curEnd.current, isBroken)
    }

    const pulseIntensity = isBroken
      ? 0.72
      : isNewest
        ? 0.65 + Math.sin(t * 7) * 0.25
        : 0.35
    if (tubeMatRef.current) tubeMatRef.current.emissiveIntensity = pulseIntensity
    if (coneMatRef.current) coneMatRef.current.emissiveIntensity = pulseIntensity + 0.1

    if (pulseRef.current && activeCurve.current && !isBroken) {
      const phase = (t * 0.85) % 1
      pulseRef.current.position.copy(activeCurve.current.getPoint(phase))
    }
  })

  return (
    <group>
      <mesh ref={tubeRef} castShadow>
        <meshStandardMaterial
          ref={tubeMatRef}
          color={wireColor}
          emissive={wireColor}
          emissiveIntensity={0.45}
          roughness={0.2}
        />
      </mesh>
      <mesh ref={coneRef} castShadow>
        <coneGeometry args={[0.13, 0.28, 16]} />
        <meshStandardMaterial
          ref={coneMatRef}
          color={wireColor}
          emissive={wireColor}
          emissiveIntensity={0.55}
          roughness={0.2}
        />
      </mesh>
      {!isBroken && (
        <mesh ref={pulseRef}>
          <sphereGeometry args={[0.095, 14, 14]} />
          <meshStandardMaterial
            color="#FFFFFF"
            emissive={wireColor}
            emissiveIntensity={1.25}
            roughness={0.1}
          />
        </mesh>
      )}
      <group ref={pillRef}>
        <Html center distanceFactor={labelDistanceFactor} zIndexRange={[7, 0]} style={{ pointerEvents: 'none' }}>
          <div
            className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold whitespace-nowrap border shadow-sm select-none ${
              isBroken
                ? 'bg-rose-600 text-white border-rose-300'
                : isNewest
                  ? 'bg-orange-500 text-white border-orange-300'
                  : 'bg-amber-50/95 text-amber-900 border-amber-300'
            }`}
          >
            {isBroken ? 'Snapped!' : label}
          </div>
        </Html>
      </group>
    </group>
  )
}

/**
 * Heap -> Heap structural pointer arrow (`left`, `right`, `next`, `index`).
 */
export function StructureLink3D({
  start = [1.5, 1.5, 0],
  end = [3.5, 1.5, 0],
  label = 'next',
  isBroken = false,
  isNewest = false,
  labelDistanceFactor = 14,
}) {
  const linkColor = isBroken
    ? '#FF2E63'
    : label === 'left' || label === 'right'
      ? '#10B981'
      : '#0284C7'

  const linkGeo = useMemo(() => {
    const sVec = new THREE.Vector3(...start)
    const eVec = new THREE.Vector3(...end)
    const delta = new THREE.Vector3().subVectors(eVec, sVec)
    const rawDist = delta.length()
    if (rawDist < 0.1) return null

    const dir = delta.clone().normalize()
    const pStart = sVec.clone().addScaledVector(dir, 0.68)
    const pEnd = eVec.clone().addScaledVector(dir, -0.74)
    const mid = new THREE.Vector3().addVectors(pStart, pEnd).multiplyScalar(0.5)
    mid.z += 0.35

    const curve = new THREE.QuadraticBezierCurve3(pStart, mid, pEnd)
    const tubeGeo = new THREE.TubeGeometry(curve, 24, 0.044, 10, false)
    const tipPt = curve.getPoint(1)
    const tipQuat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      curve.getTangent(1).normalize(),
    )
    const pillPt = curve.getPoint(0.5)

    return {
      curve,
      tubeGeo,
      tipPt: [tipPt.x, tipPt.y, tipPt.z],
      tipQuat,
      pillPt: [pillPt.x, pillPt.y + 0.18, pillPt.z + 0.12],
    }
  }, [start, end])

  useEffect(() => {
    const geo = linkGeo?.tubeGeo
    return () => {
      if (geo) geo.dispose()
    }
  }, [linkGeo])

  const groupRef = useRef(null)
  useFrame((state, delta) => {
    const g = groupRef.current
    if (!g) return
    const t = state.clock.getElapsedTime()
    const lerpSpeed = Math.min(1, delta * 6)
    g.position.y = THREE.MathUtils.lerp(g.position.y, isBroken ? -0.65 : 0, lerpSpeed)
    if (isBroken) {
      g.rotation.z = THREE.MathUtils.lerp(g.rotation.z, Math.sin(t * 24) * 0.08 - 0.18, lerpSpeed)
    } else {
      g.rotation.z = THREE.MathUtils.lerp(g.rotation.z, 0, lerpSpeed)
    }
  })

  if (!linkGeo) return null

  return (
    <group ref={groupRef}>
      <mesh geometry={linkGeo.tubeGeo} castShadow>
        <meshStandardMaterial
          color={linkColor}
          emissive={linkColor}
          emissiveIntensity={isBroken ? 0.72 : isNewest ? 0.52 : 0.25}
          roughness={0.22}
        />
      </mesh>
      <mesh position={linkGeo.tipPt} quaternion={linkGeo.tipQuat} castShadow>
        <coneGeometry args={[0.12, 0.26, 16]} />
        <meshStandardMaterial
          color={linkColor}
          emissive={linkColor}
          emissiveIntensity={isBroken ? 0.75 : isNewest ? 0.58 : 0.3}
          roughness={0.2}
        />
      </mesh>
      <Html center position={linkGeo.pillPt} distanceFactor={labelDistanceFactor} zIndexRange={[7, 0]} style={{ pointerEvents: 'none' }}>
        <div
          className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold whitespace-nowrap border shadow-sm select-none ${
            isBroken
              ? 'bg-rose-600 text-white border-rose-300'
              : label === 'left' || label === 'right'
                ? 'bg-emerald-600 text-white border-emerald-300'
                : 'bg-sky-600 text-white border-sky-300'
          }`}
        >
          {isBroken ? 'Broken link!' : label}
        </div>
      </Html>
    </group>
  )
}

/**
 * Bright Light 3D Studio lighting rig + contact shadows + OrbitControls.
 */
export function StudioLighting({
  target = [0, 0, 0],
  enableZoom = true,
  minDistance = 4.2,
  maxDistance = 16,
  shadowY = -2.2,
}) {
  return (
    <>
      <ambientLight intensity={0.95} />
      <hemisphereLight skyColor="#FFFFFF" groundColor="#CBD5E1" intensity={0.72} />
      <directionalLight
        position={[6, 8, 7]}
        intensity={1.7}
        color="#FFFDF8"
        castShadow
        shadow-mapSize={[1024, 1024]}
      />
      <directionalLight position={[-6, 4, 5]} intensity={0.75} color="#7DD3FC" />
      <pointLight position={[0, 3.8, -4.5]} intensity={0.65} color="#FB923C" />

      <ContactShadows
        position={[0, shadowY, 0]}
        opacity={0.2}
        scale={44}
        blur={2.4}
        far={8}
        color="#334155"
      />

      <OrbitControls
        makeDefault
        target={target}
        enableDamping
        dampingFactor={0.08}
        enablePan
        enableZoom={enableZoom}
        minDistance={minDistance}
        maxDistance={maxDistance}
        minPolarAngle={Math.PI / 5}
        maxPolarAngle={Math.PI / 1.72}
      />
    </>
  )
}
