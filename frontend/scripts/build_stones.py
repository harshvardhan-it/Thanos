"""
Build six individual, faceted Infinity-Stone GLB assets for Project THANOS.

Design rules enforced here:
- every stone gets its own silhouette, side/ring count, profile and material
- no shared/base mesh, no texture atlas, no flat reference image
- shell = transmissive crystal (KHR_materials_transmission / volume / ior)
- core = emissive inner gem for internal illumination
- output is a triangle soup with flat normals (crisp facets), valid glTF 2.0

Run:  python frontend/scripts/build_stones.py
Output: frontend/public/assets/stones/{space,mind,reality,power,time,soul}.glb
"""

from __future__ import annotations

import json
import math
import os
import struct
from typing import Any

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "public", "assets", "stones")


def srgb(hex_value: str) -> tuple[float, float, float]:
    """sRGB hex -> linear float tuple (glTF colour factors are linear)."""
    h = hex_value.lstrip("#")
    vals = [int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]

    def lin(c: float) -> float:
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4

    return (lin(vals[0]), lin(vals[1]), lin(vals[2]))  # type: ignore[return-value]


def clamp(v: float, lo: float = 0.0, hi: float = 1.0) -> float:
    return lo if v < lo else hi if v > hi else v


def profile(t: float, p1: float, p2: float) -> float:
    """Radial profile for t in [0,1]. p1 controls the foot, p2 the crown."""
    if t <= 0.0 or t >= 1.0:
        return 0.0
    return (t**p2) * ((1.0 - t) ** p1)


def normalise_profile(p1: float, p2: float, steps: int = 400) -> float:
    best = 0.0
    for i in range(1, steps):
        best = max(best, profile(i / steps, p1, p2))
    return best or 1.0


def gem_geometry(p: dict[str, Any]) -> tuple[list[tuple[float, float, float]], list[tuple[int, int, int]]]:
    """Return (positions, triangles) for one crystal shell."""
    sides: int = p["sides"]
    rings: int = p["rings"]
    height: float = p["height"]
    radius: float = p["radius"]
    p1, p2 = p["profile"]
    norm = normalise_profile(p1, p2)

    ts: list[float] = []
    for i in range(rings + 1):
        u = i / rings
        if p.get("tiers", 0) > 0:
            u = 0.03 + 0.94 * u + 0.015 * math.sin(u * math.pi * p["tiers"])
        ts.append(clamp(0.025 + 0.95 * u, 0.02, 0.985))

    a1, a2, a3 = p["amp"]
    k1, k2, k3 = p["freq"]
    f1, f2, f3 = p["phase"]
    v1 = p.get("vamp", 0.0)
    kv = p.get("vfreq", 3.0)
    lean = p.get("lean", 0.0)
    curve = p.get("curve", 0.0)
    curve_y = p.get("curve_y", 0.0)
    twist = p.get("twist", 0.0)
    spin = p.get("spin", 0.0)

    ring_centers: list[list[tuple[float, float, float]]] = []
    for t in ts:
        base_r = radius * (profile(t, p1, p2) / norm)
        ring: list[tuple[float, float, float]] = []
        for j in range(sides):
            th = 2.0 * math.pi * j / sides + spin * t
            wobble = (
                1.0
                + a1 * math.sin(k1 * th + f1)
                + a2 * math.sin(k2 * th + f2)
                + a3 * math.sin(k3 * th + f3)
            )
            if v1:
                wobble += v1 * math.sin(kv * th + t * 9.0 + f1) * math.sin(math.pi * t)
            r = base_r * wobble
            x = math.cos(th) * r
            y = math.sin(th) * r
            z = (t - 0.5) * height
            x += lean * (t**2) * height
            x += curve * math.sin(math.pi * t) * math.cos(th)
            y += curve_y * math.sin(math.pi * t) * math.sin(th)
            if twist:
                cx, cy = x, y
                x = cx * math.cos(twist * t) - cy * math.sin(twist * t)
                y = cx * math.sin(twist * t) + cy * math.cos(twist * t)
            ring.append((x, y, z))
        ring_centers.append(ring)

    positions: list[tuple[float, float, float]] = [pt for ring in ring_centers for pt in ring]
    tris: list[tuple[int, int, int]] = []

    for i in range(len(ts) - 1):
        for j in range(sides):
            j2 = (j + 1) % sides
            a = i * sides + j
            b = i * sides + j2
            c = (i + 1) * sides + j2
            d = (i + 1) * sides + j
            tris.append((a, b, c))
            tris.append((a, c, d))

    last_ring = (len(ts) - 1) * sides
    top_cap = len(ts) * sides
    if p.get("top", "peak") == "peak":
        positions.append((0.0, 0.0, (height * 0.5) * p.get("top_scale", 1.06)))
        for j in range(sides):
            j2 = (j + 1) % sides
            tris.append((last_ring + j, last_ring + j2, top_cap))
    else:
        cap_z = height * 0.5 * (1.0 if p.get("top", "flat") == "flat" else 1.03)
        positions.append((0.0, 0.0, cap_z))
        for j in range(sides):
            j2 = (j + 1) % sides
            tris.append((last_ring + j, top_cap, last_ring + j2))

    bottom_cap = top_cap + 1
    positions.append((0.0, 0.0, -height * 0.5))
    for j in range(sides):
        j2 = (j + 1) % sides
        tris.append((j, bottom_cap, j2))

    tilt_x = math.radians(p.get("tilt_x", 0.0))
    tilt_z = math.radians(p.get("tilt_z", 0.0))
    if tilt_x or tilt_z:
        tilted: list[tuple[float, float, float]] = []
        for (x, y, z) in positions:
            z1 = z * math.cos(tilt_x) - y * math.sin(tilt_x)
            y1 = z * math.sin(tilt_x) + y * math.cos(tilt_x)
            x2 = x * math.cos(tilt_z) - z1 * math.sin(tilt_z)
            z2 = x * math.sin(tilt_z) + z1 * math.cos(tilt_z)
            tilted.append((x2, y1, z2))
        positions = tilted

    return positions, tris


