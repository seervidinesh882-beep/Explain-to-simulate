import React, { useRef } from 'react'
import * as THREE from 'three'
import { useFrame } from '@react-three/fiber'
import { RoundedBox } from '@react-three/drei'

const MOOD_PALETTE = {
  idle: { eye: '#38BDF8', badge: '#0EA5E9' },
  listening: { eye: '#FB923C', badge: '#F97316' },
  thinking: { eye: '#FBBF24', badge: '#6366F1' },
  happy: { eye: '#10B981', badge: '#10B981' },
  surprised: { eye: '#FF2E63', badge: '#EF4444' },
}

/**
 * Shared 3D AI Study-Buddy character used on both HomePage and StartTeachingPage.
 * Supports moods: 'idle' | 'listening' | 'thinking' | 'happy' | 'surprised'.
 */
export default function PeerBot3D({
  mood = 'idle',
  scale = 1.0,
  position = [0, -0.15, 0],
  followPointer = true,
}) {
  const rootRef = useRef(null)
  const headRef = useRef(null)
  const leftEyeRef = useRef(null)
  const rightEyeRef = useRef(null)
  const chestGlowRef = useRef(null)
  const earLeftRef = useRef(null)
  const earRightRef = useRef(null)

  const palette = MOOD_PALETTE[mood] || MOOD_PALETTE.idle

  useFrame((state, delta) => {
    const t = state.clock.getElapsedTime()
    const lerpSpeed = Math.min(1, delta * 6.5)

    // Base motion by mood
    let targetY = position[1] + Math.sin(t * 1.9) * 0.08
    let bodyTiltX = followPointer ? -state.pointer.y * 0.14 : 0
    let bodyTiltY = followPointer ? state.pointer.x * 0.28 : 0
    let headTiltZ = 0
    let headTiltX = followPointer ? -state.pointer.y * 0.22 : 0
    let headTiltY = followPointer ? state.pointer.x * 0.34 : 0

    if (mood === 'listening') {
      targetY = position[1] + Math.sin(t * 2.6) * 0.06
      bodyTiltX = 0.08 // lean slightly forward attentively
      headTiltZ = -0.07
      headTiltX = 0.06 + Math.sin(t * 3.8) * 0.04 // attentive micro-nod
    } else if (mood === 'thinking') {
      targetY = position[1] + Math.sin(t * 1.2) * 0.05
      headTiltZ = 0.16
      headTiltX = -0.1
      headTiltY = Math.sin(t * 1.5) * 0.12
    } else if (mood === 'happy') {
      targetY = position[1] + Math.abs(Math.sin(t * 4.2)) * 0.14
      headTiltX = Math.sin(t * 6.5) * 0.1
      headTiltZ = Math.sin(t * 3.2) * 0.06
    } else if (mood === 'surprised') {
      targetY = position[1] + 0.12 + Math.sin(t * 18) * 0.02
      bodyTiltX = -0.12
      headTiltX = -0.14
      headTiltZ = Math.sin(t * 22) * 0.04
    }

    if (rootRef.current) {
      rootRef.current.position.y = THREE.MathUtils.lerp(
        rootRef.current.position.y,
        targetY,
        lerpSpeed,
      )
      rootRef.current.rotation.x = THREE.MathUtils.lerp(
        rootRef.current.rotation.x,
        bodyTiltX,
        lerpSpeed,
      )
      rootRef.current.rotation.y = THREE.MathUtils.lerp(
        rootRef.current.rotation.y,
        bodyTiltY,
        lerpSpeed,
      )
    }

    if (headRef.current) {
      headRef.current.rotation.x = THREE.MathUtils.lerp(
        headRef.current.rotation.x,
        headTiltX,
        lerpSpeed,
      )
      headRef.current.rotation.y = THREE.MathUtils.lerp(
        headRef.current.rotation.y,
        headTiltY,
        lerpSpeed,
      )
      headRef.current.rotation.z = THREE.MathUtils.lerp(
        headRef.current.rotation.z,
        headTiltZ,
        lerpSpeed,
      )
    }

    // Eye expressions & natural blink
    const blinkCycle = t % 4.1
    const isBlinking = mood !== 'surprised' && blinkCycle > 3.93
    const eyeScaleY = isBlinking ? 0.15 : mood === 'surprised' ? 1.35 : mood === 'happy' ? 0.85 : 1.0
    const eyeScaleX = mood === 'surprised' ? 1.25 : 1.0

    if (leftEyeRef.current && rightEyeRef.current) {
      leftEyeRef.current.scale.y = THREE.MathUtils.lerp(leftEyeRef.current.scale.y, eyeScaleY, 0.35)
      rightEyeRef.current.scale.y = THREE.MathUtils.lerp(rightEyeRef.current.scale.y, eyeScaleY, 0.35)
      leftEyeRef.current.scale.x = THREE.MathUtils.lerp(leftEyeRef.current.scale.x, eyeScaleX, 0.35)
      rightEyeRef.current.scale.x = THREE.MathUtils.lerp(rightEyeRef.current.scale.x, eyeScaleX, 0.35)
    }

    const pulse =
      mood === 'listening'
        ? 0.9 + Math.sin(t * 8) * 0.35
        : mood === 'thinking'
          ? 0.7 + Math.sin(t * 5) * 0.25
          : mood === 'surprised'
            ? 1.15
            : 0.55

    if (chestGlowRef.current) {
      chestGlowRef.current.emissiveIntensity = THREE.MathUtils.lerp(
        chestGlowRef.current.emissiveIntensity,
        pulse,
        lerpSpeed,
      )
    }
    if (earLeftRef.current && earRightRef.current) {
      earLeftRef.current.emissiveIntensity = pulse
      earRightRef.current.emissiveIntensity = pulse
    }
  })

  return (
    <group ref={rootRef} position={position} scale={scale}>
      {/* Coral-orange jacket */}
      <RoundedBox args={[1.28, 1.15, 0.86]} radius={0.34} smoothness={4} position={[0, -0.58, 0]} castShadow>
        <meshStandardMaterial color="#F97316" roughness={0.28} metalness={0.08} />
      </RoundedBox>

      {/* Cream jacket collar */}
      <mesh position={[0, -0.02, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[0.42, 0.11, 16, 32]} />
        <meshStandardMaterial color="#FFF7ED" roughness={0.35} />
      </mesh>

      {/* Glowing chest core badge */}
      <RoundedBox args={[0.46, 0.24, 0.12]} radius={0.08} position={[0, -0.48, 0.42]}>
        <meshStandardMaterial
          ref={chestGlowRef}
          color={palette.badge}
          emissive={palette.badge}
          emissiveIntensity={0.6}
          roughness={0.2}
        />
      </RoundedBox>

      {/* Friendly floating hands */}
      <RoundedBox
        args={[0.28, 0.34, 0.28]}
        radius={0.12}
        position={[-0.86, -0.52, 0.22]}
        rotation={[0, 0, 0.25]}
        castShadow
      >
        <meshStandardMaterial color="#F8FAFC" roughness={0.25} />
      </RoundedBox>
      <RoundedBox
        args={[0.28, 0.34, 0.28]}
        radius={0.12}
        position={[0.86, -0.52, 0.22]}
        rotation={[0, 0, -0.25]}
        castShadow
      >
        <meshStandardMaterial color="#F8FAFC" roughness={0.25} />
      </RoundedBox>

      {/* Head Group */}
      <group ref={headRef} position={[0, 0.62, 0]}>
        <RoundedBox args={[1.38, 1.16, 1.06]} radius={0.42} smoothness={5} castShadow>
          <meshStandardMaterial color="#FFFFFF" roughness={0.22} metalness={0.06} />
        </RoundedBox>

        {/* Glossy visor */}
        <RoundedBox args={[1.08, 0.72, 0.16]} radius={0.26} smoothness={4} position={[0, 0.02, 0.48]}>
          <meshStandardMaterial color="#0F172A" roughness={0.16} metalness={0.25} />
        </RoundedBox>

        {/* Expressive glowing eyes */}
        <mesh ref={leftEyeRef} position={[-0.24, 0.07, 0.57]}>
          <capsuleGeometry args={[0.075, 0.11, 8, 16]} />
          <meshStandardMaterial color={palette.eye} emissive={palette.eye} emissiveIntensity={1.15} />
        </mesh>
        <mesh ref={rightEyeRef} position={[0.24, 0.07, 0.57]}>
          <capsuleGeometry args={[0.075, 0.11, 8, 16]} />
          <meshStandardMaterial color={palette.eye} emissive={palette.eye} emissiveIntensity={1.15} />
        </mesh>

        {/* Smile / surprised expression */}
        {mood === 'surprised' ? (
          <mesh position={[0, -0.15, 0.57]}>
            <torusGeometry args={[0.07, 0.022, 10, 24]} />
            <meshStandardMaterial color={palette.eye} emissive={palette.eye} emissiveIntensity={0.95} />
          </mesh>
        ) : (
          <mesh position={[0, -0.14, 0.57]} rotation={[0, 0, Math.PI]}>
            <torusGeometry args={[0.12, 0.025, 10, 24, Math.PI]} />
            <meshStandardMaterial color={palette.eye} emissive={palette.eye} emissiveIntensity={0.85} />
          </mesh>
        )}

        {/* Studio Headphones headband */}
        <mesh position={[0, 0.12, 0]}>
          <torusGeometry args={[0.76, 0.085, 16, 48, Math.PI]} />
          <meshStandardMaterial color="#334155" roughness={0.28} metalness={0.35} />
        </mesh>

        {/* Left & Right Earcups */}
        {[-0.76, 0.76].map((xPos, idx) => (
          <group key={xPos} position={[xPos, 0.04, 0]} rotation={[0, 0, Math.PI / 2]}>
            <mesh castShadow>
              <cylinderGeometry args={[0.28, 0.28, 0.18, 24]} />
              <meshStandardMaterial color="#1E293B" roughness={0.3} metalness={0.25} />
            </mesh>
            <mesh position={[0, idx === 0 ? 0.095 : -0.095, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.2, 0.03, 12, 28]} />
              <meshStandardMaterial
                ref={idx === 0 ? earLeftRef : earRightRef}
                color="#F97316"
                emissive="#F97316"
                emissiveIntensity={0.95}
              />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  )
}
