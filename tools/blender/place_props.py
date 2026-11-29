"""
Lost Signals - lay out the desk with the generated / sourced props (Station scene).

    import runpy; runpy.run_path(r"C:\\games\\lost-signals\\tools\\blender\\place_props.py")["run"]()

Run on station.blend (scene "Station") before export_station.py. The radio console
itself is NOT in station.glb: it ships as public/models/console-a.glb
(see rig_console_variants.py).

  - Desk widened to ~1.95 m. Left -> right: lamp (back-left, aimed at the notebook /
    console), oscilloscope (Screen_Oscilloscope), console (separate GLB), vintage TV
    (Screen_Spectrum; art/sourced/vintage-tv.glb, Sketchfab CC-BY), books + candle
    (back-right). Notebook front-left, kettle + mug front-right.
  - Screen_* planes sit just in front of each painted screen for the live canvases.
  - DeskLamp is the generated art/generated/lamp.glb; Light_DeskLamp (bulb, marked
    "manual" so export_station.py keeps it) and Anchor_LampTarget come from its shade.
  - Roof: the generated dish (art/generated/satellite-disk2.glb) and telescope
    (telescope2.glb) stand on a small deck on the roof (milestone 8).
"""
import bpy, bmesh, math, os, io, contextlib, logging
from mathutils import Vector

ROOT = r"C:\games\lost-signals"
GEN = os.path.join(ROOT, "art", "generated")
DESK_Z = 0.78
DESK_WIDEN = 1.35
COLL = "Station_Props"


def quiet(fn):
    logging.getLogger().setLevel(logging.ERROR)
    for n in list(logging.root.manager.loggerDict):
        logging.getLogger(n).setLevel(logging.ERROR)
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(buf):
        return fn()


def collection(sc):
    c = bpy.data.collections.get(COLL)
    if c:
        for o in list(c.objects):
            bpy.data.objects.remove(o)
    else:
        c = bpy.data.collections.new(COLL)
    if c.name not in sc.collection.children:
        sc.collection.children.link(c)
    return c


def load(fname, name, width, decimate, coll, mat_name, tex_max=1024, height=None):
    return load_file(os.path.join(GEN, fname), name, width, decimate, coll, mat_name, tex_max, height)


def load_file(path, name, width, decimate, coll, mat_name, tex_max=1024, height=None, flat=None):
    """Import, merge, decimate, normalise to `width` (X) or `height` (Z); origin at bottom centre."""
    before = set(bpy.data.objects)
    quiet(lambda: bpy.ops.import_scene.gltf(filepath=path))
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
    # weld split vertices first: flat-shaded sources can't be collapsed otherwise
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bm.to_mesh(ob.data)
    bm.free()
    if decimate and decimate > 1:          # a target face count
        decimate = min(1.0, decimate / max(1, len(ob.data.polygons)))
    if decimate and decimate < 1:
        m = ob.modifiers.new("dec", "DECIMATE")
        m.ratio = decimate
        bpy.ops.object.modifier_apply(modifier="dec")
    vs = [v.co for v in ob.data.vertices]
    mn = Vector([min(v[i] for v in vs) for i in range(3)])
    mx = Vector([max(v[i] for v in vs) for i in range(3)])
    s = height / (mx.z - mn.z) if height else width / (mx.x - mn.x)
    c = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z))
    for v in ob.data.vertices:
        v.co = (v.co - c) * s
    ob.data.update()
    finish_name(ob, coll, name)
    if flat:
        # replace the source's textures with flat palette colours: flat(material name) -> (r, g, b)
        for sl in ob.material_slots:
            if not sl.material:
                continue
            m = sl.material
            nt = m.node_tree
            rgb = flat(m.name)
            for n in [n for n in nt.nodes if n.type == "TEX_IMAGE"]:
                nt.nodes.remove(n)
            bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
            if bsdf:
                bsdf.inputs["Base Color"].default_value = (*rgb, 1)
        return finish_name(ob, coll, name)
    for sl in ob.material_slots:
        if not sl.material:
            continue
        sl.material.name = mat_name
        nt = sl.material.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf:
            for inp in ("Metallic", "Roughness", "Normal", "Emission Color", "Alpha"):
                sock = bsdf.inputs.get(inp)
                for l in list(sock.links) if sock else []:
                    nt.links.remove(l)
        for n in [n for n in nt.nodes if n.type == "TEX_IMAGE" and not n.outputs[0].links]:
            nt.nodes.remove(n)
        for n in nt.nodes:
            if n.type == "TEX_IMAGE" and n.image and max(n.image.size) > tex_max:
                n.image.scale(tex_max, tex_max)
    return ob


