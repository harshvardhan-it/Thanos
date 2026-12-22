# Project THANOS 3D Asset Specification

## Visual References
- **Showcase (Reference A)**: Plush-Shelf collectible atelier composition (dark obsidian chambers, top spotlight emitters, hover illumination, smooth camera dolly).
- **Gauntlet (Reference B)**: Left-handed MCU antique-bronze & champagne-gold Infinity Gauntlet (`Avengers: Infinity War` anatomical arrangement) with raised dorsal filigree, diamond X-lattice forearm cuff, articulated fingers, and six tailored recessed sockets.
- **Stones (Reference C)**: Six distinct irregular crystalline gemstones with internal luminescence and facets.

## Active 3D Assets

1. **Six Gemstone Assets (`frontend/public/assets/stones/*.glb`)** — Included and normalized via explicit per-socket `targetGemHeight` anchors and `computeSocketGemFit` in `frontend/src/three/gauntlet/socketAnchors.ts`:
   - `space.glb` — Blue asymmetric pyramidal shard
   - `mind.glb` — Yellow/Gold chunky faceted crystal nugget
   - `reality.glb` — Red diagonal S-curved lobed fragment
   - `power.glb` — Purple jagged crystal cluster
   - `time.glb` — Green stepped emerald prism
   - `soul.glb` — Orange compact tilted cushion-cut raw gem

2. **Infinity Gauntlet (`frontend/src/three/gauntlet/buildGauntlet.ts`)** — Actively rendered procedurally using React Three Fiber + Three.js PBR metallic materials (`materials.ts`), anatomical finger/thumb hierarchy, and MCU left-hand socket placement:
   - `socket_mind` — Central dorsal palm medallion (`PalmAssembly` → `DorsalArmor`)
   - `socket_time` — Thumb dorsal segment (`ThumbAssembly` → `thumb.proximal`)
   - `socket_power` — Index finger knuckle (`IndexAssembly` → `index.root`)
   - `socket_space` — Middle finger knuckle (`MiddleAssembly` → `middle.root`)
   - `socket_reality` — Ring finger knuckle (`RingAssembly` → `ring.root`)
   - `socket_soul` — Little finger knuckle (`LittleFingerAssembly` → `pinky.root`)

3. **Optional Custom Override (`frontend/public/assets/gauntlet.glb`)** — Not required. If a licensed `.glb` file is added later and passes `validateGlbSockets` (exposing all six `socket_*` nodes above), `CosmicAtelierCanvas.tsx` will load it cleanly in place of the procedural gauntlet.
