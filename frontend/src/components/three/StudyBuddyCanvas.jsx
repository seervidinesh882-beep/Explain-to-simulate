import React, { useEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { Canvas, useFrame } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'
import PeerBot3D from './PeerBot3D'
import { StudioLighting } from './Primitives3D'

const ORBIT_BADGES = [
  { label: 'Linked List', pos: [-2.65, 1.35, 0.25], accent: '#0284C7' },
  { label: 'Recursion', pos: [2.65, 1.32, 0.25], accent: '#6366F1' },
  { label: 'Binary Tree', pos: [-2.75, -0.95, 0.45], accent: '#0D9488' },
  { label: 'Circular Queue', pos: [2.75, -0.92, 0.45], accent: '#F97316' },
  { label: 'Loops & Arrays', pos: [0.0, 2.35, -0.15], accent: '#8B5CF6' },
]

function OrbitConceptBadge({ label, position, accent, index }) {
  const ref = useRef(null)

  const tex = useMemo(() => {
    const canvas = document.createElement('canvas')
    canvas.width = 320
    canvas.height = 120
    const ctx = canvas.getContext('2d')
    if (ctx) {
      ctx.fillStyle = '#FFFFFF'
      ctx.beginPath()
      ctx.roundRect(6, 6, 308, 108, 28)
      ctx.fill()

      ctx.fillStyle = accent
      ctx.beginPath()
      ctx.arc(42, 60, 12, 0, Math.PI * 2)
      ctx.fill()

      ctx.fillStyle = '#0F172A'
      ctx.font = '700 32px -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif'
      ctx.textAlign = 'left'
      ctx.textBaseline = 'middle'
      ctx.fillText(label, 68, 61, 224)
    }
    const t = new THREE.CanvasTexture(canvas)
    t.colorSpace = THREE.SRGBColorSpace
    t.anisotropy = 8
    return t
  }, [label, accent])

  useEffect(() => () => tex.dispose(), [tex])

  useFrame((state) => {
    if (!ref.current) return
    const t = state.clock.getElapsedTime()
    ref.current.position.y = position[1] + Math.sin(t * 1.45 + index * 1.3) * 0.085
  })

  return (
    <group ref={ref} position={position}>
      <RoundedBox args={[1.68, 0.64, 0.2]} radius={0.16} smoothness={4} castShadow>
        <meshStandardMaterial color="#FFFFFF" roughness={0.2} metalness={0.06} />
      </RoundedBox>
      <mesh position={[0, 0, 0.106]}>
        <planeGeometry args={[1.56, 0.56]} />
        <meshBasicMaterial map={tex} transparent />
      </mesh>
    </group>
  )
}

function StudioOrbitalBackdrop() {
  const ringRef = useRef(null)

  useFrame((state) => {
    if (ringRef.current) {
      ringRef.current.rotation.z = state.clock.getElapsedTime() * 0.06
    }
  })

  return (
    <group ref={ringRef} position={[0, 0.2, -1.25]} rotation={[0.22, -0.08, 0]}>
      {[2.05, 3.0, 3.95].map((radius, idx) => (
        <mesh key={radius}>
          <torusGeometry args={[radius, 0.014, 10, 96]} />
          <meshBasicMaterial
            color={idx === 1 ? '#FB923C' : idx === 2 ? '#38BDF8' : '#CBD5E1'}
            transparent
            opacity={0.42}
          />
        </mesh>
      ))}
    </group>
  )
}

export default function StudyBuddyCanvas() {
  return (
    <div className="relative w-full h-[430px] sm:h-[520px] rounded-3xl border border-slate-200/80 bg-white/85 shadow-studio backdrop-blur-xl overflow-hidden">
      <Canvas shadows dpr={[1, 2]} camera={{ position: [0, 0.22, 8.2], fov: 42 }}>
        <StudioLighting target={[0, 0.2, 0]} enableZoom={false} shadowY={-1.85} />
        <StudioOrbitalBackdrop />
        <PeerBot3D mood="idle" scale={1.06} position={[0, -0.22, 0]} />
        {ORBIT_BADGES.map((badge, idx) => (
          <OrbitConceptBadge
            key={badge.label}
            label={badge.label}
            position={badge.pos}
            accent={badge.accent}
            index={idx}
          />
        ))}
      </Canvas>
    </div>
  )
}
