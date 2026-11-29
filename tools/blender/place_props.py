"""
Lost Signals - place the AI-generated desk props into the Station scene.

    import runpy; runpy.run_path(r"C:\\games\\lost-signals\\tools\\blender\\place_props.py")["run"]()

Run on station.blend (scene "Station") before export_station.py. The radio console
itself is NOT in station.glb any more: it ships as public/models/console-a.glb and
console-b.glb (see rig_console_variants.py) so the game can switch between them.

  - ScopeRack: two copies of art/generated/oscilloscope.glb side by side on top
    of the console (left = oscilloscope, right = spectrum / scan strip), each with
    a flat Screen_* plane laid over its painted CRT for the live canvas. The game
    lifts the rack to sit on whichever console variant is active.
  - KettleMug and Notebook on the desk; Anchor_Notebook and the notebook
    viewpoint follow the notebook.
"""
import bpy, bmesh, math, os, io, contextlib, logging
from mathutils import Vector, Matrix

ROOT = r"C:\games\lost-signals"
GEN = os.path.join(ROOT, "art", "generated")
DESK_Z = 0.78
CONSOLE_TOP = 0.348        # default rack height above the desk; the game adjusts per variant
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


def load(fname, name, width, decimate, coll, mat_name, tex_max=1024):
    """Import, merge, decimate, normalise to `width` (X), origin at bottom centre."""
    before = set(bpy.data.objects)
    quiet(lambda: bpy.ops.import_scene.gltf(filepath=os.path.join(GEN, fname)))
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
    if decimate:
        m = ob.modifiers.new("dec", "DECIMATE")
        m.ratio = decimate
        bpy.ops.object.modifier_apply(modifier="dec")
    vs = [v.co for v in ob.data.vertices]
    mn = Vector([min(v[i] for v in vs) for i in range(3)])
    mx = Vector([max(v[i] for v in vs) for i in range(3)])
    s = width / (mx.x - mn.x)
    c = Vector(((mn.x + mx.x) / 2, (mn.y + mx.y) / 2, mn.z))
    for v in ob.data.vertices:
        v.co = (v.co - c) * s
    ob.data.update()
    for o in list(ob.users_collection):
        o.objects.unlink(ob)
    coll.objects.link(ob)
    ob.name = name
    ob.data.name = name
    for sl in ob.material_slots:
        if not sl.material:
            continue
        sl.material.name = mat_name
        nt = sl.material.node_tree
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf:
            for inp in ("Metallic", "Roughness", "Normal"):
                for l in list(bsdf.inputs[inp].links):
                    nt.links.remove(l)
        for n in [n for n in nt.nodes if n.type == "TEX_IMAGE" and not n.outputs[0].links]:
            nt.nodes.remove(n)
        for n in nt.nodes:
            if n.type == "TEX_IMAGE" and n.image and max(n.image.size) > tex_max:
                n.image.scale(tex_max, tex_max)
    return ob


def screen_plane(name, coll, parent, unit, x0, x1, z0, z1):
    """Flat CRT canvas plane over the painted screen of `unit` (unit-local coords), facing -Y."""
    cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
    ok, loc, _, _ = unit.ray_cast(Vector((cx, -5, cz)), Vector((0, 1, 0)))
    y = (loc.y if ok else unit.dimensions.y * -0.5) - 0.002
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


def run():
    sc = bpy.data.scenes["Station"]
    bpy.context.window.scene = sc
    coll = collection(sc)
    out = {}

    # ---- scope rack on the console ----
    rack = bpy.data.objects.new("ScopeRack", None)
    coll.objects.link(rack)
    rack.location = Vector((0.05, 2.13, DESK_Z + CONSOLE_TOP))
    W = 0.30
    unit = load("oscilloscope.glb", "Scope_Unit_1", W, 0.06, coll, "M_ScopeUnit")
    k = W / 1.0
    # painted CRT in the normalised (1 m wide) source: x -0.36..0.04, z 0.33..0.62
    for i, (sx, scr) in enumerate(((-0.158, "Screen_Oscilloscope"), (0.158, "Screen_Spectrum"))):
        u = unit if i == 0 else bpy.data.objects.new("Scope_Unit_2", unit.data)
        if i:
            coll.objects.link(u)
        u.parent = rack
        u.location = Vector((sx, 0, 0))
        u.rotation_euler = (0, 0, math.radians(4 if i == 0 else -4))
        bpy.context.view_layer.update()
        screen_plane(scr, coll, u, u if i == 0 else unit, -0.345 * k, 0.025 * k, 0.345 * k, 0.605 * k)
    out["scope_faces"] = len(unit.data.polygons)

    # ---- kettle + mug ----
    km = load("kettle-mug.glb", "KettleMug", 0.30, 0.05, coll, "M_KettleMug")
    km.location = Vector((0.53, 1.93, DESK_Z))
    km.rotation_euler = (0, 0, math.radians(-18))
    out["kettle_faces"] = len(km.data.polygons)

    # ---- notebook ----
    nb = load("notebook.glb", "Notebook", 0.32, 0.05, coll, "M_Notebook")
    nb.location = Vector((-0.43, 1.80, DESK_Z))
    nb.rotation_euler = (0, 0, math.radians(10))
    out["notebook_faces"] = len(nb.data.polygons)

    an = bpy.data.objects.get("Anchor_Notebook")
    if an:
        an.location = Vector((-0.43, 1.80, DESK_Z + 0.01))
    vp, vt = bpy.data.objects.get("VP_Notebook"), bpy.data.objects.get("VP_Notebook_Target")
    if vp and vt:
        vt.location = Vector((-0.43, 1.82, DESK_Z + 0.01))
        vp.location = Vector((-0.36, 1.36, 1.30))
    return out