def finish_name(ob, coll, name):
    for c in list(ob.users_collection):
        c.objects.unlink(ob)
    coll.objects.link(ob)
    ob.name = name
    ob.data.name = name
    return ob


def lantern_colours(mat_name):
    n = mat_name.lower()
    if "glass" in n or "glas" in n:
        return (1.0, 0.72, 0.38)          # lit glass (the game adds the glow)
    if "brass" in n or "gold" in n or "cap" in n:
        return (0.62, 0.44, 0.2)
    return (0.16, 0.13, 0.12)             # blackened tin


def screen_on(name, coll, parent, x0, x1, z0, z1):
    """Canvas plane over a painted screen; coords in the parent's local space (-Y faces the viewer)."""
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
    # in front of the most forward point of the (curved) glass inside the screen rectangle
    ys = [v.co.y for v in parent.data.vertices if x0 <= v.co.x <= x1 and z0 <= v.co.z <= z1]
    y = (min(ys) if ys else -0.1) - 0.003
    bm = bmesh.new()
    w, h = x1 - x0, z1 - z0
    vs = [bm.verts.new(v) for v in ((-w / 2, 0, -h / 2), (w / 2, 0, -h / 2), (w / 2, 0, h / 2), (-w / 2, 0, h / 2))]
    f = bm.faces.new(vs)
    uvl = bm.loops.layers.uv.verify()
    for l, cc in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        l[uvl].uv = cc
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    if me.polygons[0].normal.y > 0:
        me.flip_normals()
    m = bpy.data.materials.get("M_Screen") or bpy.data.materials.new("M_Screen")
    me.materials.append(m)
    o = bpy.data.objects.new(name, me)
    coll.objects.link(o)
    o.parent = parent
    o.location = Vector((cx, y, cz))
    return o


def place(ob, x, y, rot_deg, z=DESK_Z):
    ob.rotation_mode = "XYZ"  # glTF imports come in quaternion mode, which ignores rotation_euler
    ob.location = Vector((x, y, z))
    ob.rotation_euler = (0, 0, math.radians(rot_deg))


def aim_angle(frm, to, local_dir=(-1, 0)):
    """Z rotation (degrees) turning the local XY direction `local_dir` toward `to` from `frm`."""
    want = math.atan2(to[1] - frm[1], to[0] - frm[0])
    have = math.atan2(local_dir[1], local_dir[0])
    return math.degrees(want - have)


def bounds(o):
    pts = [m.matrix_world @ Vector(c) for m in [o] + list(o.children_recursive) if m.type == "MESH" for c in m.bound_box]
    return Vector([min(p[i] for p in pts) for i in range(3)]), Vector([max(p[i] for p in pts) for i in range(3)])


def chart_sheet(coll):
    """Flat paper sheet on the desk; the game paints a star chart on it (Desk_StarChart)."""
    bm = bmesh.new()
    w, h = 0.36, 0.26
    vs = [bm.verts.new(v) for v in ((-w / 2, -h / 2, 0), (w / 2, -h / 2, 0), (w / 2, h / 2, 0), (-w / 2, h / 2, 0))]
    f = bm.faces.new(vs)
    uvl = bm.loops.layers.uv.verify()
    for l, cc in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        l[uvl].uv = cc
    me = bpy.data.meshes.new("Desk_StarChart")
    bm.to_mesh(me)
    bm.free()
    m = bpy.data.materials.get("M_StarChart") or bpy.data.materials.new("M_StarChart")
    me.materials.append(m)
    o = bpy.data.objects.new("Desk_StarChart", me)
    coll.objects.link(o)
    return o


def marker(name, loc):
    o = bpy.data.objects.get(name) or bpy.data.objects.new(name, None)
    if not o.users_collection:
        bpy.data.collections["Station_Markers"].objects.link(o)
    o.location = Vector(loc)
    return o


