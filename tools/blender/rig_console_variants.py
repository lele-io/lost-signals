"""
Lost Signals - turn the two AI-generated radio consoles into game-ready, rigged GLBs.

    import runpy; runpy.run_path(r"C:\\games\\lost-signals\\tools\\blender\\rig_console_variants.py")["run"](keys=("a", "b"))

or headless, one variant per run (the preview folder is optional):

    blender -b --factory-startup --python tools/blender/rig_console_variants.py -- b art/previews

For each variant (A = art/generated/radio-console.glb, Tripo H2.5;
B = art/generated/radio-console2.glb) this:
  1. imports the mesh into its own scene, decimates A, scales it to the desk
     footprint (0.64 m wide) and places it where the stand-in console stood;
  2. cuts the interactive parts out of the single generated mesh by region
     (dial knob, fine/gain knobs, sliders, toggles, morse lever, lamp), gives
     each a pivot at its rotation point and a panel-aligned frame, and puts a
     dark backing cap behind each cut so moving parts never reveal a hole;
  3. adds the parts the game paints itself: Meter_Face + Needle_Signal over the
     painted meter, a Dial_Pointer over the painted dial scale;
  4. exports public/models/console-<a|b>.glb (Draco + WebP).

Part positions are pixel coordinates in a 1400 px front orthographic shot
(ortho scale 0.7, centred on CENTER), i.e. 0.5 mm per pixel. Parts use the same
names in both variants so the game can swap them freely.

Frames (Blender): local X = panel right, local Z = panel normal (out), local
Y = panel up. After glTF Y-up export: knobs rotate about local Y, sliders move
along local -Z, toggles and the morse lever pivot about local X.
"""
import bpy, bmesh, math, io, contextlib, logging, os
from mathutils import Vector, Matrix

ROOT = r"C:\games\lost-signals"
BASE = Vector((0.05, 2.12, 0.78))          # console base centre on the desk
CENTER = Vector((0.05, 0.0, 0.96))         # ortho shot centre (x, -, z)
MPP = 0.0005                               # metres per pixel in the shot

VARIANTS = {
    "a": dict(
        src="radio-console.glb", decimate=None, tex_max=2048,
        body_faces=42000, hull_faces=12000,
        meter=(235, 472, 545, 580),                 # x0, y0, x1, y1 (window)
        dial=(815, 655, 62), dial_pointer=(938, 520), pointer_w=16,
        knobs={"Knob_FineTune": (225, 715, 52), "Knob_Gain": (465, 715, 55)},
        lamp=(1097, 467, 28),
        sliders={"Slider_Filter1": (1125, 1070, 1140, 645, 695, 550, 790),
                 "Slider_Filter2": (1172, 1150, 1205, 645, 695, 550, 790)},   # slot cx, handle x0,x1,y0,y1, slot y0,y1
        switches=[(280, 850, 955), (375, 850, 955), (490, 850, 955), (615, 850, 955)],  # cx, y0, y1
        switch_w=50,
        key=dict(x0=915, x1=1295, y0=805, y1=928, ymax=1.985, pivot_px=(985, 880)),
    ),
    "b": dict(
        src="radio-console2.glb", decimate=None, tex_max=1024,
        body_faces=42000, hull_faces=12000,
        meter=(232, 462, 556, 588),
        dial=(805, 625, 62), dial_ring=150,          # no modelled pointer: add_pointer() lays one on
        turned=("Dial_Frequency",),                  # the source's dial knob is too low-poly to cut cleanly
        knobs={"Knob_FineTune": (240, 720, 58), "Knob_Gain": (460, 720, 58)},
        lamp=(1058, 428, 26),
        sliders={"Slider_Filter1": (1097, 1058, 1117, 608, 652, 500, 805),
                 "Slider_Filter2": (1158, 1138, 1182, 608, 652, 500, 805)},
        switches=[(237, 855, 935), (352, 855, 935), (440, 855, 935), (522, 855, 935), (645, 860, 930)],
        switch_w=46,
        key=dict(x0=1002, x1=1232, y0=812, y1=912, ymax=2.0, pivot_px=(1000, 868)),
    ),
}


