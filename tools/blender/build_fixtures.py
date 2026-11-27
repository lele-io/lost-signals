"""
Lost Signals - simple fixtures (run inside Blender via BlenderMCP after build_room.py).

Wall shelves with brackets, corkboard frame + paintable surface, stove flue pipe,
and a round plaid rug with a generated woven texture. Everything beveled.
"""
import bpy, bmesh, math, os
import numpy as np
from mathutils import Vector, Matrix

R = 2.7
H = 3.7
APEX = H + 1.5
COLL = "Station_Fixtures"
TEX_DIR = r"C:\games\lost-signals\art\blender\textures"


def collection():
    c = bpy.data.collections.get(COLL)
    if c is None:
        c = bpy.data.collections.new(COLL)
        bpy.context.scene.collection.children.link(c)
    for o in list(c.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    return c


def mat_color(name, color, rough=0.8):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    b = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    b.inputs["Base Color"].default_value = (*color, 1)
    b.inputs["Roughness"].default_value = rough
    return m


def mat_image(name, img):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    t = next((n for n in nt.nodes if n.type == "TEX_IMAGE"), None) or nt.nodes.new("ShaderNodeTexImage")
    t.image = img
    nt.links.new(t.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.95
    return m


def beveled_box(name, size, coll, mat, bevel=0.008):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=Vector(size), verts=bm.verts)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        for l in f.loops:
            x, y, z = l.vert.co
            if abs(n.z) > 0.5:
                l[uv].uv = (x / 0.5, y / 0.5)
            elif abs(n.x) > 0.5:
                l[uv].uv = (y / 0.5, z / 0.5)
            else:
                l[uv].uv = (x / 0.5, z / 0.5)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    me.materials.append(mat)
    b = ob.modifiers.new("Bevel", "BEVEL")
    b.width = bevel
    b.segments = 2
    b.limit_method = "ANGLE"
    return ob


def wall_frame(angle_deg, radius, z):
    """Matrix placing local +Y toward the room centre, on the wall at angle (0 = north, 90 = east)."""
    a = math.radians(angle_deg)
    pos = Vector((math.sin(a) * radius, math.cos(a) * radius, z))
    return Matrix.Translation(pos) @ Matrix.Rotation(-a + math.pi, 4, "Z")


def build_shelves(coll, wood, iron):
    parts = []
    for i, z in enumerate((1.45, 1.92)):
        m = wall_frame(68, R - 0.16, z)
        board = beveled_box(f"WallShelf_{i}", (1.15, 0.26, 0.04), coll, wood)
        board.matrix_world = m
        parts.append(board)
        for side in (-0.42, 0.42):
            br = beveled_box(f"WallShelf_{i}_Bracket", (0.035, 0.2, 0.16), coll, iron, 0.004)
            br.matrix_world = m @ Matrix.Translation((side, 0.02, -0.1))
            parts.append(br)
    return parts


def build_corkboard(coll, wood):
    m = wall_frame(210, R - 0.05, 1.6)
    W, Hh, F = 1.25, 0.82, 0.06
    pieces = []
    for (sx, sy, x, y) in ((W + 2 * F, F, 0, (Hh + F) / 2), (W + 2 * F, F, 0, -(Hh + F) / 2),
                           (F, Hh, -(W + F) / 2, 0), (F, Hh, (W + F) / 2, 0)):
        p = beveled_box("Corkboard_Frame_part", (sx, 0.05, sy), coll, wood, 0.01)
        p.matrix_world = m @ Matrix.Translation((x, 0, y))
        pieces.append(p)
    # join the frame
    with bpy.context.temp_override(active_object=pieces[0], selected_editable_objects=pieces, object=pieces[0]):
        bpy.ops.object.join()
    frame = pieces[0]
    frame.name = "Corkboard"
    # paintable surface: UV 0..1, drawn by the game (notes, pins, string)
    me = bpy.data.meshes.new("Corkboard_Surface")
    bm = bmesh.new()
    vs = [bm.verts.new(v) for v in ((-W / 2, 0.01, -Hh / 2), (W / 2, 0.01, -Hh / 2), (W / 2, 0.01, Hh / 2), (-W / 2, 0.01, Hh / 2))]
    f = bm.faces.new(vs)
    uv = bm.loops.layers.uv.verify()
    for l, c in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))):
        l[uv].uv = c
    bm.to_mesh(me)
    bm.free()
    surf = bpy.data.objects.new("Corkboard_Surface", me)
    coll.objects.link(surf)
    surf.matrix_world = m
    me.materials.append(mat_color("M_Cork", (0.55, 0.36, 0.2), 1.0))
    # make sure the face points into the room
    me.flip_normals() if me.polygons[0].normal.y < 0 else None
    return [frame, surf]