def run():
    sc = bpy.data.scenes["Station"]
    bpy.context.window.scene = sc
    coll = collection(sc)
    out = {}

    # ---- a wider desk so the gear can breathe (idempotent) ----
    desk = bpy.data.objects["Desk"]
    if "orig_scale_x" not in desk:
        desk["orig_scale_x"] = desk.scale.x
    desk.scale.x = desk["orig_scale_x"] * DESK_WIDEN

    # Composition (after art/concepts/room-mood*.png): the console + screens are the
    # focal point under the lamp; both halves of the desk carry similar visual weight;
    # the back row makes a varied skyline (tall lamp / scope / console / TV / books +
    # armillary / lantern); small things sit in front at loose angles; three warm
    # lights (lamp, left lantern, right lantern + candle) form a triangle.
    SRC = os.path.join(ROOT, "art", "sourced")

    # ---- oscilloscope (left of the console): live waveform ----
    scope = load("oscilloscope.glb", "Scope_Unit", 0.30, 0.06, coll, "M_ScopeUnit")
    place(scope, -0.47, 2.22, 13)
    bpy.context.view_layer.update()
    k = 0.30  # painted CRT in the normalised 1 m source: x -0.36..0.04, z 0.33..0.62
    screen_on("Screen_Oscilloscope", coll, scope, -0.345 * k, 0.025 * k, 0.345 * k, 0.605 * k)
    out["scope_faces"] = len(scope.data.polygons)

    # ---- vintage TV (right of the console): scan strip + spectrogram ----
    tv = load_file(os.path.join(SRC, "vintage-tv.glb"), "Scan_Monitor", 0.34, 0.3, coll, "M_ScanTV")
    place(tv, 0.52, 2.24, -13)
    bpy.context.view_layer.update()
    # glass measured on a front ortho render of the placed (0.34 m) TV, origin at bottom centre
    screen_on("Screen_Spectrum", coll, tv, -0.124, 0.084, 0.078, 0.232)
    out["tv_faces"] = len(tv.data.polygons)

    # ---- right back: books + candle, armillary sphere, lantern ----
    books = bpy.data.objects.get("BookStack")
    if books:
        mn, mx = bounds(books)
        books.location.x += 0.84 - (mn.x + mx.x) / 2
        books.location.y += 2.34 - (mn.y + mx.y) / 2
    arm = load_file(os.path.join(SRC, "armillary.glb"), "Armillary", None, 6000, coll, "M_Armillary", tex_max=512, height=0.3)
    place(arm, 0.80, 1.98, 25)
    lr = load_file(os.path.join(SRC, "lantern.glb"), "Lantern_R", None, 6000, coll, "M_Lantern", height=0.26, flat=lantern_colours)
    place(lr, 0.95, 2.18, -20)

    # ---- left back: lantern (shares the right one's mesh) ----
    ll = bpy.data.objects.new("Lantern_L", lr.data)
    coll.objects.link(ll)
    place(ll, -0.93, 2.40, 30)

    # ---- front row: kettle + mug (left), notebook, headphones, star chart (right) ----
    km = load("kettle-mug.glb", "KettleMug", 0.30, 0.05, coll, "M_KettleMug")
    place(km, -0.70, 1.94, 22)
    nb = load("notebook.glb", "Notebook", 0.32, 0.05, coll, "M_Notebook")
    place(nb, -0.14, 1.76, 6)
    hp = load_file(os.path.join(SRC, "headphones.glb"), "Headphones", None, 5000, coll, "M_Headphones", tex_max=512, height=0.2)
    hp.rotation_mode = "XYZ"
    hp.location = Vector((0.30, 1.84, DESK_Z + 0.03))
    hp.rotation_euler = (math.radians(-90), 0, math.radians(-30))   # lying on its side on the desk
    chart = chart_sheet(coll)
    chart.location = Vector((0.60, 1.76, DESK_Z + 0.002))
    chart.rotation_euler = (0, 0, math.radians(-9))

    marker("Anchor_Notebook", (-0.14, 1.76, DESK_Z + 0.01))
    vp, vt = bpy.data.objects.get("VP_Notebook"), bpy.data.objects.get("VP_Notebook_Target")
    if vp and vt:
        vt.location = Vector((-0.14, 1.78, DESK_Z + 0.01))
        vp.location = Vector((-0.10, 1.30, 1.32))
    vd = bpy.data.objects.get("VP_Desk_Target")
    vdp = bpy.data.objects.get("VP_Desk")
    if vd and vdp:
        vdp.location = Vector((0.05, 0.9, 1.25))     # sat back in the chair: the whole desk fits
        vd.location = Vector((0.05, 2.6, 0.97))

    # ---- the generated desk lamp replaces the sourced one ----
    old = bpy.data.objects.get("DeskLamp")
    if old:
        for c in list(old.children_recursive) + [old]:
            bpy.data.objects.remove(c)
    lamp = load("lamp.glb", "DeskLamp", None, 0.06, coll, "M_DeskLamp", height=0.52)
    base, aim = (-0.72, 2.36), (-0.05, 2.02)
    # put the BASE (not the bbox centre) at `base`; the shade points along local -X
    foot = [v.co.copy() for v in lamp.data.vertices if v.co.z < 0.03]
    foot_c = sum(foot, Vector()) / len(foot)
    for v in lamp.data.vertices:
        v.co.x -= foot_c.x
        v.co.y -= foot_c.y
    lamp.data.update()
    place(lamp, base[0], base[1], aim_angle(base, aim))
    bpy.context.view_layer.update()
    # bulb: the shade is the part farthest from the base column
    far = sorted((v.co.copy() for v in lamp.data.vertices), key=lambda c: -(c.x * c.x + c.y * c.y))[:80]
    bulb_local = sum(far, Vector()) / len(far)
    bulb = lamp.matrix_basis @ (bulb_local * 0.9 + Vector((0, 0, -0.03)))  # basis: always current
    lb = bpy.data.objects.get("Light_DeskLamp")
    if lb:
        lb.location = bulb
        lb["manual"] = True
    marker("Anchor_LampTarget", (aim[0], aim[1], DESK_Z))
    out["lamp_faces"] = len(lamp.data.polygons)
    out["bulb"] = tuple(round(v, 3) for v in bulb)

    # ---- roof deck: dish + telescope (milestone 8) ----
    roof(coll, out)
    # re-runs leave the previous props' data behind: purge it so the export stays small
    for _ in range(3):
        for coll_ in (bpy.data.meshes, bpy.data.materials, bpy.data.images):
            for d in [d for d in coll_ if d.users == 0]:
                coll_.remove(d)
    return out