def use_scene(sc):
    """Make sc the active scene (a headless `blender -b` run has no window)."""
    win = bpy.context.window or (bpy.context.window_manager.windows[0] if bpy.context.window_manager.windows else None)
    if win:
        win.scene = sc
        return sc
    return bpy.context.scene


def px(x, y):
    return Vector((CENTER.x + (x - 700) * MPP, 0.0, CENTER.z - (y - 700) * MPP))


# ---------------------------------------------------------------- import

def import_variant(key, cfg):
    name = f"Console_{key.upper()}"
    sc = bpy.data.scenes.get(name) or bpy.data.scenes.new(name)
    sc = use_scene(sc)
    sc.name = name
    for o in list(sc.objects):
        bpy.data.objects.remove(o)
    before = set(bpy.data.objects)
    quiet(lambda: bpy.ops.import_scene.gltf(filepath=os.path.join(ROOT, "art", "generated", cfg["src"])))
    new = [o for o in bpy.data.objects if o not in before]
    meshes = [o for o in new if o.type == "MESH"]
    for o in meshes:
        mw = o.matrix_world.copy()
        o.parent = None
        o.matrix_world = mw
    for o in new:
        if o.type != "MESH":
            bpy.data.objects.remove(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    if cfg["decimate"]:
        m = ob.modifiers.new("dec", "DECIMATE")
        m.ratio = cfg["decimate"]
        bpy.ops.object.modifier_apply(modifier="dec")
    vs = [v.co for v in ob.data.vertices]
    mn = Vector([min(v[i] for v in vs) for i in range(3)])
    mx = Vector([max(v[i] for v in vs) for i in range(3)])
    s = 0.64 / (mx.x - mn.x)
    c = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z))
    for v in ob.data.vertices:
        v.co = (v.co - c) * s + BASE
    ob.data.update()
    ob.name = "Console_Body"
    ob.data.name = f"{name}_Body"
    for i, sl in enumerate(ob.material_slots):
        if sl.material:
            sl.material.name = f"M_Console{key.upper()}" + (f"_{i}" if i else "")
            # toon shader only reads base colour: drop metal/rough and normal maps
            nt = sl.material.node_tree
            bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf:
                for inp in ("Metallic", "Roughness", "Normal"):
                    sock = bsdf.inputs.get(inp)
                    if sock:
                        for l in list(sock.links):
                            nt.links.remove(l)
                bsdf.inputs["Metallic"].default_value = 0.0
                bsdf.inputs["Roughness"].default_value = 0.8
            for n in [n for n in nt.nodes if n.type == "TEX_IMAGE" and not n.outputs[0].links]:
                nt.nodes.remove(n)
            for n in nt.nodes:
                if n.type == "TEX_IMAGE" and n.image and max(n.image.size) > cfg["tex_max"]:
                    n.image.scale(cfg["tex_max"], cfg["tex_max"])
    return sc, ob


# ---------------------------------------------------------------- helpers

def hit(ob, p, depth_from=1.0):
    ok, loc, nor, _ = ob.ray_cast(Vector((p.x, depth_from, p.z)), Vector((0, 1, 0)))
    return (loc, nor) if ok else (None, None)