def mesh_data(
    positions: list[tuple[float, float, float]], tris: list[tuple[int, int, int]]
) -> tuple[list[tuple[float, float, float]], list[tuple[float, float, float]]]:
    """Flat-shaded triangle soup with per-face normals."""
    verts: list[tuple[float, float, float]] = []
    norms: list[tuple[float, float, float]] = []
    for ia, ib, ic in tris:
        a, b, c = positions[ia], positions[ib], positions[ic]
        ux, uy, uz = b[0] - a[0], b[1] - a[1], b[2] - a[2]
        vx, vy, vz = c[0] - a[0], c[1] - a[1], c[2] - a[2]
        nx, ny, nz = uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx
        length = math.sqrt(nx * nx + ny * ny + nz * nz) or 1.0
        n = (nx / length, ny / length, nz / length)
        verts.extend((a, b, c))
        norms.extend((n, n, n))
    return verts, norms


def pad4_spaces(data: bytes) -> bytes:
    return data + b" " * ((-len(data)) % 4)


def write_glb(path: str, meshes: list[dict], materials: list[dict]) -> dict:
    """Write a glTF 2.0 binary with non-indexed, flat-shaded primitives."""
    buffers: list[bytes] = []
    buffer_views: list[dict] = []
    accessors: list[dict] = []

    def add_view(data: bytes) -> int:
        data = data + b"\x00" * ((-len(data)) % 4)
        offset = sum(len(b) for b in buffers)
        buffers.append(data)
        buffer_views.append({"buffer": 0, "byteOffset": offset, "byteLength": len(data)})
        return len(buffer_views) - 1

    def add_accessor(view: int, typ: str, count: int, mins=None, maxs=None) -> int:
        acc: dict[str, Any] = {"bufferView": view, "componentType": 5126, "count": count, "type": typ}
        if mins is not None:
            acc["min"] = mins
        if maxs is not None:
            acc["max"] = maxs
        accessors.append(acc)
        return len(accessors) - 1

    mesh_json: list[dict] = []
    for mesh in meshes:
        attrs = mesh["attributes"]
        pos_blob = struct.pack(f"<{len(attrs['position']) * 3}f", *[c for pt in attrs["position"] for c in pt])
        nrm_blob = struct.pack(f"<{len(attrs['normal']) * 3}f", *[c for pt in attrs["normal"] for c in pt])
        pos_view = add_view(pos_blob)
        nrm_view = add_view(nrm_blob)
        pos_min = [min(pt[i] for pt in attrs["position"]) for i in range(3)]
        pos_max = [max(pt[i] for pt in attrs["position"]) for i in range(3)]
        pos_acc = add_accessor(pos_view, "VEC3", len(attrs["position"]), pos_min, pos_max)
        nrm_acc = add_accessor(nrm_view, "VEC3", len(attrs["normal"]))
        mesh_json.append(
            {
                "name": mesh["name"],
                "primitives": [
                    {
                        "attributes": {"POSITION": pos_acc, "NORMAL": nrm_acc},
                        "material": mesh["material"],
                        "mode": 4,
                    }
                ],
            }
        )

    exts_used: set[str] = set()
    exts_required: set[str] = set()
    for m in materials:
        for ext in (m.get("extensions") or {}):
            exts_used.add(ext)
            if m.get("required", False):
                exts_required.add(ext)

    gltf = {
        "asset": {"version": "2.0", "generator": "thanos_stone_builder_1"},
        "scene": 0,
        "scenes": [{"nodes": list(range(len(meshes)))}],
        "nodes": [{"name": m["node"], "mesh": i} for i, m in enumerate(meshes)],
        "meshes": mesh_json,
        "materials": materials,
        "accessors": accessors,
        "bufferViews": buffer_views,
        "buffers": [{"byteLength": sum(len(b) for b in buffers)}],
        "extensionsUsed": sorted(exts_used),
        "extensionsRequired": sorted(exts_required),
    }

    json_raw = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    json_chunk = pad4_spaces(json_raw)
    bin_chunk = b"".join(buffers)

    out = struct.pack("<4sII", b"glTF", 2, 12 + 8 + len(json_chunk) + 8 + len(bin_chunk))
    out += struct.pack("<I4s", len(json_chunk), b"JSON") + json_chunk
    out += struct.pack("<I4s", len(bin_chunk), b"BIN\x00") + bin_chunk
    with open(path, "wb") as fh:
        fh.write(out)

    return {
        "path": path,
        "bytes": len(out),
        "triangles": sum(len(m["triangles"]) for m in meshes),
    }