ROOF_Z = None


def roof(coll, out):
    """A small round timber deck on the roof apex with the dish and telescope on it."""
    ro = bpy.data.objects.get("Roof_Outer")
    mn, mx = bounds(ro)
    apex = mx.z
    # the deck sits just above the roof's apex
    deck_z = apex + 0.02
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=40, radius1=1.6, radius2=1.6, depth=0.08)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)   # caps must face out (single-sided toon)
    me = bpy.data.meshes.new("Roof_Deck")
    bm.to_mesh(me)
    bm.free()
    wood = bpy.data.materials.get("M_Beams")
    if wood:
        me.materials.append(wood)
    deck = bpy.data.objects.new("Roof_Deck", me)
    coll.objects.link(deck)
    deck.location = Vector((0, 0, deck_z))
    bev = deck.modifiers.new("bev", "BEVEL")
    bev.width = 0.015
    bev.segments = 2
    # railing posts + rail
    iron = bpy.data.materials.get("M_Iron")
    for i in range(16):
        a = 2 * math.pi * i / 16
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=0.025, radius2=0.025, depth=0.8)
        me = bpy.data.meshes.new("Roof_Post")
        bm.to_mesh(me)
        bm.free()
        if iron:
            me.materials.append(iron)
        p = bpy.data.objects.new("Roof_Post", me)
        coll.objects.link(p)
        p.location = Vector((math.cos(a) * 1.52, math.sin(a) * 1.52, deck_z + 0.44))
    bm = bmesh.new()
    bmesh.ops.create_circle(bm, segments=48, radius=1.52)
    me = bpy.data.meshes.new("Roof_Rail")
    bm.to_mesh(me)
    bm.free()
    rail = bpy.data.objects.new("Roof_Rail", me)
    coll.objects.link(rail)
    rail.location = Vector((0, 0, deck_z + 0.84))
    sk = rail.modifiers.new("skin", "SKIN")
    for v in rail.data.skin_vertices[0].data:
        v.radius = (0.025, 0.025)
    if iron:
        rail.data.materials.append(iron)

    dish = load("satellite-disk2.glb", "Dish", None, 1.0, coll, "M_Dish", height=1.25)
    place(dish, 0.55, 0.45, 200, z=deck_z + 0.04)
    tel = load("telescope2.glb", "Telescope", None, 1.0, coll, "M_Telescope", height=1.2)
    place(tel, -0.7, 0.2, 150, z=deck_z + 0.04)
    vp = bpy.data.objects.get("VP_Roof")
    vt = bpy.data.objects.get("VP_Roof_Target")
    if vp and vt:
        vp.location = Vector((-1.05, -0.85, deck_z + 1.45))   # frames the dish with the sky behind it
        vt.location = Vector((0.55, 0.45, deck_z + 1.0))
    marker("Anchor_RoofDeck", (0, 0, deck_z + 0.04))
    out["deck_z"] = round(deck_z, 3)