def panel_plane(ob, c, r):
    """Panel point + outward normal around a control: ray-cast a ring just outside it."""
    pts, nors = [], []
    for i in range(12):
        a = 2 * math.pi * i / 12
        loc, nor = hit(ob, c + Vector((math.cos(a) * r, 0, math.sin(a) * r)))
        if loc is not None:
            pts.append(loc)
            nors.append(nor)
    pts.sort(key=lambda v: v.y)
    keep = pts[len(pts) // 4:] or pts        # ignore rays that hit neighbouring raised parts
    p0 = sum(keep, Vector()) / len(keep)
    n = sum(nors, Vector()).normalized()
    if n.y > 0:
        n = -n
    n = Vector((0, n.y, n.z)).normalized()   # panel is square to X
    p0 = Vector((c.x, p0.y, c.z))
    return p0, n


def frame(origin, n):
    z = n.normalized()
    x = Vector((1, 0, 0))
    y = z.cross(x).normalized()
    if y.z < 0:
        y = -y
    x = y.cross(z).normalized()
    m = Matrix((x, y, z)).transposed().to_4x4()
    m.translation = origin
    return m


def cut(ob, name, select, pivot_matrix, coll):
    """Move faces whose centroid passes select(world_co) into a new object with the given pivot frame."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bm.faces.index_update()
    sel = [f for f in bm.faces if select(f.calc_center_median())]
    if not sel:
        bm.free()
        raise RuntimeError(f"{name}: no faces selected")
    part = bm.copy()
    keep_idx = {f.index for f in sel}
    part.faces.ensure_lookup_table()
    bmesh.ops.delete(part, geom=[f for f in part.faces if f.index not in keep_idx], context="FACES")
    bmesh.ops.delete(bm, geom=sel, context="FACES")
    bm.to_mesh(ob.data)
    bm.free()
    inv = pivot_matrix.inverted()
    for v in part.verts:
        v.co = inv @ v.co
    me = bpy.data.meshes.new(name)
    part.to_mesh(me)
    part.free()
    for m in ob.data.materials:
        me.materials.append(m)
    o = bpy.data.objects.new(name, me)
    coll.objects.link(o)
    o.matrix_world = pivot_matrix
    return o, len(sel)


_backing = None


def backing_mat():
    global _backing
    _backing = bpy.data.materials.get("M_Backing") or bpy.data.materials.new("M_Backing")
    _backing.use_nodes = True
    b = next(n for n in _backing.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (0.03, 0.025, 0.025, 1)
    return _backing


def flat(name, coll, mat, m, w, h, depth=0.0, disc=False, uv=False):
    bm = bmesh.new()
    if disc:
        bmesh.ops.create_circle(bm, cap_ends=True, segments=32, radius=w)
    else:
        vs = [bm.verts.new(v) for v in ((-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0))]
        f = bm.faces.new(vs)
        if uv:
            l = bm.loops.layers.uv.verify()
            for lp, cc in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
                lp[l].uv = cc
    bmesh.ops.translate(bm, vec=Vector((0, 0, depth)), verts=bm.verts)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    o = bpy.data.objects.new(name, me)
    coll.objects.link(o)
    o.matrix_world = m
    return o


_tex_cache = {}


def body_pixels(ob):
    """(numpy HxWx4 pixels, uv layer) of the body's base-colour texture."""
    import numpy as np
    if ob.name in _tex_cache:
        return _tex_cache[ob.name]
    img = None
    for sl in ob.material_slots:
        nt = sl.material.node_tree if sl.material else None
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None) if nt else None
        if bsdf and bsdf.inputs["Base Color"].links:
            n = bsdf.inputs["Base Color"].links[0].from_node
            if n.type == "TEX_IMAGE":
                img = n.image
    if img is None:
        _tex_cache[ob.name] = None
        return None
    w, h = img.size
    a = np.empty(w * h * 4, dtype=np.float32)
    img.pixels.foreach_get(a)
    _tex_cache[ob.name] = (a.reshape(h, w, 4), w, h)
    return _tex_cache[ob.name]


