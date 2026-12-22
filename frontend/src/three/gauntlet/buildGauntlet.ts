import * as THREE from 'three'
import type { StoneId } from '../../types/thanos'
import { createGauntletMaterialSet, type GauntletMaterialSet } from './materials'
import {
  GAUNTLET_SOCKET_ANCHORS,
  ORDERED_SOCKET_STONES,
  getSocketOrientation,
  type GauntletSocketAnchor,
  type SocketContourShape,
} from './socketAnchors'

export interface FingerJointRig {
  root: THREE.Group
  proximal: THREE.Group
  middle: THREE.Group
  distal: THREE.Group
}

export interface ThumbJointRig {
  root: THREE.Group
  proximal: THREE.Group
  distal: THREE.Group
}

export interface GauntletSocketAssembly {
  anchor: GauntletSocketAnchor
  group: THREE.Group
  /** Child group where the crystal mesh mounts so ~20% is seated in the cavity behind the bezel. */
  gemAnchor: THREE.Group
  ringMesh: THREE.Mesh
  glowMat: THREE.MeshBasicMaterial
}

export interface WristAssemblyRig {
  root: THREE.Group
  wristCollar: THREE.Group
  outerArmor: THREE.Group
  innerLining: THREE.Group
}

export interface PalmAssemblyRig {
  root: THREE.Group
  dorsalArmor: THREE.Group
  innerPalm: THREE.Group
  thenarArmor: THREE.Group
  hypothenarArmor: THREE.Group
  sideArmor: THREE.Group
}

export interface BuiltProceduralGauntlet {
  root: THREE.Group
  handPivot: THREE.Group
  cuffGroup: THREE.Group
  wristAssembly: WristAssemblyRig
  palmGroup: THREE.Group
  palmAssembly: PalmAssemblyRig
  sockets: Record<StoneId, GauntletSocketAssembly>
  fingers: {
    pinky: FingerJointRig
    ring: FingerJointRig
    middle: FingerJointRig
    index: FingerJointRig
  }
  thumb: ThumbJointRig
  materials: GauntletMaterialSet
  dispose: () => void
}

function trackGeometry<T extends THREE.BufferGeometry>(
  geometries: THREE.BufferGeometry[],
  geometry: T
): T {
  geometries.push(geometry)
  return geometry
}

/**
 * Generates closed 2D crystal footprint contours tailored per Infinity Stone.
 */
function createContourPoints(
  contour: SocketContourShape,
  radius: number,
  segments = 32
): THREE.Vector2[] {
  const pts: THREE.Vector2[] = []
  for (let i = 0; i < segments; i++) {
    const theta = (i / segments) * Math.PI * 2
    const c = Math.cos(theta)
    const s = Math.sin(theta)
    let x = c * radius
    let y = s * radius

    if (contour === 'oval') {
      x = c * radius * 0.86
      y = s * radius * 1.24
    } else if (contour === 'cushion') {
      const signX = Math.sign(c)
      const signY = Math.sign(s)
      x = signX * Math.pow(Math.abs(c), 0.78) * radius * 0.92
      y = signY * Math.pow(Math.abs(s), 0.78) * radius * 1.12
    } else if (contour === 'teardrop') {
      const taper = 1 - 0.14 * Math.max(0, -s)
      x = c * radius * 0.9 * taper
      y = s * radius * 1.12
    } else if (contour === 'octagon') {
      const octSegments = 8
      const octAngle = (Math.floor((i / segments) * octSegments) + 0.5) * ((Math.PI * 2) / octSegments)
      const nextAngle = octAngle + (Math.PI * 2) / octSegments
      const localT = ((i / segments) * octSegments) % 1
      const ax = Math.cos(octAngle) * radius * 0.96
      const ay = Math.sin(octAngle) * radius * 1.06
      const bx = Math.cos(nextAngle) * radius * 0.96
      const by = Math.sin(nextAngle) * radius * 1.06
      x = THREE.MathUtils.lerp(ax, bx, localT)
      y = THREE.MathUtils.lerp(ay, by, localT)
    } else {
      x = c * radius * 0.96
      y = s * radius * 1.05
    }
    pts.push(new THREE.Vector2(x, y))
  }
  return pts
}

function createContourRingShape(
  contour: SocketContourShape,
  outerRadius: number,
  innerRadius: number
): THREE.Shape {
  const outerPts = createContourPoints(contour, outerRadius, 36)
  const shape = new THREE.Shape(outerPts)
  const holePts = createContourPoints(contour, innerRadius, 36).reverse()
  shape.holes.push(new THREE.Path(holePts))
  return shape
}

function createContourSolidShape(contour: SocketContourShape, radius: number): THREE.Shape {
  return new THREE.Shape(createContourPoints(contour, radius, 32))
}

/**
 * Tailored recessed socket mounting assembly:
 * - Outer sculpted armor skirt apron seated flush into the host plate
 * - Chamfered gold collet housing matching each Stone's silhouette
 * - Dark recessed inner bronze cavity & dark contact shadow boundary ring
 * - Retaining claws angled inward around the Stone waist
 * - Recessed `gemAnchor` seating ~20% of the Stone inside the collet
 */