def build_stone(stone_id: str, p: dict) -> dict:
    positions, tris = gem_geometry(p)
    shell_verts, shell_norms = mesh_data(positions, tris)

    core_scale = p.get("core_scale", 0.42)
    core_positions = [(x * core_scale, y * core_scale, z * core_scale) for (x, y, z) in positions]
    core_verts, core_norms = mesh_data(core_positions, tris)

    color = srgb(p["color"])
    soft = tuple(min(1.0, c * 0.55 + 0.04) for c in color)

    shell_mat = {
        "name": f"{stone_id}_crystal_shell",
        "pbrMetallicRoughness": {
            "baseColorFactor": [*color, 1.0],
            "metallicFactor": 0.0,
            "roughnessFactor": p.get("roughness", 0.08),
        },
        "emissiveFactor": [*soft, 1.0],
        "extensions": {
            "KHR_materials_transmission": {"transmissionFactor": p.get("transmission", 1.0)},
            "KHR_materials_volume": {
                "attenuationColor": [*color, 1.0],
                "attenuationDistance": p.get("attenuation", 0.55),
            },
            "KHR_materials_ior": {"ior": p.get("ior", 2.2)},
        },
        "required": True,
    }
    core_mat = {
        "name": f"{stone_id}_energy_core",
        "pbrMetallicRoughness": {
            "baseColorFactor": [min(1.0, c * 1.6) for c in color] + [1.0],
            "metallicFactor": 0.0,
            "roughnessFactor": 0.22,
        },
        "emissiveFactor": [min(3.0, c * 2.2) for c in color] + [1.0],
    }

    meshes = [
        {
            "name": f"{stone_id}_outer_crystal",
            "node": f"{stone_id}_outer_crystal",
            "material": 0,
            "triangles": tris,
            "attributes": {"position": shell_verts, "normal": shell_norms},
        },
        {
            "name": f"{stone_id}_energy_core",
            "node": f"{stone_id}_energy_core",
            "material": 1,
            "triangles": tris,
            "attributes": {"position": core_verts, "normal": core_norms},
        },
    ]
    return write_glb(os.path.join(OUT_DIR, f"{stone_id}.glb"), meshes, [shell_mat, core_mat])