def ring_colour(ob, frame_m, pred, fallback=(0.05, 0.04, 0.035)):
    """Average base colour of body faces whose panel-local centroid satisfies pred(l)."""
    tex = body_pixels(ob)
    if tex is None:
        return fallback
    px_, w, h = tex
    inv = frame_m.inverted()
    me = ob.data
    uv = me.uv_layers.active.data
    acc, n = [0.0, 0.0, 0.0], 0
    for poly in me.polygons:
        l = inv @ poly.center
        if not pred(l):
            continue
        u = sum(uv[i].uv.x for i in poly.loop_indices) / poly.loop_total
        v = sum(uv[i].uv.y for i in poly.loop_indices) / poly.loop_total
        c = px_[min(h - 1, max(0, int(v * h))), min(w - 1, max(0, int(u * w)))]
        acc[0] += c[0]; acc[1] += c[1]; acc[2] += c[2]
        n += 1
    if not n:
        return fallback
    # caps sit in shadow inside the cut: a touch darker than the surround
    return tuple(min(1.0, x / n * 0.8) for x in acc)


def mat(name, rgb, emit=None):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*rgb, 1)
    if emit:
        b.inputs["Emission Color"].default_value = (*emit, 1)
        b.inputs["Emission Strength"].default_value = 1.0
    return m


# ---------------------------------------------------------------- rig

def rig(key, cfg, sc, ob):
    coll = sc.collection
    back = backing_mat()
    out = {}

    def disc_part(name, cx, cy, r_px, hmin=0.004, cap=True, rr=0.92, wedge=None):
        c = px(cx, cy)
        r = r_px * MPP
        p0, n = panel_plane(ob, c, r * 1.45)
        m = frame(p0, n)
        inv = m.inverted()
        wd = None
        if wedge:
            tip = inv @ Vector((px(*wedge[0]).x, p0.y, px(*wedge[0]).z))
            wd = (math.atan2(tip.y, tip.x), math.hypot(tip.x, tip.y), wedge[1] * MPP)

        def sel(co):
            l = inv @ co
            if l.z <= hmin:
                return False
            rad = math.hypot(l.x, l.y)
            if rad < r * rr:
                return True
            if wd:
                # thin pointer: within half-width of the centre->tip line and inside its length
                ang, ln, hw = wd
                along = l.x * math.cos(ang) + l.y * math.sin(ang)
                across = -l.x * math.sin(ang) + l.y * math.cos(ang)
                return 0 < along < ln * 1.04 and abs(across) < hw
            return False

        cap_rgb = ring_colour(ob, m, lambda l: r * 1.05 < math.hypot(l.x, l.y) < r * 1.5)
        knob_rgb = ring_colour(ob, m, lambda l: math.hypot(l.x, l.y) < r * 0.7 and l.z > hmin)
        o, k = cut(ob, name, sel, m, coll)
        if name in cfg.get("turned", ()):
            turned_knob(o, r, knob_rgb)
        if cap:
            flat(name + "_Cap", coll, mat(f"M_Cap_{name}", cap_rgb), m, r * 1.02, 0, depth=hmin * 0.5, disc=True)
        out[name] = k
        return o, m

    # big dial knob (with its own modelled pointer) or knob + added pointer
    dx, dy, dr = cfg["dial"]
    if cfg.get("dial_pointer"):
        disc_part("Dial_Frequency", dx, dy, dr, wedge=(cfg["dial_pointer"], cfg["pointer_w"] / 2))
    else:
        _, dm = disc_part("Dial_Frequency", dx, dy, dr)
        add_pointer(cfg, coll, dm, dr)

    for name, (cx, cy, r) in cfg["knobs"].items():
        disc_part(name, cx, cy, r)
    rest(key, cfg, sc, ob, coll, back, out, disc_part)
    return out


