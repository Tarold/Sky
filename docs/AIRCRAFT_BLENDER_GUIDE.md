# Horizon Sky — Blender Aircraft Guide (`.glb`)

Horizon Sky supports both **procedural** aircraft presets and hand-crafted **Blender `.glb` / `.gltf`** models with decoupled physics. Any static mesh flies immediately; animated control surfaces, spinning propellers, afterburners, and livery tinting activate automatically when matching node or material names are found.

---

## 1. Coordinate System & Orientation

Horizon Sky uses Three.js right-handed **Y-up** coordinates:

| Direction | Three.js (Game) | Blender (with glTF `+Y Up` export) |
| --- | --- | --- |
| **Forward (Nose)** | `-Z` | `-Y` (Wait: verify in Studio!) |
| **Right Wing** | `+X` | `+X` |
| **Up (Top of Cabin)** | `+Y` | `+Z` |

> **Tip:** With Blender's default glTF **+Y Up** export, Blender's `+Z` becomes Three.js `+Y`, and Blender's `+Y` becomes Three.js `-Z` — verify nose direction immediately using the blue `-Z FWD` axis arrow in **Aircraft Studio** (`npm run dev:editor`), and adjust `rotationDeg.y` (`180` if backward) when needed.

---

## 2. Scale & Pivot (Center of Mass)

- **Scale:** `1 Blender unit = 1 meter`.
  - Typical light bush plane: `~11 m` wingspan, `~7.6 m` fuselage length.
  - Typical jet: `~9.4 m` wingspan, `~10.6 m` fuselage length.
- **Origin / Pivot:** Place the root origin at the aircraft's **Center of Mass (CoM)** (`(0, 0, 0)`), near the wing quarter-chord.
  - Landing gear struts & wheels should extend **below `Y = 0`** to match `gearSpecs`.
- **Apply Transforms:** Before exporting, press `Ctrl + A` → **All Transforms** (Scale = `1, 1, 1`).
  - Keep **local hinge origins** on animated control surfaces (`Aileron_L`, `Elevator`, etc.) along their leading hinge line so they rotate cleanly.

---

## 3. Optional Node & Material Naming Conventions

All bindings are **optional** and **case-insensitive** (Blender `.001` duplicate suffixes are also recognized). Static meshes without these names still render and fly cleanly.

| Purpose | Default Name | Animation Axis | Notes |
| --- | --- | --- | --- |
| Propeller(s) | `Propeller` (or `Propeller_L`, `Propeller_R`) | Local `Z` spin | Origin at spinner center |
| Left Aileron | `Aileron_L` | Local `X` deflection | Origin along leading edge |
| Right Aileron | `Aileron_R` | Local `X` deflection | Deflects opposite to `Aileron_L` |
| Left Flap | `Flap_L` | Local `X` deflection | Drops down (`0` / `50%` / `100%`) |
| Right Flap | `Flap_R` | Local `X` deflection | Drops down with `Flap_L` |
| Elevator | `Elevator` | Local `X` deflection | Origin along hinge line |
| Rudder | `Rudder` | Local `Y` deflection | Origin along vertical hinge |
| Afterburner | `Afterburner` (or `Afterburner_L`/`R`) | Visibility + scale | Must be a Mesh; scales with throttle |
| Livery Accent Material | `Livery_Accent` | Color tint | Any `MeshStandardMaterial` named `Livery_Accent` tints dynamically with player livery |

You can override any name per aircraft via `visual.nodes` in the JSON config (e.g., `"propeller": "MainProp"`).

---

## 4. Recommended Blender Export Settings

1. **File → Export → glTF 2.0 (.glb/.gltf)**
2. **Format:** `glTF Binary (.glb)` (single self-contained file)
3. **Transform:** Keep **+Y Up** enabled
4. **Data → Mesh:** Enable **Apply Modifiers**; leave Draco compression **OFF** (built-in `GLTFLoader` requires no external WASM decoder)
5. **Triangle Budget:** Aim for `2k – 15k` triangles for crisp low-poly performance and fast multiplayer rendering.

---

## 5. Testing & Registering Your Aircraft

1. Run the isolated **Aircraft Studio**:
   ```bash
   npm run dev:editor
   ```
   Open `http://localhost:5174`.
2. **Drag and drop** your `.glb` file into the viewport.
3. Verify in the 3D scene:
   - **AXES:** Nose points along **`-Z FWD`**, right wing along `+X RIGHT`, top along `+Y UP`.
   - **COM:** Yellow sphere sits near the wing root / balance point.
   - **GEAR:** Green wheel contact rings match your landing gear tires and sit flush on the ground plane.
   - **ANCHORS:** Purple wingtip markers align with contrail tips; cyan `EYE` sphere sits at the pilot's viewpoint.
   - **SWEEP / Sliders:** Control surfaces and propeller deflect around the right hinge lines.
4. Check the **GLB INSPECTION** panel to confirm detected node & material bindings.
5. Tune flight parameters (`mass`, `maxThrust`, `wingspan`, `cl0`, `cd0`, `stallAngleDeg`, `gearHeight`, control authorities) in the **PHYSICS** tab.
6. Export clean JSON from the **JSON EXPORT** tab.
7. Copy your `.glb` to `client/public/aircraft/models/<your-plane>.glb`, set `visual.modelUrl` to `"/aircraft/models/<your-plane>.glb"`, and add the config to `BUILTIN_AIRCRAFT_DESIGNS` in [`shared/src/aircraft.ts`](../shared/src/aircraft.ts).