function buildSocketAssembly(
  anchor: GauntletSocketAnchor,
  materials: GauntletMaterialSet,
  geometries: THREE.BufferGeometry[]
): GauntletSocketAssembly {
  const group = new THREE.Group()
  group.name = anchor.nodeName
  group.position.set(...anchor.parentLocalPosition)
  group.quaternion.copy(getSocketOrientation(anchor.parentOutwardNormal))

  const r = anchor.socketRadius
  const contour = anchor.contour
  const depth = anchor.socketDepth

  // 1. Forged armor skirt collar uniting the socket smoothly with curved host plate
  const skirtShape = createContourRingShape(contour, r * 1.32, r * 0.72)
  const skirtGeo = trackGeometry(
    geometries,
    new THREE.ExtrudeGeometry(skirtShape, {
      depth: depth * 0.42,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
    })
  )
  skirtGeo.translate(0, 0, -depth * 0.48)
  const skirtMesh = new THREE.Mesh(skirtGeo, materials.agedBronze)
  skirtMesh.castShadow = true
  skirtMesh.receiveShadow = true
  group.add(skirtMesh)

  // 2. Deep recessed bronze cavity backing (blocks see-through, holds gemstone base)
  const wellShape = createContourSolidShape(contour, r * 0.9)
  const wellGeo = trackGeometry(
    geometries,
    new THREE.ExtrudeGeometry(wellShape, {
      depth: depth * 0.8,
      bevelEnabled: false,
    })
  )
  wellGeo.translate(0, 0, -depth * 0.82)
  const wellMesh = new THREE.Mesh(wellGeo, materials.recessedBronze)
  wellMesh.receiveShadow = true
  group.add(wellMesh)

  // 3. Dark inner metallic contact ring right around the gemstone seat boundary
  const seatShape = createContourRingShape(contour, r * 0.88, r * 0.56)
  const seatGeo = trackGeometry(
    geometries,
    new THREE.ExtrudeGeometry(seatShape, {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.004,
      bevelSize: 0.004,
      bevelSegments: 1,
    })
  )
  seatGeo.translate(0, 0, -0.008)
  group.add(new THREE.Mesh(seatGeo, materials.innerLining))

  // 4. Inner sloped bevel lip transitioning from housing into crystal seat
  const innerBevelShape = createContourRingShape(contour, r * 1.0, r * 0.78)
  const innerBevelGeo = trackGeometry(
    geometries,
    new THREE.ExtrudeGeometry(innerBevelShape, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.007,
      bevelSize: 0.006,
      bevelSegments: 2,
    })
  )
  innerBevelGeo.translate(0, 0, -0.002)
  group.add(new THREE.Mesh(innerBevelGeo, materials.agedBronze))

  // 5. Raised chiseled champagne-gold collet housing wall
  const bezelShape = createContourRingShape(contour, r * 1.18, r * 0.89)
  const bezelGeo = trackGeometry(
    geometries,
    new THREE.ExtrudeGeometry(bezelShape, {
      depth: 0.022,
      bevelEnabled: true,
      bevelThickness: 0.009,
      bevelSize: 0.008,
      bevelSegments: 3,
    })
  )
  bezelGeo.translate(0, 0, -0.004)
  const bezelMesh = new THREE.Mesh(bezelGeo, materials.filigreeGold)
  bezelMesh.castShadow = true
  bezelMesh.receiveShadow = true
  group.add(bezelMesh)

  // 6. Mind Stone iconic beaded perimeter rope gallery (Reference photo!)
  if (anchor.stoneId === 'mind') {
    const beadPts = createContourPoints('oval', r * 1.38, 28)
    const beadGeo = trackGeometry(geometries, new THREE.SphereGeometry(0.0145, 8, 8))
    for (const pt of beadPts) {
      const bead = new THREE.Mesh(beadGeo, materials.filigreeGold)
      bead.position.set(pt.x, pt.y, 0.002)
      bead.castShadow = true
      group.add(bead)
    }
  }

  // 7. Engraved radial energy channels & subtle telemetry glow ring inside socket floor
  const outerPts = createContourPoints(contour, r * 0.84, 28)
  const innerPts = createContourPoints(contour, r * 0.64, 28)
  const ringShape = new THREE.Shape(outerPts)
  ringShape.holes.push(new THREE.Path(innerPts.reverse()))
  const ringGeo = trackGeometry(geometries, new THREE.ShapeGeometry(ringShape))
  const glowMat = new THREE.MeshBasicMaterial({
    color: '#d9a441',
    transparent: true,
    opacity: 0.18,
    side: THREE.DoubleSide,
    depthWrite: false,
  })
  const ringMesh = new THREE.Mesh(ringGeo, glowMat)
  ringMesh.position.z = 0.005
  group.add(ringMesh)

  // 8. Sculpted gold retaining claws embracing the crystal waist without piercing facets
  const clawPts = createContourPoints(contour, r * 1.01, anchor.clawCount * 2)
  const clawBaseGeo = trackGeometry(geometries, new THREE.BoxGeometry(r * 0.16, r * 0.24, 0.036))
  const clawTipGeo = trackGeometry(geometries, new THREE.ConeGeometry(r * 0.095, r * 0.24, 5))
  for (let i = 0; i < anchor.clawCount; i++) {
    const pt = clawPts[i * 2 + 1]
    const angle = Math.atan2(pt.y, pt.x)
    const clawPivot = new THREE.Group()
    clawPivot.position.set(pt.x, pt.y, 0.012)
    clawPivot.rotation.z = angle + Math.PI * 0.5

    const base = new THREE.Mesh(clawBaseGeo, materials.filigreeGold)
    base.position.set(0, 0, 0.008)
    base.rotation.x = 0.25
    clawPivot.add(base)

    const tip = new THREE.Mesh(clawTipGeo, materials.filigreeGold)
    tip.position.set(0, -r * 0.06, 0.025)
    tip.rotation.x = -0.68
    clawPivot.add(tip)

    group.add(clawPivot)
  }

  // 9. Recessed gem seat anchor (positions stone center so ~20% embeds behind bezel lip)
  const gemAnchor = new THREE.Group()
  gemAnchor.name = `${anchor.nodeName}_gem_anchor`
  gemAnchor.position.set(0, 0, anchor.seatOffsetZ)
  group.add(gemAnchor)

  return {
    anchor,
    group,
    gemAnchor,
    ringMesh,
    glowMat,
  }
}

/**
 * Forearm cuff & wrist collar assembly (`WristAssembly`):
 * - `InnerLining`: dark metallic interior sleeve liner visible from rear & lower angles
 * - `WristCollar`: 360° dorsal + palmar V-chevron cuff bands and S-knot dorsal spine
 * - `OuterArmor`: flared oval sleeve with dorsal gothic X-lattice shield, rear palmar armor bay,
 *   side ladder vents, and braided rope-notched hem trim
 */