def turned_knob(o, r, rgb):
    """Replace a cut that came out faceted (low-poly source) with a clean turned knob of the same size."""
    h = max((v.co.z for v in o.data.vertices), default=0.012)
    h = max(h, 0.008)
    bm = bmesh.new()
    res = bmesh.ops.create_cone(bm, cap_ends=True, segments=48, radius1=r * 0.97, radius2=r * 0.93, depth=h * 0.85)
    bmesh.ops.translate(bm, vec=Vector((0, 0, h * 0.425)), verts=res["verts"])
    # rounded top: a smaller second step
    top = bmesh.ops.create_cone(bm, cap_ends=True, segments=48, radius1=r * 0.9, radius2=r * 0.78, depth=h * 0.2)
    bmesh.ops.translate(bm, vec=Vector((0, 0, h * 0.95)), verts=top["verts"])
    old = o.data
    me = bpy.data.meshes.new(o.name)
    bm.to_mesh(me)
    bm.free()
    for poly in me.polygons:
        poly.use_smooth = abs(poly.normal.z) < 0.5
    rgb = tuple(min(1.0, c * 1.25) for c in rgb)
    me.materials.append(mat(f"M_Turned_{o.name}", rgb))
    o.data = me
    bpy.data.meshes.remove(old)


def add_pointer(cfg, coll, dm, dr):
    dm_p = dm.copy()
    dm_p.translation = dm @ Vector((0, 0, 0.004))
    L = cfg["dial_ring"] * MPP
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector((0.0035, L - dr * MPP, 0.002)), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector((0, dr * MPP + (L - dr * MPP) / 2, 0)), verts=bm.verts)
    me = bpy.data.meshes.new("Dial_Pointer")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat("M_Needle", (0.85, 0.16, 0.08)))
    po = bpy.data.objects.new("Dial_Pointer", me)
    coll.objects.link(po)
    po.matrix_world = dm_p