PARAMS: dict[str, dict] = {
    "space": {
        "name": "Space Stone",
        "color": "#3B82F6",
        "sides": 13,
        "rings": 30,
        "height": 1.62,
        "radius": 0.55,
        "profile": (0.42, 0.30),
        "amp": (0.16, 0.11, 0.07),
        "freq": (3, 5, 8),
        "phase": (0.7, 2.1, 4.4),
        "vamp": 0.05,
        "vfreq": 4.0,
        "lean": 0.10,
        "curve": 0.05,
        "twist": 0.10,
        "top": "peak",
        "top_scale": 1.10,
        "tilt_x": -8.0,
        "tilt_z": 5.0,
        "core_scale": 0.40,
        "roughness": 0.07,
        "attenuation": 0.50,
    },
    "mind": {
        "name": "Mind Stone",
        "color": "#EAB308",
        "sides": 11,
        "rings": 24,
        "height": 1.15,
        "radius": 0.78,
        "profile": (0.62, 0.58),
        "amp": (0.13, 0.09, 0.05),
        "freq": (2, 4, 7),
        "phase": (1.9, 0.4, 3.3),
        "vamp": 0.03,
        "lean": 0.03,
        "curve": 0.02,
        "top": "flat",
        "tilt_x": 9.0,
        "tilt_z": -6.0,
        "core_scale": 0.46,
        "roughness": 0.10,
        "attenuation": 0.65,
    },
    "reality": {
        "name": "Reality Stone",
        "color": "#EF4444",
        "sides": 14,
        "rings": 28,
        "height": 1.30,
        "radius": 0.82,
        "profile": (0.50, 0.46),
        "amp": (0.20, 0.13, 0.08),
        "freq": (4, 3, 9),
        "phase": (3.7, 1.2, 5.1),
        "vamp": 0.06,
        "lean": 0.07,
        "curve": 0.10,
        "curve_y": 0.06,
        "twist": 0.18,
        "top": "peak",
        "top_scale": 1.08,
        "tilt_x": -6.0,
        "tilt_z": 9.0,
        "core_scale": 0.44,
        "roughness": 0.08,
        "attenuation": 0.55,
    },
    "power": {
        "name": "Power Stone",
        "color": "#A855F7",
        "sides": 16,
        "rings": 32,
        "height": 1.58,
        "radius": 0.70,
        "profile": (0.46, 0.52),
        "amp": (0.15, 0.10, 0.06),
        "freq": (3, 6, 11),
        "phase": (0.2, 2.8, 4.9),
        "vamp": 0.04,
        "lean": 0.05,
        "twist": 0.08,
        "top": "crown",
        "tilt_x": -5.0,
        "tilt_z": -8.0,
        "core_scale": 0.42,
        "roughness": 0.07,
        "attenuation": 0.50,
    },
    "time": {
        "name": "Time Stone",
        "color": "#22C55E",
        "sides": 10,
        "rings": 34,
        "height": 1.78,
        "radius": 0.52,
        "profile": (0.40, 0.32),
        "amp": (0.12, 0.08, 0.05),
        "freq": (2, 5, 9),
        "phase": (2.4, 1.7, 4.0),
        "tiers": 3,
        "vamp": 0.04,
        "lean": 0.12,
        "twist": 0.05,
        "top": "peak",
        "top_scale": 1.12,
        "tilt_x": 7.0,
        "tilt_z": 4.0,
        "core_scale": 0.40,
        "roughness": 0.08,
        "attenuation": 0.55,
    },
    "soul": {
        "name": "Soul Stone",
        "color": "#F97316",
        "sides": 13,
        "rings": 22,
        "height": 0.86,
        "radius": 0.98,
        "profile": (0.72, 0.68),
        "amp": (0.18, 0.12, 0.07),
        "freq": (3, 4, 8),
        "phase": (1.1, 3.9, 5.7),
        "vamp": 0.05,
        "lean": 0.04,
        "curve": 0.05,
        "top": "flat",
        "tilt_x": 22.0,
        "tilt_z": 14.0,
        "core_scale": 0.48,
        "roughness": 0.12,
        "attenuation": 0.70,
    },
}


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    report = []
    for stone_id, params in PARAMS.items():
        info = build_stone(stone_id, params)
        report.append({"id": stone_id, **info})
        print(f"{stone_id:8s} {info['bytes']:>9,d} bytes  {info['triangles']:5d} triangles")
    print(f"\nwrote {len(report)} stones to {OUT_DIR}")


if __name__ == "__main__":
    main()