function buildWristAssembly(
  materials: GauntletMaterialSet,
  geometries: THREE.BufferGeometry[]
): WristAssemblyRig {
  const root = new THREE.Group()
  root.name = 'gauntlet_wrist_assembly'

  const outerArmor = new THREE.Group()
  outerArmor.name = 'wrist_outer_armor'
  root.add(outerArmor)

  const wristCollar = new THREE.Group()
  wristCollar.name = 'wrist_collar'
  root.add(wristCollar)

  const innerLining = new THREE.Group()
  innerLining.name = 'wrist_inner_lining'
  root.add(innerLining)

  // Tapered elliptical sleeve shell (y: -1.16 to -0.32)
  const radialSegs = 48
  const heightSegs = 24
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  const innerPositions: number[] = []
  const innerIndices: number[] = []

  for (let iy = 0; iy <= heightSegs; iy++) {
    const t = iy / heightSegs
    const y = THREE.MathUtils.lerp(-1.16, -0.32, t)
    const taper = 1 - t * 0.33 + Math.sin(t * Math.PI) * 0.044
    const rx = 0.6 * taper
    const rz = 0.39 * taper
    const bottomFlare = t < 0.08 ? Math.sin((1 - t / 0.08) * Math.PI * 0.5) * 0.025 : 0

    for (let ix = 0; ix <= radialSegs; ix++) {
      const u = ix / radialSegs
      const angle = u * Math.PI * 2
      const cosA = Math.cos(angle)
      const sinA = Math.sin(angle)
      const dorsalRidge = sinA > 0 ? Math.pow(sinA, 3) * 0.028 : 0
      const palmarRidge = sinA < 0 ? Math.pow(-sinA, 3) * 0.02 : 0
      const sideBevel = Math.pow(Math.abs(cosA), 4) * 0.015
      const x = cosA * (rx + bottomFlare + sideBevel)
      const z = sinA * (rz + bottomFlare * 0.7 + dorsalRidge + palmarRidge)

      positions.push(x, y, z)
      uvs.push(u, t)

      // Dark metallic inner lining inset smoothly inside cuff
      innerPositions.push(x * 0.87, y, z * 0.84)
    }
  }

  for (let iy = 0; iy < heightSegs; iy++) {
    for (let ix = 0; ix < radialSegs; ix++) {
      const a = iy * (radialSegs + 1) + ix
      const b = a + radialSegs + 1
      const c = a + 1
      const d = b + 1
      indices.push(a, c, b, c, d, b)
      // Reverse winding for inside lining normals facing inward
      innerIndices.push(a, b, c, c, b, d)
    }
  }

  const sleeveGeo = trackGeometry(geometries, new THREE.BufferGeometry())
  sleeveGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  sleeveGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  sleeveGeo.setIndex(indices)
  sleeveGeo.computeVertexNormals()

  const sleeveMesh = new THREE.Mesh(sleeveGeo, materials.burnishedGold)
  sleeveMesh.castShadow = true
  sleeveMesh.receiveShadow = true
  outerArmor.add(sleeveMesh)

  const liningGeo = trackGeometry(geometries, new THREE.BufferGeometry())
  liningGeo.setAttribute('position', new THREE.Float32BufferAttribute(innerPositions, 3))
  liningGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  liningGeo.setIndex(innerIndices)
  liningGeo.computeVertexNormals()
  innerLining.add(new THREE.Mesh(liningGeo, materials.innerLining))

  // Bottom rope-braided hem collar + notched studs
  const rimCurve = new THREE.CatmullRomCurve3(
    Array.from({ length: 36 }, (_, i) => {
      const a = (i / 36) * Math.PI * 2
      const cosA = Math.cos(a)
      const sinA = Math.sin(a)
      const dorsalRidge = sinA > 0 ? Math.pow(sinA, 3) * 0.025 : 0
      const sideBevel = Math.pow(Math.abs(cosA), 4) * 0.012
      return new THREE.Vector3(cosA * (0.606 + sideBevel), -1.154, sinA * (0.398 + dorsalRidge))
    }),
    true
  )
  const rimGeo = trackGeometry(geometries, new THREE.TubeGeometry(rimCurve, 64, 0.024, 12, true))
  const rimMesh = new THREE.Mesh(rimGeo, materials.filigreeGold)
  rimMesh.castShadow = true
  outerArmor.add(rimMesh)

  const beadGeo = trackGeometry(geometries, new THREE.BoxGeometry(0.024, 0.036, 0.032))
  for (let i = 0; i < 32; i++) {
    const a = (i / 32) * Math.PI * 2
    const cosA = Math.cos(a)
    const sinA = Math.sin(a)
    const bx = cosA * 0.612
    const bz = sinA * (0.405 + (sinA > 0 ? Math.pow(sinA, 3) * 0.025 : 0))
    const stud = new THREE.Mesh(beadGeo, materials.recessedBronze)
    stud.position.set(bx, -1.156, bz)
    stud.rotation.y = -a + Math.PI * 0.5
    outerArmor.add(stud)
  }

  // Helper to gently wrap shield/plate geometry onto elliptical cuff curvature (edges curve inward toward -Z)
  const curveBufferZ = (geo: THREE.BufferGeometry, coeff: number) => {
    const pos = geo.getAttribute('position')
    if (pos) {
      for (let i = 0; i < pos.count; i++) {
        const vx = pos.getX(i)
        pos.setZ(i, pos.getZ(i) - vx * vx * coeff)
      }
      pos.needsUpdate = true
      geo.computeVertexNormals()
    }
    return geo
  }

  // Helper to build gothic tapered armor shield contoured flush along BOTH dorsal (+Z) and palmar (-Z) sleeve tapers
  const buildForearmShield = (sideZ: 1 | -1) => {
    const shieldGroup = new THREE.Group()
    shieldGroup.position.set(0, -0.77, sideZ * 0.296)
    // Negative local X rotation tilts top (+Y) inward toward local -Z on both dorsal and Y-flipped palmar shields
    shieldGroup.rotation.x = -0.128
    if (sideZ === -1) shieldGroup.rotation.y = Math.PI

    const shieldShape = new THREE.Shape()
    shieldShape.moveTo(-0.245, -0.25)
    shieldShape.lineTo(0.245, -0.25)
    shieldShape.lineTo(0.19, 0.23)
    shieldShape.lineTo(0.0, 0.3)
    shieldShape.lineTo(-0.19, 0.23)
    shieldShape.closePath()

    const recessGeo = curveBufferZ(
      trackGeometry(
        geometries,
        new THREE.ExtrudeGeometry(shieldShape, {
          depth: 0.03,
          bevelEnabled: true,
          bevelThickness: 0.009,
          bevelSize: 0.009,
          bevelSegments: 2,
          curveSegments: 8,
        })
      ),
      0.66
    )
    recessGeo.translate(0, 0, -0.024)
    const recessShield = new THREE.Mesh(recessGeo, materials.recessedBronze)
    recessShield.castShadow = true
    recessShield.receiveShadow = true
    shieldGroup.add(recessShield)

    // Raised gold perimeter frame & double center spine (bent into shield coordinate space so corners hug sleeve)
    const frameOutline = [
      [-0.245, -0.25, -0.19, 0.23],
      [0.245, -0.25, 0.19, 0.23],
      [0.19, 0.23, 0.0, 0.3],
      [-0.19, 0.23, 0.0, 0.3],
      [-0.245, -0.25, 0.245, -0.25],
    ]
    for (const [x1, y1, x2, y2] of frameOutline) {
      const dx = x2 - x1
      const dy = y2 - y1
      const len = Math.hypot(dx, dy)
      const barGeo = trackGeometry(geometries, new THREE.BoxGeometry(len, 0.022, 0.028, 8, 1, 1))
      barGeo.rotateZ(Math.atan2(dy, dx))
      barGeo.translate((x1 + x2) * 0.5, (y1 + y2) * 0.5, 0.014)
      curveBufferZ(barGeo, 0.66)
      const bar = new THREE.Mesh(barGeo, materials.filigreeGold)
      bar.castShadow = true
      shieldGroup.add(bar)
    }

    const spineBarGeo = trackGeometry(geometries, new THREE.BoxGeometry(0.019, 0.51, 0.028, 2, 6, 1))
    for (const sx of [-0.017, 0.017]) {
      const sGeo = curveBufferZ(trackGeometry(geometries, spineBarGeo.clone()), 0.66)
      sGeo.translate(sx, 0.02, 0.016)
      shieldGroup.add(new THREE.Mesh(sGeo, materials.filigreeGold))
    }

    if (sideZ === 1) {
      // Dorsal diamond X-lattice bays matching photo
      for (const side of [-1, 1] as const) {
        const bayCenterX = side * 0.112
        for (let row = 0; row < 4; row++) {
          const ry = -0.155 + row * 0.092
          for (const rz of [0.56, -0.56] as const) {
            const latGeo = trackGeometry(geometries, new THREE.BoxGeometry(0.165, 0.015, 0.022, 6, 1, 1))
            latGeo.rotateZ(rz)
            latGeo.translate(bayCenterX, ry, 0.015)
            curveBufferZ(latGeo, 0.66)
            shieldGroup.add(new THREE.Mesh(latGeo, materials.filigreeGold))
          }
        }
      }
    } else {
      // Palmar contoured fluted bronze ribs curved onto sleeve arc
      for (const rx of [-0.13, -0.072, 0.072, 0.13]) {
        const ribGeo = trackGeometry(geometries, new THREE.BoxGeometry(0.018, 0.4, 0.02))
        ribGeo.translate(rx, -0.01, 0.016 - rx * rx * 0.66)
        shieldGroup.add(new THREE.Mesh(ribGeo, materials.agedBronze))
      }
    }

    return shieldGroup
  }

  outerArmor.add(buildForearmShield(1))
  outerArmor.add(buildForearmShield(-1))

  // Flanking side ladder armor vents seated in recessed bronze housings flush along sleeve cone taper
  const flankBackGeo = trackGeometry(geometries, new THREE.BoxGeometry(0.088, 0.48, 0.03))
  const sideRailGeo = trackGeometry(geometries, new THREE.BoxGeometry(0.022, 0.49, 0.026))
  for (const side of [-1, 1] as const) {
    const flank = new THREE.Group()
    flank.position.set(side * 0.492, -0.8, 0.03)
    flank.rotation.y = side * 0.24
    flank.rotation.z = -side * 0.16
    outerArmor.add(flank)

    const backPlate = new THREE.Mesh(flankBackGeo, materials.recessedBronze)
    backPlate.position.set(-side * 0.014, 0, -0.008)
    flank.add(backPlate)

    const outerRail = new THREE.Mesh(sideRailGeo, materials.filigreeGold)
    outerRail.position.set(side * 0.036, 0, 0.008)
    flank.add(outerRail)

    for (let s = 0; s < 6; s++) {
      const rungW = 0.08 - s * 0.003
      const rungGeo = trackGeometry(geometries, new THREE.BoxGeometry(rungW, 0.018, 0.024))
      const rung = new THREE.Mesh(rungGeo, materials.agedBronze)
      rung.position.set(0, -0.195 + s * 0.078, 0.008)
      rung.rotation.z = side * 0.22
      flank.add(rung)
    }
  }

  // Sculpted 360° elliptical overlapping wrist transition collar (rounded sides, dorsal+palmar V-chevrons)
  const collarU = 44
  const collarV = 10
  const cPos: number[] = []
  const cUvs: number[] = []
  const cIdx: number[] = []
  for (let iv = 0; iv <= collarV; iv++) {
    const v = iv / collarV
    const flare = 1 - v * 0.1 + Math.sin(v * Math.PI) * 0.055
    for (let iu = 0; iu <= collarU; iu++) {
      const u = iu / collarU
      const a = u * Math.PI * 2
      const cosA = Math.cos(a)
      const sinA = Math.sin(a)
      const chevDip =
        Math.abs(sinA) * (Math.abs(cosA) < 0.45 ? 0.045 * (1 - Math.abs(cosA) / 0.45) : -0.03)
      const yBase = THREE.MathUtils.lerp(-0.48, -0.24, v)
      const y = yBase + chevDip - (1 - Math.abs(sinA)) * 0.02
      const rx = 0.44 * flare
      const rz = 0.275 * flare
      cPos.push(cosA * rx, y, sinA * rz)
      cUvs.push(u, v)
    }
  }
  for (let iv = 0; iv < collarV; iv++) {
    for (let iu = 0; iu < collarU; iu++) {
      const a = iv * (collarU + 1) + iu
      const b = a + collarU + 1
      const c = a + 1
      const d = b + 1
      cIdx.push(a, c, b, c, d, b)
    }
  }
  const collarGeo = trackGeometry(geometries, new THREE.BufferGeometry())
  collarGeo.setAttribute('position', new THREE.Float32BufferAttribute(cPos, 3))
  collarGeo.setAttribute('uv', new THREE.Float32BufferAttribute(cUvs, 2))
  collarGeo.setIndex(cIdx)
  collarGeo.computeVertexNormals()
  const collarMesh = new THREE.Mesh(collarGeo, materials.burnishedGold)
  collarMesh.castShadow = true
  collarMesh.receiveShadow = true
  wristCollar.add(collarMesh)

  // Dark recessed wrist joint separator ring around entire wrist
  const wristSeamGeo = trackGeometry(geometries, new THREE.TorusGeometry(0.32, 0.018, 10, 28))
  wristSeamGeo.scale(1.22, 0.78, 1)
  const wristSeam = new THREE.Mesh(wristSeamGeo, materials.jointGunmetal)
  wristSeam.position.set(0, -0.31, 0)
  wristSeam.rotation.x = Math.PI * 0.5
  wristCollar.add(wristSeam)

  // Flush Gothic dorsal wrist clasp medallion (replaces protruding figure-8 rings)
  const claspShape = new THREE.Shape()
  claspShape.moveTo(0, 0.078)
  claspShape.lineTo(0.046, 0.0)
  claspShape.lineTo(0, -0.078)
  claspShape.lineTo(-0.046, 0.0)
  claspShape.closePath()
  const claspGeo = trackGeometry(
    geometries,
    new THREE.ExtrudeGeometry(claspShape, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.006,
      bevelSegments: 2,
    })
  )
  const dorsalClasp = new THREE.Mesh(claspGeo, materials.filigreeGold)
  dorsalClasp.position.set(0, -0.34, 0.246)
  dorsalClasp.rotation.x = 0.08
  dorsalClasp.castShadow = true
  wristCollar.add(dorsalClasp)

  // Curved V-chevron ribs sampled directly along the elliptical collar surface (zero gap on flanks!)
  const collarPoint = (uFrac: number, v: number, radialOffset = 0.012) => {
    const a = uFrac * Math.PI * 2
    const cosA = Math.cos(a)
    const sinA = Math.sin(a)
    const flare = 1 - v * 0.1 + Math.sin(v * Math.PI) * 0.055
    const chevDip =
      Math.abs(sinA) * (Math.abs(cosA) < 0.45 ? 0.045 * (1 - Math.abs(cosA) / 0.45) : -0.03)
    const yBase = THREE.MathUtils.lerp(-0.48, -0.24, v)
    const y = yBase + chevDip - (1 - Math.abs(sinA)) * 0.02
    const rx = 0.44 * flare + radialOffset
    const rz = 0.275 * flare + radialOffset
    return new THREE.Vector3(cosA * rx, y, sinA * rz)
  }

  for (const [vRow, mat, rad] of [
    [0.64, materials.filigreeGold, 0.014],
    [0.24, materials.agedBronze, 0.012],
  ] as const) {
    for (const [startU, endU] of [
      [0.02, 0.48],
      [0.52, 0.98],
    ] as const) {
      const pts: THREE.Vector3[] = []
      for (let i = 0; i <= 10; i++) {
        const uFrac = THREE.MathUtils.lerp(startU, endU, i / 10)
        pts.push(collarPoint(uFrac, vRow, 0.01))
      }
      const ribGeo = trackGeometry(
        geometries,
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, rad, 8, false)
      )
      const rib = new THREE.Mesh(ribGeo, mat)
      rib.castShadow = true
      wristCollar.add(rib)
    }
  }

  return { root, wristCollar, outerArmor, innerLining }
}