def rest(key, cfg, sc, ob, coll, back, out, disc_part):
    # lamp: keep its own material so the game can light it
    lo, _ = disc_part("Lamp_Signal", *cfg["lamp"], hmin=0.001, rr=1.05)
    lo.data.materials.clear()
    lo.data.materials.append(mat("M_LampRed", (0.75, 0.1, 0.06), emit=(0.9, 0.1, 0.05)))

    # meter: painted face + needle laid over the generated meter window
    x0, y0, x1, y1 = cfg["meter"]
    mc = (px(x0, y0) + px(x1, y1)) / 2
    w, h = (x1 - x0) * MPP * 0.94, (y1 - y0) * MPP * 0.9
    loc, _ = hit(ob, mc)
    _, n = panel_plane(ob, mc, max(w, h) * 0.62)
    mm = frame(Vector((mc.x, loc.y, mc.z)), n)
    mm.translation = mm @ Vector((0, 0, 0.0015))
    flat("Meter_Face", coll, mat("M_MeterFace", (0.92, 0.87, 0.74)), mm, w, h, uv=True)
    nm = mm.copy()
    nm.translation = mm @ Vector((0, -h * 0.46, 0.0012))
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector((0.003, h * 0.86, 0.0015)), verts=bm.verts)
    bmesh.ops.translate(bm, vec=Vector((0, h * 0.43, 0)), verts=bm.verts)
    me = bpy.data.meshes.new("Needle_Signal")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat("M_Needle", (0.85, 0.16, 0.08)))
    no = bpy.data.objects.new("Needle_Signal", me)
    coll.objects.link(no)
    no.matrix_world = nm

    # sliders: handle re-centred on its slot so value 0.5 = middle; travel stored as extras
    for name, (sx, hx0, hx1, hy0, hy1, sy0, sy1) in cfg["sliders"].items():
        hc = (px(hx0, hy0) + px(hx1, hy1)) / 2
        slot_mid = px(sx, (sy0 + sy1) / 2)
        p0, n = panel_plane(ob, slot_mid, (hx1 - hx0) * MPP * 0.9)
        m = frame(Vector((slot_mid.x, p0.y, slot_mid.z)), n)
        inv = m.inverted()
        lc = inv @ Vector((hc.x, p0.y, hc.z))
        hw, hh = (hx1 - hx0) * MPP / 2, (hy1 - hy0) * MPP / 2

        def sel(co, lc=lc, hw=hw, hh=hh, inv=inv):
            l = inv @ co
            return abs(l.x - lc.x) < hw and abs(l.y - lc.y) < hh and l.z > 0.004

        cap_rgb = ring_colour(ob, m, lambda l, lc=lc, hw=hw, hh=hh: abs(l.x - lc.x) < hw * 0.6 and hh < abs(l.y - lc.y) < hh * 3 and l.z < 0.004)
        o, k = cut(ob, name, sel, m, coll)
        # shift geometry to the slot middle
        for v in o.data.vertices:
            v.co.y -= lc.y
        travel = (sy1 - sy0) * MPP - (hy1 - hy0) * MPP - 0.008
        o["travel"] = round(max(0.03, travel), 4)
        flat(name + "_Cap", coll, mat(f"M_Cap_{name}", cap_rgb), m @ Matrix.Translation((lc.x, lc.y, 0.002)), hw * 2.1, hh * 2.1)
        out[name] = k

    # toggles: pivot at the base on the panel, flip about local X
    for i, (cx, y0, y1) in enumerate(cfg["switches"]):
        name = f"Switch_{i + 1}"
        c = px(cx, (y0 + y1) / 2)
        hw, hh = cfg["switch_w"] * MPP / 2, (y1 - y0) * MPP / 2
        p0, n = panel_plane(ob, c, max(hw, hh) * 1.3)
        m = frame(p0, n)
        inv = m.inverted()

        def sel(co, inv=inv, hw=hw, hh=hh):
            l = inv @ co
            return abs(l.x) < hw and abs(l.y) < hh and l.z > 0.005

        cap_rgb = ring_colour(ob, m, lambda l, hw=hw, hh=hh: hw * 1.1 < abs(l.x) < hw * 2.0 and abs(l.y) < hh and l.z < 0.005)
        o, k = cut(ob, name, sel, m, coll)
        flat(name + "_Cap", coll, mat(f"M_Cap_{name}", cap_rgb), m @ Matrix.Translation((0, 0, 0.0015)), hw * 1.4, hh * 1.2)
        out[name] = k

    # morse key lever: hinge at the back post, presses down about world Y
    kc = cfg["key"]
    zx0, zx1 = px(kc["x0"], 0).x, px(kc["x1"], 0).x
    zt, zb = px(0, kc["y0"]).z, px(0, kc["y1"]).z
    piv2 = px(*kc["pivot_px"])
    loc, _ = hit(ob, piv2)
    piv = Vector((piv2.x, (loc.y if loc else kc["ymax"] - 0.03) + 0.01, piv2.z - 0.01))
    km = Matrix(((0, -1, 0), (1, 0, 0), (0, 0, 1))).to_4x4()   # local X = world +Y, local Y = world -X, local Z = up
    km.translation = piv

    def ksel(co):
        return zx0 < co.x < zx1 and zb < co.z < zt and co.y < kc["ymax"]

    _, k = cut(ob, "MorseKey_Lever", ksel, km, coll)
    out["MorseKey_Lever"] = k

    # one root so the whole console moves as a unit
    root = bpy.data.objects.new(f"RadioConsole_{key.upper()}", None)
    coll.objects.link(root)
    root.location = BASE
    bpy.context.view_layer.update()
    for o in list(coll.objects):
        if o is root or o.type == "CAMERA":
            continue
        mw = o.matrix_world.copy()
        o.parent = root
        o.matrix_world = mw
    root["variant"] = key
    root["switches"] = len(cfg["switches"])
    return out


def quiet(fn):
    logging.getLogger().setLevel(logging.ERROR)
    for n in list(logging.root.manager.loggerDict):
        logging.getLogger(n).setLevel(logging.ERROR)
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(buf):
        r = fn()
    return r, buf.getvalue()