def build_flue(coll, iron, stove_name="Stove"):
    stove = bpy.data.objects.get(stove_name)
    if not stove:
        return []
    meshes = [o for o in [stove] + list(stove.children_recursive) if o.type == "MESH"]
    pts = []
    for o in meshes:
        mw = o.matrix_world
        pts += [mw @ v.co for v in o.data.vertices]
    zmax = max(p.z for p in pts)
    top = [p for p in pts if p.z > zmax - 0.06]
    c = sum(top, Vector()) / len(top)
    r = 0.065
    # roof height above this point (inner cone)
    rr = math.hypot(c.x, c.y)
    roof_z = H + (R - rr) / R * (APEX - H)
    bm = bmesh.new()
    geom = bmesh.ops.create_cone(bm, cap_ends=False, segments=20, radius1=r, radius2=r, depth=roof_z - zmax + 0.2)
    bmesh.ops.translate(bm, vec=Vector((c.x, c.y, (zmax + roof_z + 0.2) / 2)), verts=geom["verts"])
    # two collar rings
    for zc in (zmax + 0.25, roof_z - 0.3):
        g = bmesh.ops.create_cone(bm, cap_ends=True, segments=20, radius1=r + 0.015, radius2=r + 0.015, depth=0.04)
        bmesh.ops.translate(bm, vec=Vector((c.x, c.y, zc)), verts=g["verts"])
    me = bpy.data.meshes.new("Stove_Flue")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("Stove_Flue", me)
    coll.objects.link(ob)
    me.materials.append(iron)
    for p in me.polygons:
        p.use_smooth = True
    return [ob]


def plaid_texture(size=512):
    """Woven plum/violet plaid (echoes the blanket in the mood images)."""
    x = np.arange(size)
    def bands(v):
        a = ((v // 24) % 2).astype(float)          # broad bands
        b = (((v + 8) // 6) % 8 == 0).astype(float)  # thin accent stripes
        return a, b
    ax, bx = bands(x)
    ay, by = bands(x)
    base = np.array([0.26, 0.16, 0.36])
    dark = np.array([0.14, 0.09, 0.22])
    accent = np.array([0.82, 0.58, 0.3])
    teal = np.array([0.2, 0.42, 0.45])
    img = np.zeros((size, size, 3))
    mixv = (ax[None, :] + ay[:, None]) / 2
    img[:] = base
    img = img * (1 - mixv[..., None] * 0.5) + dark * mixv[..., None] * 0.5
    img = np.where((bx[None, :] > 0)[..., None], img * 0.4 + accent * 0.6, img)
    img = np.where((by[:, None] > 0)[..., None], img * 0.5 + teal * 0.5, img)
    # weave texture
    weave = ((x[None, :] + x[:, None]) % 4 < 2) * 0.06
    img = img * (0.94 + weave[..., None])
    rgba = np.concatenate([img, np.ones((size, size, 1))], axis=2).astype(np.float32)
    im = bpy.data.images.get("Rug_Plaid") or bpy.data.images.new("Rug_Plaid", size, size)
    im.pixels.foreach_set(rgba.ravel())
    os.makedirs(TEX_DIR, exist_ok=True)
    im.filepath_raw = os.path.join(TEX_DIR, "Rug_Plaid.png")
    im.file_format = "PNG"
    im.save()
    return im


def build_rug(coll):
    bm = bmesh.new()
    seg = 64
    rad = 0.95
    c = bm.verts.new((0, 0, 0.012))
    ring = [bm.verts.new((rad * math.cos(2 * math.pi * i / seg), rad * math.sin(2 * math.pi * i / seg), 0.012)) for i in range(seg)]
    edge = [bm.verts.new((rad * 1.02 * math.cos(2 * math.pi * i / seg), rad * 1.02 * math.sin(2 * math.pi * i / seg), 0.002)) for i in range(seg)]
    for i in range(seg):
        j = (i + 1) % seg
        bm.faces.new((c, ring[i], ring[j]))
        bm.faces.new((ring[i], edge[i], edge[j], ring[j]))
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for l in f.loops:
            x, y, _ = l.vert.co
            l[uv].uv = (x * 0.9, y * 0.9)
    me = bpy.data.meshes.new("Rug")
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new("Rug", me)
    coll.objects.link(ob)
    ob.location = (0.05, 0.95, 0)
    me.materials.append(mat_image("M_RugPlaid", plaid_texture()))
    return [ob]


def run():
    coll = collection()
    wood = bpy.data.materials.get("M_Beams") or mat_color("M_Beams", (0.3, 0.18, 0.11))
    iron = bpy.data.materials.get("M_Iron") or mat_color("M_Iron", (0.09, 0.08, 0.1))
    out = []
    out += build_shelves(coll, wood, iron)
    out += build_corkboard(coll, wood)
    out += build_flue(coll, iron)
    out += build_rug(coll)
    return [(o.name, tuple(round(d, 2) for d in o.dimensions)) for o in out]


if __name__ == "__main__":
    print(run())