/**
 * Anatomical Palm Assembly (`PalmAssembly`):
 * - Sculpted 3D lofted palm core with convex dorsal metacarpal arch and concave palmar hollow
 * - Stepped DorsalArmor shield framing the central Mind Stone medallion + winged filigree horns
 * - Multi-plate InnerPalm palmar grip assembly with flexed crease channels (no flat box!)
 * - Sculpted ThenarArmor (+X thumb muscle region) & HypothenarArmor (-X pinky heel region)
 * - Chamfered SideArmor protective rails on both flanks
 */
function buildPalmAssembly(
  materials: GauntletMaterialSet,
  geometries: THREE.BufferGeometry[]
): PalmAssemblyRig {
  const root = new THREE.Group()
  root.name = 'gauntlet_palm_assembly'

  const dorsalArmor = new THREE.Group()
  dorsalArmor.name = 'palm_dorsal_armor'
  root.add(dorsalArmor)

  const innerPalm = new THREE.Group()
  innerPalm.name = 'palm_inner_palm'
  root.add(innerPalm)

  const thenarArmor = new THREE.Group()
  thenarArmor.name = 'palm_thenar_armor'
  root.add(thenarArmor)

  const hypothenarArmor = new THREE.Group()
  hypothenarArmor.name = 'palm_hypothenar_armor'
  root.add(hypothenarArmor)

  const sideArmor = new THREE.Group()
  sideArmor.name = 'palm_side_armor'
  root.add(sideArmor)

  // 1. Sculpted lofted anatomical palm core (convex dorsal arch, concave palmar cup)
  const uSegs = 40
  const vSegs = 18
  const positions: number[] = []
  const uvs: number[] = []
  const indices: number[] = []

  for (let iv = 0; iv <= vSegs; iv++) {
    const v = iv / vSegs // 0 = wrist (-0.31), 1 = knuckle brow (+0.43)
    const y = THREE.MathUtils.lerp(-0.31, 0.43, v)
    const archExpand = Math.sin(v * Math.PI * 0.72) * 0.1
    const leftHalf = 0.34 + v * 0.1 + archExpand * 0.65
    const rightHalf = 0.33 + v * 0.08 + archExpand * 0.4

    for (let iu = 0; iu <= uSegs; iu++) {
      const u = iu / uSegs
      const angle = u * Math.PI * 2
      const cosA = Math.cos(angle)
      const sinA = Math.sin(angle)

      // Asymmetric left/right width
      const rx = cosA >= 0 ? rightHalf : leftHalf
      // Thumb web scoop near top-right metacarpal edge
      const webNotch = cosA > 0.75 && v > 0.45 && v < 0.85 ? -0.025 : 0
      const x = cosA * (rx + webNotch) - 0.015

      // Dorsal crown (+Z) vs palmar concave center + raised thenar/hypothenar edges (-Z)
      let z = sinA * (0.165 + (1 - Math.abs(cosA)) * 0.032)
      if (sinA > 0) {
        z += Math.cos(cosA * 1.15) * 0.028 // convex dorsal arch peaking toward middle knuckle
      } else {
        const palmCup = (1 - Math.min(1, Math.abs(cosA) * 1.45)) * 0.045 * Math.sin(v * Math.PI)
        z += palmCup // indents inner palm slightly toward +Z for natural cupped hollow
      }

      positions.push(x, y, z)
      uvs.push(u, v)
    }
  }

  for (let iv = 0; iv < vSegs; iv++) {
    for (let iu = 0; iu < uSegs; iu++) {
      const a = iv * (uSegs + 1) + iu
      const b = a + uSegs + 1
      const c = a + 1
      const d = b + 1
      indices.push(a, c, b, c, d, b)
    }
  }

  // Cap top & bottom of palm loft
  const palmLoftGeo = trackGeometry(geometries, new THREE.BufferGeometry())
  palmLoftGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  palmLoftGeo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  palmLoftGeo.setIndex(indices)
  palmLoftGeo.computeVertexNormals()
  const palmLoftMesh = new THREE.Mesh(palmLoftGeo, materials.burnishedGold)
  palmLoftMesh.castShadow = true
  palmLoftMesh.receiveShadow = true
  root.add(palmLoftMesh)

  // Smooth internal metacarpal seal closing palm top cleanly beneath knuckle roots without jutting onto palm
  const browCapGeo = trackGeometry(geometries, new THREE.CylinderGeometry(0.105, 0.115, 0.72, 16))
  browCapGeo.rotateZ(Math.PI * 0.5)
  browCapGeo.scale(1, 0.55, 0.92)
  const browCap = new THREE.Mesh(browCapGeo, materials.agedBronze)
  browCap.position.set(-0.02, 0.37, 0.03)
  browCap.castShadow = true
  root.add(browCap)

  // 2. Stepped DorsalArmor shield (+Z side supporting MindSocket, kept cleanly below knuckle sockets!)
  const dorsalPlateShape = new THREE.Shape()
  dorsalPlateShape.moveTo(-0.27, -0.23)
  dorsalPlateShape.lineTo(0.22, -0.23)
  dorsalPlateShape.quadraticCurveTo(0.35, 0.01, 0.32, 0.2)
  dorsalPlateShape.lineTo(0.06, 0.255)
  dorsalPlateShape.lineTo(-0.19, 0.245)
  dorsalPlateShape.lineTo(-0.37, 0.18)
  dorsalPlateShape.quadraticCurveTo(-0.35, -0.02, -0.27, -0.23)
  dorsalPlateShape.closePath()

  const dorsalPlateGeo = trackGeometry(
    geometries,
    new THREE.ExtrudeGeometry(dorsalPlateShape, {
      depth: 0.042,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.02,
      bevelSegments: 3,
    })
  )
  const dorsalPlate = new THREE.Mesh(dorsalPlateGeo, materials.burnishedGold)
  dorsalPlate.position.set(0, 0.0, 0.136)
  dorsalPlate.castShadow = true
  dorsalPlate.receiveShadow = true
  dorsalArmor.add(dorsalPlate)

  // Recessed bronze seam groove along top knuckle arch below finger sockets
  const seamRimGeo = trackGeometry(geometries, new THREE.BoxGeometry(0.58, 0.02, 0.024))
  const knuckleSeam = new THREE.Mesh(seamRimGeo, materials.recessedBronze)
  knuckleSeam.position.set(-0.03, 0.255, 0.185)
  knuckleSeam.rotation.z = -0.04
  dorsalArmor.add(knuckleSeam)

  // Ornate winged filigree horns & side scroll ribs seated radially outside MindSocket bead ring (r*1.38 = 0.208)
  const hornGeo = trackGeometry(geometries, new THREE.ConeGeometry(0.024, 0.125, 8))
  const scrollArmGeo = trackGeometry(geometries, new THREE.BoxGeometry(0.115, 0.02, 0.026))
  const wingPlateGeo = trackGeometry(geometries, new THREE.BoxGeometry(0.068, 0.18, 0.026))

  for (const side of [-1, 1] as const) {
    const horn = new THREE.Mesh(hornGeo, materials.filigreeGold)
    horn.position.set(-0.036 + side * 0.228, 0.155, 0.182)
    horn.rotation.z = -side * 0.26
    dorsalArmor.add(horn)

    const wing = new THREE.Mesh(wingPlateGeo, materials.filigreeGold)
    wing.position.set(-0.036 + side * 0.256, -0.005, 0.178)
    wing.rotation.z = side * 0.18
    wing.rotation.y = side * 0.24
    dorsalArmor.add(wing)

    const midRib = new THREE.Mesh(scrollArmGeo, materials.filigreeGold)
    midRib.position.set(-0.036 + side * 0.244, -0.125, 0.18)
    midRib.rotation.z = side * 0.44
    dorsalArmor.add(midRib)

    const lowerScroll = new THREE.Mesh(scrollArmGeo, materials.agedBronze)
    lowerScroll.position.set(-0.036 + side * 0.145, -0.215, 0.178)
    lowerScroll.rotation.z = -side * 0.52
    dorsalArmor.add(lowerScroll)
  }

  // 3. Sculpted Anatomical InnerPalm (-Z side: contoured curved flexor plates + chamfered diamond center crease)
  for (let p = 0; p < 3; p++) {
    const yOff = -0.13 + p * 0.155
    const w = 0.48 - p * 0.015
    const plateShape = new THREE.Shape()
    plateShape.moveTo(-w * 0.46, -0.062)
    plateShape.lineTo(w * 0.46, -0.062)
    plateShape.quadraticCurveTo(w * 0.52, 0, w * 0.45, 0.062)
    plateShape.lineTo(-w * 0.45, 0.062)
    plateShape.quadraticCurveTo(-w * 0.52, 0, -w * 0.46, -0.062)
    plateShape.closePath()

    const palmarGeo = trackGeometry(
      geometries,
      new THREE.ExtrudeGeometry(plateShape, {
        depth: 0.024,
        bevelEnabled: true,
        bevelThickness: 0.011,
        bevelSize: 0.012,
        bevelSegments: 2,
      })
    )
    const plate = new THREE.Mesh(
      palmarGeo,
      p === 1 ? materials.agedBronze : materials.burnishedGold
    )
    plate.position.set(-0.03, yOff, -0.165)
    plate.rotation.x = 0.06 - p * 0.04
    plate.castShadow = true
    plate.receiveShadow = true
    innerPalm.add(plate)
  }

  // Contoured central inner palm recessed emblem (chamfered octagonal-diamond crease instead of round disk)
  const diamondShape = new THREE.Shape()
  diamondShape.moveTo(0, 0.11)
  diamondShape.lineTo(0.095, 0.02)
  diamondShape.lineTo(0.065, -0.1)
  diamondShape.lineTo(-0.065, -0.1)
  diamondShape.lineTo(-0.095, 0.02)
  diamondShape.closePath()
  const diamondGeo = trackGeometry(
    geometries,
    new THREE.ExtrudeGeometry(diamondShape, {
      depth: 0.018,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
    })
  )
  const palmCenterEmblem = new THREE.Mesh(diamondGeo, materials.recessedBronze)
  palmCenterEmblem.position.set(-0.025, 0.02, -0.172)
  palmCenterEmblem.rotation.y = Math.PI
  innerPalm.add(palmCenterEmblem)

  // 4. Contoured ThenarArmor (+X thumb muscle mound articulated bronze plates wrapping cleanly around palm heel)
  const thenarShape = new THREE.Shape()
  thenarShape.moveTo(-0.125, -0.19)
  thenarShape.quadraticCurveTo(0.04, -0.22, 0.145, -0.08)
  thenarShape.quadraticCurveTo(0.165, 0.1, 0.045, 0.21)
  thenarShape.quadraticCurveTo(-0.095, 0.16, -0.125, 0.02)
  thenarShape.closePath()
  const thenarGeo = trackGeometry(
    geometries,
    new THREE.ExtrudeGeometry(thenarShape, {
      depth: 0.048,
      bevelEnabled: true,
      bevelThickness: 0.022,
      bevelSize: 0.018,
      bevelSegments: 3,
      curveSegments: 10,
    })
  )
  const tPos = thenarGeo.getAttribute('position')
  if (tPos) {
    for (let i = 0; i < tPos.count; i++) {
      const vx = tPos.getX(i)
      tPos.setZ(i, tPos.getZ(i) + Math.max(0, vx) * 0.28)
    }
    tPos.needsUpdate = true
    thenarGeo.computeVertexNormals()
  }
  const thenarDome = new THREE.Mesh(thenarGeo, materials.agedBronze)
  thenarDome.position.set(0.21, -0.09, -0.162)
  thenarDome.rotation.z = -0.22
  thenarDome.rotation.y = 0.26
  thenarDome.castShadow = true
  thenarDome.receiveShadow = true
  thenarArmor.add(thenarDome)

  const thenarRimGeo = trackGeometry(geometries, new THREE.TorusGeometry(0.145, 0.013, 8, 22, Math.PI * 1.05))
  const thenarRim = new THREE.Mesh(thenarRimGeo, materials.filigreeGold)
  thenarRim.position.set(0.2, -0.09, -0.165)
  thenarRim.rotation.z = -0.95
  thenarArmor.add(thenarRim)

  // 5. Contoured HypothenarArmor (-X pinky heel articulated bronze bolster instead of sausage capsule)
  const hypoShape = new THREE.Shape()
  hypoShape.moveTo(-0.075, -0.2)
  hypoShape.quadraticCurveTo(0.065, -0.18, 0.085, 0.0)
  hypoShape.quadraticCurveTo(0.07, 0.18, -0.065, 0.22)
  hypoShape.quadraticCurveTo(-0.105, 0.02, -0.075, -0.2)
  const hypoGeo = trackGeometry(
    geometries,
    new THREE.ExtrudeGeometry(hypoShape, {
      depth: 0.044,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.015,
      bevelSegments: 3,
      curveSegments: 10,
    })
  )
  const hypoDome = new THREE.Mesh(hypoGeo, materials.agedBronze)
  hypoDome.position.set(-0.32, -0.04, -0.155)
  hypoDome.rotation.z = 0.11
  hypoDome.rotation.y = -0.28
  hypoDome.castShadow = true
  hypoDome.receiveShadow = true
  hypothenarArmor.add(hypoDome)

  // Articulated MCP dark gunmetal inter-digital web gussets closing hollow gaps between knuckle roots
  const webGeo = trackGeometry(geometries, new THREE.CylinderGeometry(0.036, 0.046, 0.12, 12))
  for (const wx of [-0.275, -0.058, 0.165]) {
    const web = new THREE.Mesh(webGeo, materials.innerLining)
    web.position.set(wx, 0.425, 0.012)
    web.scale.set(1.2, 1, 1.35)
    root.add(web)
  }

  // 6. SideArmor chamfered flank rails (-X and +X edges visible cleanly in Side Views!)
  const sideRailGeo = trackGeometry(geometries, new THREE.BoxGeometry(0.065, 0.56, 0.18))
  const sideSlotGeo = trackGeometry(geometries, new THREE.BoxGeometry(0.072, 0.035, 0.19))
  for (const side of [-1, 1] as const) {
    const flankX = side === -1 ? -0.43 : 0.38
    const flankH = side === -1 ? 0.96 : 0.62
    const rail = new THREE.Mesh(sideRailGeo, materials.agedBronze)
    rail.position.set(flankX, side === -1 ? 0.02 : 0.15, 0.02)
    rail.scale.set(1, flankH, 1)
    rail.rotation.z = side * -0.14
    rail.castShadow = true
    sideArmor.add(rail)

    for (let s = 0; s < 3; s++) {
      const slot = new THREE.Mesh(sideSlotGeo, materials.recessedBronze)
      slot.position.set(flankX + side * 0.005, (side === -1 ? -0.14 : 0.04) + s * 0.12, 0.02)
      slot.rotation.z = side * -0.14
      sideArmor.add(slot)
    }
  }

  return { root, dorsalArmor, innerPalm, thenarArmor, hypothenarArmor, sideArmor }
}