def export(key, sc):
    use_scene(sc)
    for o in sc.objects:
        o.select_set(o.type in ("MESH", "EMPTY"))
    path = os.path.join(ROOT, "public", "models", f"console-{key}.glb")
    _, log = quiet(lambda: bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_cameras=False, export_lights=False,
        use_active_scene=True, export_apply=True, export_extras=True, export_image_format="WEBP", export_image_quality=82,
        export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6, export_yup=True))
    return round(os.path.getsize(path) / 1e6, 2)


def preview(key, sc, out_dir):
    """Front ortho renders: parts only, body only (shows the cuts), everything."""
    cam = bpy.data.objects.new("PreviewCam", bpy.data.cameras.new("PreviewCam"))
    sc.collection.objects.link(cam)
    cam.data.type = "ORTHO"
    cam.data.ortho_scale = 0.7
    cam.location = (0.05, 0.12, 0.96)
    cam.rotation_euler = (math.radians(90), 0, 0)
    sc.camera = cam
    sc.render.resolution_x = sc.render.resolution_y = 1000
    try:
        sc.render.engine = "BLENDER_WORKBENCH"
    except TypeError:
        pass
    sc.display.shading.light = "FLAT"
    sc.display.shading.color_type = "TEXTURE"
    body = next(o for o in sc.objects if o.name.startswith("Console_Body"))
    parts = [o for o in sc.objects if o.type == "MESH" and o is not body]
    for label, hide in (("parts", [body]), ("body", parts), ("all", [])):
        for o in hide:
            o.hide_render = True
        sc.render.filepath = os.path.join(out_dir, f"console_{key}_{label}.png")
        bpy.ops.render.render(write_still=True)
        for o in hide:
            o.hide_render = False
    bpy.data.objects.remove(cam)


def decimate_to(o, faces):
    n = len(o.data.polygons)
    if n <= faces:
        return
    bpy.ops.object.select_all(action="DESELECT")
    bpy.context.view_layer.objects.active = o
    o.select_set(True)
    m = o.modifiers.new("dec", "DECIMATE")
    m.ratio = faces / n
    bpy.ops.object.modifier_apply(modifier="dec")


def make_hull(ob, sc, faces):
    """Uncut, low-poly copy of the body used only for the ink outline (no holes = no glitches)."""
    h = ob.copy()
    h.data = ob.data.copy()
    h.name = "Console_Hull"
    h.data.name = "Console_Hull"
    sc.collection.objects.link(h)
    decimate_to(h, faces)
    h.data.materials.clear()
    h.data.materials.append(mat("M_Hull", (0, 0, 0)))
    return h


def run(keys=("a",), do_export=True, preview_dir=None):
    res = {}
    # object names are global in Blender: clear every variant scene first
    for k in VARIANTS:
        sc = bpy.data.scenes.get(f"Console_{k.upper()}")
        if sc:
            for o in list(sc.objects):
                bpy.data.objects.remove(o)
    for key in keys:
        cfg = VARIANTS[key]
        sc, ob = import_variant(key, cfg)
        make_hull(ob, sc, cfg["hull_faces"])
        parts = rig(key, cfg, sc, ob)
        decimate_to(ob, cfg["body_faces"])
        for o in sc.objects:
            if o.type == "MESH" and o.name.split("_")[0] in ("Dial", "Knob", "Slider", "Switch", "MorseKey", "Lamp") \
                    and not o.name.endswith("_Cap"):
                decimate_to(o, 900)
        res[key] = {"parts": parts, "body_faces": len(ob.data.polygons)}
        if preview_dir:
            preview(key, sc, preview_dir)
        if do_export:
            res[key]["mb"] = export(key, sc)
        # free the shared part names for the next variant
        for o in sc.objects:
            o.name = f"{o.name}~{key.upper()}"
    return res


if __name__ == "__main__":
    import sys
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    print(run(keys=tuple(argv[:1] or ["a"]), preview_dir=argv[1] if len(argv) > 1 else None))
