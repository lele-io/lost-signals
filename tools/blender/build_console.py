"""
Lost Signals - radio console (run inside Blender via BlenderMCP).

RETIRED (milestone 4 stand-in). The game now uses the generated consoles from
rig_console_variants.py; kept for reference only.

STAND-IN BODY + FINAL INTERACTIVE PARTS.
The wooden case, panel and CRT bridge here are a stand-in until an AI-generated
mesh from art/concepts/radio-console.png and oscilloscope.png is available
(Tripo/Rodin credits ran out). The interactive parts are the real ones: separate,
named, beveled, with pivots at their rotation points.

Panel-local frames: local X = panel right, local Y = panel up, local Z = out of
the panel. After glTF export (Y-up) that becomes: knobs/dial/needle rotate about
local Y, sliders travel along local -Z, toggles/morse lever pivot about local X.
"""
import bpy, bmesh, math
from mathutils import Vector, Matrix

COLL = "Station_Console"
BASE = Vector((0.05, 2.12, 0.78))   # console base centre on the desk (Blender coords)
W, D, Hh = 0.66, 0.34, 0.30          # width, depth, height
SLANT = 0.06                         # front-top set back from front-bottom


def collection():
    c = bpy.data.collections.get(COLL)
    if c is None:
        c = bpy.data.collections.new(COLL)
        bpy.context.scene.collection.children.link(c)
    for o in list(c.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    return c


def mat(name, color, rough=0.6, metal=0.0, emit=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = 1.0
    return m


def finish(bm, name, coll, material, bevel=0.0, smooth=False, matrix=None):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        for l in f.loops:
            x, y, z = l.vert.co
            if abs(n.z) > 0.6:
                l[uv].uv = (x * 3, y * 3)
            elif abs(n.x) > 0.6:
                l[uv].uv = (y * 3, z * 3)
            else:
                l[uv].uv = (x * 3, z * 3)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    me.materials.append(material)
    for p in me.polygons:
        p.use_smooth = smooth
    if bevel:
        b = ob.modifiers.new("Bevel", "BEVEL")
        b.width = bevel
        b.segments = 2
        b.limit_method = "ANGLE"
        b.angle_limit = math.radians(40)
    if matrix is not None:
        ob.matrix_world = matrix
    return ob


def box(size, center=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector(center), verts=bm.verts)
    return bm


def lathe(profile, segs=40, knurl=0.0, knurl_n=0, knurl_band=(0, 0)):
    """Revolve (r, z) profile around local Z. Optional knurling on a z band."""
    bm = bmesh.new()
    rings = []
    for (r, z) in profile:
        ring = []
        for i in range(segs):
            a = 2 * math.pi * i / segs
            rr = r
            if knurl and knurl_band[0] <= z <= knurl_band[1]:
                rr = r * (1 + knurl * (0.5 + 0.5 * math.cos(a * knurl_n)))
            ring.append(bm.verts.new((rr * math.cos(a), rr * math.sin(a), z)))
        rings.append(ring)
    for k in range(len(rings) - 1):
        for i in range(segs):
            j = (i + 1) % segs
            bm.faces.new((rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]))
    top = bm.verts.new((0, 0, profile[-1][1]))
    for i in range(segs):
        bm.faces.new((rings[-1][i], rings[-1][(i + 1) % segs], top))
    return bm


def panel_frame():
    """World matrix of the slanted front panel centre: X right, Y up the slant, Z out."""
    front_bottom = Vector((0, -D / 2, 0))
    front_top = Vector((0, -D / 2 + SLANT, Hh))
    up = (front_top - front_bottom).normalized()
    right = Vector((1, 0, 0))
    out = right.cross(up).normalized()  # points toward -Y (front)
    centre = BASE + (front_bottom + front_top) / 2
    m = Matrix.Identity(4)
    m.col[0].xyz = right
    m.col[1].xyz = up
    m.col[2].xyz = out
    m.col[3].xyz = centre
    return m


def build(coll):
    wood = mat("M_ConsoleWood", (0.36, 0.17, 0.09), 0.7)
    panel = mat("M_PanelMetal", (0.12, 0.10, 0.09), 0.5, 0.3)
    brass = mat("M_Brass", (0.78, 0.56, 0.26), 0.35, 0.8)
    cream = mat("M_MeterFace", (0.92, 0.87, 0.74), 0.8)
    knob = mat("M_KnobBrass", (0.7, 0.52, 0.27), 0.3, 0.8)
    bake = mat("M_Bakelite", (0.06, 0.05, 0.05), 0.4)
    lamp = mat("M_LampRed", (0.8, 0.08, 0.05), 0.2, emit=(0.9, 0.1, 0.05))
    scope = mat("M_ScopeMetal", (0.42, 0.40, 0.33), 0.6, 0.2)
    screen = mat("M_Screen", (0.02, 0.05, 0.04), 0.2)
    out = []

    # ---- case: trapezoid prism (stand-in body) ----
    bm = bmesh.new()
    prof = [(-D / 2, 0), (D / 2, 0), (D / 2, Hh), (-D / 2 + SLANT, Hh)]
    L = [bm.verts.new((-W / 2, y, z)) for y, z in prof]
    R = [bm.verts.new((W / 2, y, z)) for y, z in prof]
    bm.faces.new(L[::-1])
    bm.faces.new(R)
    for i in range(4):
        j = (i + 1) % 4
        bm.faces.new((L[i], L[j], R[j], R[i]))
    bmesh.ops.translate(bm, vec=BASE, verts=bm.verts)
    out.append(finish(bm, "Console_Body", coll, wood, bevel=0.012))

    # brass corner caps
    for sx in (-1, 1):
        for (y, z) in ((-D / 2, 0.02), (D / 2, 0.02), (D / 2, Hh - 0.02), (-D / 2 + SLANT, Hh - 0.02)):
            bm = box((0.05, 0.05, 0.05), BASE + Vector((sx * (W / 2 - 0.018), y + (0.012 if y > 0 else -0.012) * 0, z)))
            out.append(finish(bm, "Console_Corner", coll, brass, bevel=0.008))

    P = panel_frame()

    def on_panel(local_matrix):
        return P @ local_matrix

    # panel plate
    bm = box((W - 0.07, math.hypot(Hh, SLANT) - 0.05, 0.012), (0, 0, 0.004))
    out.append(finish(bm, "Console_Panel", coll, panel, bevel=0.004, matrix=on_panel(Matrix.Identity(4))))

    # ---- meter ----
    mu, mv = -0.17, 0.07
    bm = box((0.22, 0.10, 0.012))
    inner = box((0.19, 0.075, 0.03))
    me_frame = finish(bm, "Meter_Bezel", coll, brass, bevel=0.004, matrix=on_panel(Matrix.Translation((mu, mv, 0.012))))
    out.append(me_frame)
    bmesh.ops.delete(inner, geom=inner.verts) ; inner.free()
    face = bmesh.new()
    vs = [face.verts.new(v) for v in ((-0.093, -0.036, 0), (0.093, -0.036, 0), (0.093, 0.036, 0), (-0.093, 0.036, 0))]
    f = face.faces.new(vs)
    uvl = face.loops.layers.uv.verify()
    for l, c in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        l[uvl].uv = c
    me = bpy.data.meshes.new("Meter_Face"); face.to_mesh(me); face.free()
    mf = bpy.data.objects.new("Meter_Face", me); coll.objects.link(mf); me.materials.append(cream)
    mf.matrix_world = on_panel(Matrix.Translation((mu, mv, 0.0195)))
    out.append(mf)
    # needle: pivot at its base
    bm = box((0.0035, 0.068, 0.002), (0, 0.034, 0))
    out.append(finish(bm, "Needle_Signal", coll, mat("M_Needle", (0.8, 0.15, 0.08), 0.4),
                      matrix=on_panel(Matrix.Translation((mu, mv - 0.032, 0.021)))))

    # ---- knobs (lathe profiles with knurled skirts) ----
    def knob_mesh(r, h):
        prof = [(0.0001, 0), (r * 1.15, 0), (r * 1.18, h * 0.12), (r * 1.1, h * 0.35), (r, h * 0.42),
                (r * 0.98, h * 0.92), (r * 0.92, h), (r * 0.5, h * 1.02)]
        return lathe(prof, segs=36, knurl=0.06, knurl_n=24, knurl_band=(h * 0.4, h * 0.95))

    for name, (u, v, r, h) in {"Knob_FineTune": (-0.235, -0.04, 0.02, 0.026), "Knob_Gain": (-0.11, -0.04, 0.02, 0.026)}.items():
        out.append(finish(knob_mesh(r, h), name, coll, knob, smooth=True, matrix=on_panel(Matrix.Translation((u, v, 0.01)))))
        # tick ring under the knob
        ring = lathe([(r * 1.55, 0), (r * 1.6, 0.002), (r * 1.25, 0.002)], segs=36)
        out.append(finish(ring, name + "_Ring", coll, brass, smooth=True, matrix=on_panel(Matrix.Translation((u, v, 0.01)))))

    # ---- big frequency dial ----
    du, dv = 0.06, 0.005
    bez = lathe([(0.098, 0), (0.1, 0.006), (0.094, 0.012), (0.084, 0.012), (0.082, 0.004), (0.0001, 0.004)], segs=64)
    out.append(finish(bez, "Dial_Bezel", coll, brass, smooth=True, matrix=on_panel(Matrix.Translation((du, dv, 0.01)))))
    face = bmesh.new()
    seg = 48
    c = face.verts.new((0, 0, 0))
    ring = [face.verts.new((0.082 * math.cos(2 * math.pi * i / seg), 0.082 * math.sin(2 * math.pi * i / seg), 0)) for i in range(seg)]
    for i in range(seg):
        face.faces.new((c, ring[i], ring[(i + 1) % seg]))
    uvl = face.loops.layers.uv.verify()
    for f in face.faces:
        for l in f.loops:
            x, y, _ = l.vert.co
            l[uvl].uv = (0.5 + x / 0.164, 0.5 + y / 0.164)
    me = bpy.data.meshes.new("Dial_Face"); face.to_mesh(me); face.free()
    dfo = bpy.data.objects.new("Dial_Face", me); coll.objects.link(dfo); me.materials.append(panel)
    dfo.matrix_world = on_panel(Matrix.Translation((du, dv, 0.0155)))
    out.append(dfo)
    out.append(finish(knob_mesh(0.034, 0.03), "Dial_Frequency", coll, knob, smooth=True,
                      matrix=on_panel(Matrix.Translation((du, dv, 0.015)))))
    # dial pointer (rotates with the dial in game)
    bm = box((0.004, 0.06, 0.002), (0, 0.045, 0))
    out.append(finish(bm, "Dial_Pointer", coll, mat("M_Needle", (0.8, 0.15, 0.08), 0.4),
                      matrix=on_panel(Matrix.Translation((du, dv, 0.017)))))

    # ---- signal lamp ----
    dome = lathe([(0.016, 0), (0.016, 0.004), (0.014, 0.01), (0.01, 0.016), (0.004, 0.019), (0.0001, 0.0195)], segs=24)
    out.append(finish(dome, "Lamp_Signal", coll, lamp, smooth=True, matrix=on_panel(Matrix.Translation((0.235, 0.095, 0.01)))))
    collar = lathe([(0.02, 0), (0.02, 0.005), (0.016, 0.006), (0.0001, 0.006)], segs=24)
    out.append(finish(collar, "Lamp_Collar", coll, brass, smooth=True, matrix=on_panel(Matrix.Translation((0.235, 0.095, 0.008)))))

    # ---- sliders ----
    for i, u in enumerate((0.2, 0.262)):
        bm = box((0.024, 0.16, 0.008))
        out.append(finish(bm, f"Slider_Slot_{i + 1}", coll, brass, bevel=0.003, matrix=on_panel(Matrix.Translation((u, -0.03, 0.012)))))
        bm = box((0.008, 0.14, 0.004))
        out.append(finish(bm, f"Slider_Groove_{i + 1}", coll, bake, matrix=on_panel(Matrix.Translation((u, -0.03, 0.017)))))
        bm = box((0.03, 0.018, 0.018), (0, 0, 0.009))
        out.append(finish(bm, f"Slider_Filter{i + 1}", coll, knob, bevel=0.004, matrix=on_panel(Matrix.Translation((u, -0.03, 0.017)))))

    # ---- toggle switches ----
    bm = box((0.27, 0.042, 0.008))
    out.append(finish(bm, "Switch_Plate", coll, brass, bevel=0.003, matrix=on_panel(Matrix.Translation((-0.165, -0.105, 0.012)))))
    for i in range(6):
        u = -0.28 + i * 0.046
        base = lathe([(0.008, 0), (0.008, 0.006), (0.006, 0.008), (0.0001, 0.008)], segs=16)
        out.append(finish(base, f"Switch_{i + 1}_Base", coll, knob, smooth=True, matrix=on_panel(Matrix.Translation((u, -0.105, 0.016)))))
        lever = lathe([(0.0028, 0), (0.0028, 0.02), (0.0045, 0.024), (0.0042, 0.03), (0.0001, 0.031)], segs=12)
        # lever leans "down" (off) by default; pivot at its base, rotates about local X
        out.append(finish(lever, f"Switch_{i + 1}", coll, mat("M_Chrome", (0.75, 0.75, 0.78), 0.2, 1.0), smooth=True,
                          matrix=on_panel(Matrix.Translation((u, -0.105, 0.022)) @ Matrix.Rotation(math.radians(-25), 4, "X"))))

    # ---- morse key on the desk in front-right of the console ----
    key_base = BASE + Vector((0.21, -D / 2 - 0.12, 0))
    bm = box((0.12, 0.07, 0.014), (0, 0, 0.007))
    out.append(finish(bm, "MorseKey_Base", coll, wood, bevel=0.004, matrix=Matrix.Translation(key_base)))
    bm = box((0.1, 0.05, 0.006), (0, 0, 0.017))
    out.append(finish(bm, "MorseKey_Plate", coll, brass, bevel=0.002, matrix=Matrix.Translation(key_base)))
    for x in (-0.035, 0.035):
        post = lathe([(0.006, 0), (0.006, 0.03), (0.004, 0.032), (0.0001, 0.033)], segs=16)
        out.append(finish(post, "MorseKey_Post", coll, brass, smooth=True, matrix=Matrix.Translation(key_base + Vector((x, 0.012, 0.02)))))
    # lever: pivot at the back posts, arm reaching forward (-Y); rotates about local X
    lev = box((0.012, 0.1, 0.008), (0, -0.05, 0))
    knobm = lathe([(0.013, 0), (0.014, 0.006), (0.012, 0.012), (0.0001, 0.014)], segs=20)
    bmesh.ops.translate(knobm, vec=Vector((0, -0.1, 0.004)), verts=knobm.verts)
    tmp = bpy.data.meshes.new("tmp"); knobm.to_mesh(tmp); knobm.free()
    lev.from_mesh(tmp); bpy.data.meshes.remove(tmp)
    out.append(finish(lev, "MorseKey_Lever", coll, brass, bevel=0.002, matrix=Matrix.Translation(key_base + Vector((0, 0.025, 0.05)))))

    # ---- CRT bridge on top of the console (stand-in housing) ----
    top = BASE + Vector((0, 0.03, Hh))
    bm = box((W - 0.02, 0.26, 0.22), (0, 0, 0.11))
    out.append(finish(bm, "Scope_Housing", coll, scope, bevel=0.012, matrix=Matrix.Translation(top)))
    for name, u in (("Screen_Oscilloscope", -0.15), ("Screen_Spectrum", 0.15)):
        bez = box((0.27, 0.02, 0.17))
        out.append(finish(bez, name + "_Bezel", coll, bake, bevel=0.01, matrix=Matrix.Translation(top + Vector((u, -0.128, 0.11)))))
        sc = bmesh.new()
        vs = [sc.verts.new(v) for v in ((-0.115, 0, -0.07), (0.115, 0, -0.07), (0.115, 0, 0.07), (-0.115, 0, 0.07))]
        f = sc.faces.new(vs)
        uvl = sc.loops.layers.uv.verify()
        for l, cc in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
            l[uvl].uv = cc
        me = bpy.data.meshes.new(name); sc.to_mesh(me); sc.free()
        so = bpy.data.objects.new(name, me); coll.objects.link(so); me.materials.append(screen)
        so.matrix_world = Matrix.Translation(top + Vector((u, -0.1395, 0.11)))
        if so.data.polygons[0].normal.y > 0:
            so.data.flip_normals()
        out.append(so)
    # vent grille slats on the housing top
    for i in range(5):
        bm = box((0.12, 0.012, 0.004))
        out.append(finish(bm, "Scope_Vent", coll, bake, matrix=Matrix.Translation(top + Vector((0.18, -0.04 + i * 0.022, 0.222)))))

    # parent everything to one empty so the console can be moved as a unit
    root = bpy.data.objects.new("RadioConsole", None)
    coll.objects.link(root)
    root.location = BASE
    bpy.context.view_layer.update()
    for o in out:
        mw = o.matrix_world.copy()
        o.parent = root
        o.matrix_world = mw
    return out


def run():
    coll = collection()
    objs = build(coll)
    return {"objects": len(objs), "interactive": sorted(o.name for o in objs if o.name.split("_")[0] in ("Knob", "Dial", "Needle", "Slider", "Switch", "Lamp", "MorseKey") and not o.name.endswith(("_Ring", "_Base", "_Bezel", "_Face", "_Collar", "_Plate", "_Post")) and "Slot" not in o.name and "Groove" not in o.name)}