/**
 * Builds an independent articulated 3-phalanx finger assembly (`root` knuckle collar +
 * `proximal` -> `middle` -> `distal`) with overlapping dorsal plates, palmar flex pads,
 * 360° dark gunmetal hinge separators, and curved fingertip protection.
 */
function buildArticulatedFinger(
  name: string,
  origin: [number, number, number],
  archTiltY: number,
  splayZ: number,
  lengths: [number, number, number],
  baseRadius: number,
  materials: GauntletMaterialSet,
  geometries: THREE.BufferGeometry[]
): FingerJointRig {
  const root = new THREE.Group()
  root.name = `finger_${name}_root`
  root.position.set(origin[0], origin[1], origin[2])
  root.rotation.set(0, archTiltY, splayZ)

  // Metacarpal knuckle armor bridge collar housing the finger Stone socket cleanly
  const knuckleCollarGeo = trackGeometry(
    geometries,
    new THREE.CylinderGeometry(baseRadius * 1.15, baseRadius * 1.24, 0.15, 20)
  )
  knuckleCollarGeo.scale(1.06, 1, 1.32)
  const knuckleCollar = new THREE.Mesh(knuckleCollarGeo, materials.burnishedGold)
  knuckleCollar.position.set(0, -0.025, 0.02)
  knuckleCollar.castShadow = true
  knuckleCollar.receiveShadow = true
  root.add(knuckleCollar)

  // Dorsal & palmar knuckle transition seam collar
  const mcpGapGeo = trackGeometry(geometries, new THREE.CylinderGeometry(baseRadius * 0.96, baseRadius * 0.96, 0.036, 18))
  mcpGapGeo.scale(1.05, 1, 0.92)
  const mcpGap = new THREE.Mesh(mcpGapGeo, materials.innerLining)
  mcpGap.position.set(0, 0.052, 0.01)
  root.add(mcpGap)

  const buildSegment = (
    segLength: number,
    radBottom: number,
    radTop: number,
    isDistal: boolean,
    hasKnuckleBracket: boolean
  ): THREE.Group => {
    const seg = new THREE.Group()

    // 360° gunmetal mechanical hinge barrel + outer groove
    const hingeGeo = trackGeometry(
      geometries,
      new THREE.CylinderGeometry(radBottom * 0.93, radBottom * 0.93, radBottom * 1.92, 16)
    )
    hingeGeo.rotateZ(Math.PI / 2)
    seg.add(new THREE.Mesh(hingeGeo, materials.jointGunmetal))

    // Structural inner core
    const coreGeo = trackGeometry(
      geometries,
      new THREE.CylinderGeometry(radTop * 0.94, radBottom * 0.96, segLength, 18)
    )
    coreGeo.translate(0, segLength * 0.5, 0)
    const core = new THREE.Mesh(coreGeo, materials.agedBronze)
    core.castShadow = true
    core.receiveShadow = true
    seg.add(core)

    // Overlapping ergonomically arched dorsal carapace plate (+Z curved laterally)
    const plateW = radBottom * 1.92
    const plateTopW = radTop * 1.84
    const plateShape = new THREE.Shape()
    plateShape.moveTo(-plateW * 0.5, 0.016)
    plateShape.lineTo(plateW * 0.5, 0.016)
    plateShape.lineTo(plateTopW * 0.5, segLength * 0.91)
    plateShape.quadraticCurveTo(0, segLength * (isDistal ? 1.05 : 0.98), -plateTopW * 0.5, segLength * 0.91)
    plateShape.closePath()

    const plateGeo = trackGeometry(
      geometries,
      new THREE.ExtrudeGeometry(plateShape, {
        depth: radBottom * 0.9,
        bevelEnabled: true,
        bevelThickness: 0.017,
        bevelSize: 0.015,
        bevelSegments: 2,
        curveSegments: 8,
      })
    )
    const pAttr = plateGeo.getAttribute('position')
    if (pAttr) {
      for (let i = 0; i < pAttr.count; i++) {
        const vx = pAttr.getX(i)
        pAttr.setZ(i, pAttr.getZ(i) - vx * vx * 2.2)
      }
      pAttr.needsUpdate = true
      plateGeo.computeVertexNormals()
    }
    const dorsalPlate = new THREE.Mesh(plateGeo, materials.burnishedGold)
    dorsalPlate.position.set(0, 0, radBottom * 0.14)
    dorsalPlate.castShadow = true
    dorsalPlate.receiveShadow = true
    seg.add(dorsalPlate)

    // Palmar flexor armor pad (-Z side so Rear & Side views are fully armored!)
    const padShape = new THREE.Shape()
    padShape.moveTo(-plateW * 0.42, 0.022)
    padShape.lineTo(plateW * 0.42, 0.022)
    padShape.lineTo(plateTopW * 0.4, segLength * 0.84)
    padShape.lineTo(-plateTopW * 0.4, segLength * 0.84)
    padShape.closePath()

    const padGeo = trackGeometry(
      geometries,
      new THREE.ExtrudeGeometry(padShape, {
        depth: radBottom * 0.52,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.011,
        bevelSegments: 2,
      })
    )
    const palmarPad = new THREE.Mesh(padGeo, materials.agedBronze)
    palmarPad.position.set(0, 0, -radBottom * 0.92)
    palmarPad.castShadow = true
    seg.add(palmarPad)

    if (hasKnuckleBracket) {
      const recessChannel = new THREE.Mesh(
        trackGeometry(geometries, new THREE.BoxGeometry(plateW * 0.34, segLength * 0.7, 0.02)),
        materials.recessedBronze
      )
      recessChannel.position.set(0, segLength * 0.46, radBottom * 1.12)
      seg.add(recessChannel)

      const railGeo = trackGeometry(geometries, new THREE.BoxGeometry(0.019, segLength * 0.75, 0.026))
      for (const side of [-1, 1] as const) {
        const rail = new THREE.Mesh(railGeo, materials.filigreeGold)
        rail.position.set(side * plateW * 0.24, segLength * 0.47, radBottom * 1.15)
        seg.add(rail)
      }

      const archGeo = trackGeometry(
        geometries,
        new THREE.TorusGeometry(plateW * 0.24, 0.012, 8, 14, Math.PI)
      )
      const arch = new THREE.Mesh(archGeo, materials.filigreeGold)
      arch.position.set(0, segLength * 0.1, radBottom * 1.15)
      arch.rotation.z = Math.PI
      seg.add(arch)
    }

    // Joint separator collar rib
    const ridgeGeo = trackGeometry(
      geometries,
      new THREE.TorusGeometry(radTop * 0.98, 0.0125, 8, 18)
    )
    const ridge = new THREE.Mesh(ridgeGeo, materials.filigreeGold)
    ridge.position.set(0, segLength * 0.92, 0.01)
    ridge.rotation.x = Math.PI * 0.5
    seg.add(ridge)

    if (isDistal) {
      const tipCapGeo = trackGeometry(
        geometries,
        new THREE.SphereGeometry(radTop * 0.98, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62)
      )
      const tipCap = new THREE.Mesh(tipCapGeo, materials.burnishedGold)
      tipCap.position.set(0, segLength * 0.91, 0.008)
      tipCap.castShadow = true
      seg.add(tipCap)

      const nailShape = new THREE.Shape()
      nailShape.moveTo(-plateTopW * 0.25, -segLength * 0.16)
      nailShape.lineTo(plateTopW * 0.25, -segLength * 0.16)
      nailShape.lineTo(plateTopW * 0.2, segLength * 0.15)
      nailShape.quadraticCurveTo(0, segLength * 0.2, -plateTopW * 0.2, segLength * 0.15)
      nailShape.closePath()
      const nailRim = new THREE.Mesh(
        trackGeometry(
          geometries,
          new THREE.ExtrudeGeometry(nailShape, {
            depth: 0.014,
            bevelEnabled: true,
            bevelThickness: 0.005,
            bevelSize: 0.005,
            bevelSegments: 2,
          })
        ),
        materials.filigreeGold
      )
      nailRim.position.set(0, segLength * 0.64, radTop * 0.88)
      seg.add(nailRim)
    }

    return seg
  }

  const proximal = buildSegment(lengths[0], baseRadius, baseRadius * 0.92, false, true)
  proximal.name = `finger_${name}_proximal`
  proximal.position.set(0, 0.055, 0)
  proximal.rotation.x = -0.075
  root.add(proximal)

  const middle = buildSegment(lengths[1], baseRadius * 0.9, baseRadius * 0.82, false, false)
  middle.name = `finger_${name}_middle`
  middle.position.set(0, lengths[0], 0)
  middle.rotation.x = -0.115
  proximal.add(middle)

  const distal = buildSegment(lengths[2], baseRadius * 0.8, baseRadius * 0.69, true, false)
  distal.name = `finger_${name}_distal`
  distal.position.set(0, lengths[1], 0)
  distal.rotation.x = -0.095
  middle.add(distal)

  return { root, proximal, middle, distal }
}

/**
 * Opposable Left-Hand Thumb Assembly (`ThumbAssembly`):
 * - Muscular metacarpal base saddle overlapping the +X wrist/thenar junction
 * - 2-phalanx articulated thumb (`proximal` + `distal`) with Time Stone housing on `proximal` dorsal surface
 */
function buildArticulatedThumb(
  materials: GauntletMaterialSet,
  geometries: THREE.BufferGeometry[]
): ThumbJointRig {
  const root = new THREE.Group()
  root.name = 'thumb_root'
  root.position.set(0.31, -0.17, 0.025)
  root.rotation.set(0.06, 0.22, -0.58)

  // Trapeziometacarpal saddle base
  const saddleGeo = trackGeometry(
    geometries,
    new THREE.CylinderGeometry(0.144, 0.194, 0.31, 22)
  )
  saddleGeo.scale(1.16, 1, 1.0)
  saddleGeo.translate(0.01, 0.135, 0.028)
  const saddle = new THREE.Mesh(saddleGeo, materials.burnishedGold)
  saddle.castShadow = true
  saddle.receiveShadow = true
  root.add(saddle)

  // Contoured beveled thumb metacarpal cuff shells wrapping cylinder cleanly (no raw box corners!)
  const saddleCuffShape = new THREE.Shape()
  saddleCuffShape.moveTo(-0.105, -0.105)
  saddleCuffShape.lineTo(0.105, -0.105)
  saddleCuffShape.lineTo(0.088, 0.105)
  saddleCuffShape.quadraticCurveTo(0, 0.125, -0.088, 0.105)
  saddleCuffShape.closePath()

  const buildCurvedSaddleShell = (depth: number, bend: number) => {
    const geo = trackGeometry(
      geometries,
      new THREE.ExtrudeGeometry(saddleCuffShape, {
        depth,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.012,
        bevelSegments: 2,
        curveSegments: 8,
      })
    )
    const sPos = geo.getAttribute('position')
    if (sPos) {
      for (let i = 0; i < sPos.count; i++) {
        const vx = sPos.getX(i)
        sPos.setZ(i, sPos.getZ(i) - vx * vx * bend)
      }
      sPos.needsUpdate = true
      geo.computeVertexNormals()
    }
    return geo
  }

  const saddlePlate = new THREE.Mesh(buildCurvedSaddleShell(0.068, 2.2), materials.agedBronze)
  saddlePlate.position.set(0.022, 0.135, 0.085)
  saddlePlate.rotation.y = 0.24
  saddlePlate.castShadow = true
  root.add(saddlePlate)

  const palmarSaddlePlate = new THREE.Mesh(buildCurvedSaddleShell(0.052, 2.0), materials.agedBronze)
  palmarSaddlePlate.position.set(0.0, 0.13, -0.085)
  palmarSaddlePlate.rotation.y = Math.PI
  palmarSaddlePlate.castShadow = true
  root.add(palmarSaddlePlate)

  const thumbBandGeo = trackGeometry(geometries, new THREE.TorusGeometry(0.146, 0.013, 8, 22))
  const thumbBand = new THREE.Mesh(thumbBandGeo, materials.filigreeGold)
  thumbBand.position.set(0.01, 0.26, 0.025)
  thumbBand.rotation.x = Math.PI * 0.48
  root.add(thumbBand)

  // Proximal phalanx (hosts Time Stone dorsal socket directly!)
  const proximal = new THREE.Group()
  proximal.name = 'thumb_proximal'
  proximal.position.set(0.01, 0.275, 0.025)
  proximal.rotation.set(-0.07, 0.08, -0.05)
  root.add(proximal)

  const proxHingeGeo = trackGeometry(geometries, new THREE.CylinderGeometry(0.086, 0.086, 0.165, 16))
  proxHingeGeo.rotateZ(Math.PI / 2)
  proximal.add(new THREE.Mesh(proxHingeGeo, materials.jointGunmetal))

  const proxCoreGeo = trackGeometry(geometries, new THREE.CylinderGeometry(0.098, 0.114, 0.22, 18))
  proxCoreGeo.translate(0, 0.11, 0)
  const proxMesh = new THREE.Mesh(proxCoreGeo, materials.burnishedGold)
  proxMesh.castShadow = true
  proxMesh.receiveShadow = true
  proximal.add(proxMesh)

  const proxPlateGeo = trackGeometry(geometries, new THREE.CapsuleGeometry(0.072, 0.085, 6, 14))
  const proxPlate = new THREE.Mesh(proxPlateGeo, materials.burnishedGold)
  proxPlate.position.set(0.015, 0.1, 0.055)
  proxPlate.scale.set(1.05, 1.0, 0.65)
  proxPlate.rotation.y = 0.26
  proxPlate.castShadow = true
  proximal.add(proxPlate)

  const proxPalmarPad = new THREE.Mesh(
    trackGeometry(geometries, new THREE.CapsuleGeometry(0.058, 0.07, 6, 12)),
    materials.agedBronze
  )
  proxPalmarPad.position.set(0, 0.105, -0.058)
  proxPalmarPad.scale.set(1.05, 1, 0.58)
  proximal.add(proxPalmarPad)

  // Distal phalanx
  const distal = new THREE.Group()
  distal.name = 'thumb_distal'
  distal.position.set(0, 0.22, 0)
  distal.rotation.set(-0.11, 0.04, 0.04)
  proximal.add(distal)

  const distHingeGeo = trackGeometry(geometries, new THREE.CylinderGeometry(0.074, 0.074, 0.145, 16))
  distHingeGeo.rotateZ(Math.PI / 2)
  distal.add(new THREE.Mesh(distHingeGeo, materials.jointGunmetal))

  const distCoreGeo = trackGeometry(geometries, new THREE.CylinderGeometry(0.08, 0.098, 0.165, 18))
  distCoreGeo.translate(0, 0.082, 0)
  const distMesh = new THREE.Mesh(distCoreGeo, materials.burnishedGold)
  distMesh.castShadow = true
  distal.add(distMesh)

  const tipGeo = trackGeometry(
    geometries,
    new THREE.SphereGeometry(0.084, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.62)
  )
  const tipMesh = new THREE.Mesh(tipGeo, materials.burnishedGold)
  tipMesh.position.set(0, 0.155, 0)
  tipMesh.castShadow = true
  distal.add(tipMesh)

  const thumbNailShape = new THREE.Shape()
  thumbNailShape.moveTo(-0.032, -0.036)
  thumbNailShape.lineTo(0.032, -0.036)
  thumbNailShape.lineTo(0.025, 0.032)
  thumbNailShape.quadraticCurveTo(0, 0.045, -0.025, 0.032)
  thumbNailShape.closePath()
  const thumbNailRidge = new THREE.Mesh(
    trackGeometry(
      geometries,
      new THREE.ExtrudeGeometry(thumbNailShape, {
        depth: 0.012,
        bevelEnabled: true,
        bevelThickness: 0.005,
        bevelSize: 0.004,
        bevelSegments: 2,
      })
    ),
    materials.filigreeGold
  )
  thumbNailRidge.position.set(0.014, 0.105, 0.068)
  thumbNailRidge.rotation.y = 0.22
  distal.add(thumbNailRidge)

  return { root, proximal, distal }
}

/**
 * Constructs the anatomically articulated left-hand MCU Infinity Gauntlet hierarchy:
 * GauntletRoot -> handPivot ->
 *   - PalmAssembly (+ MindSocket)
 *   - ThumbAssembly (+ TimeSocket on thumb.proximal)
 *   - IndexAssembly (+ PowerSocket on index.root)
 *   - MiddleAssembly (+ SpaceSocket on middle.root)
 *   - RingAssembly (+ RealitySocket on ring.root)
 *   - LittleFingerAssembly (+ SoulSocket on pinky.root)
 *   - WristAssembly (WristCollar + OuterArmor + InnerLining)
 */
export function buildProceduralGauntlet(): BuiltProceduralGauntlet {
  const materials = createGauntletMaterialSet()
  const geometries: THREE.BufferGeometry[] = []

  const root = new THREE.Group()
  root.name = 'procedural_infinity_gauntlet'

  const handPivot = new THREE.Group()
  handPivot.name = 'gauntlet_hand_pivot'
  root.add(handPivot)

  const wristAssembly = buildWristAssembly(materials, geometries)
  handPivot.add(wristAssembly.root)

  const palmAssembly = buildPalmAssembly(materials, geometries)
  handPivot.add(palmAssembly.root)

  // Finger lengths follow anatomical spec: Middle=100% (0.78), Ring=91%, Index=86%, Little=68%
  const pinky = buildArticulatedFinger(
    'pinky',
    [-0.38, 0.345, 0.015],
    -0.22,
    0.08,
    [0.215, 0.17, 0.145],
    0.078,
    materials,
    geometries
  )
  const ring = buildArticulatedFinger(
    'ring',
    [-0.168, 0.402, 0.036],
    -0.08,
    0.024,
    [0.29, 0.23, 0.19],
    0.088,
    materials,
    geometries
  )
  const middle = buildArticulatedFinger(
    'middle',
    [0.056, 0.422, 0.042],
    0.02,
    -0.012,
    [0.32, 0.25, 0.21],
    0.092,
    materials,
    geometries
  )
  const index = buildArticulatedFinger(
    'index',
    [0.278, 0.385, 0.026],
    0.15,
    -0.054,
    [0.275, 0.215, 0.18],
    0.086,
    materials,
    geometries
  )

  handPivot.add(pinky.root, ring.root, middle.root, index.root)

  const thumb = buildArticulatedThumb(materials, geometries)
  handPivot.add(thumb.root)

  const parentNodeMap: Record<GauntletSocketAnchor['parentAssembly'], THREE.Group> = {
    palm: palmAssembly.dorsalArmor,
    pinky: pinky.root,
    ring: ring.root,
    middle: middle.root,
    index: index.root,
    thumb: thumb.proximal,
  }

  const sockets = {} as Record<StoneId, GauntletSocketAssembly>
  for (const stoneId of ORDERED_SOCKET_STONES) {
    const anchor = GAUNTLET_SOCKET_ANCHORS[stoneId]
    const assembly = buildSocketAssembly(anchor, materials, geometries)
    sockets[stoneId] = assembly
    parentNodeMap[anchor.parentAssembly].add(assembly.group)
  }

  const dispose = () => {
    for (const geo of geometries) {
      geo.dispose()
    }
    for (const stoneId of ORDERED_SOCKET_STONES) {
      sockets[stoneId].glowMat.dispose()
    }
    materials.dispose()
  }

  return {
    root,
    handPivot,
    cuffGroup: wristAssembly.root,
    wristAssembly,
    palmGroup: palmAssembly.root,
    palmAssembly,
    sockets,
    fingers: { pinky, ring, middle, index },
    thumb,
    materials,
    dispose,
  }
}
