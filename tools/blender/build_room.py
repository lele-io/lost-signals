"""
Lost Signals - station room shell builder (run inside Blender via BlenderMCP).

Builds ONLY architectural parts (allowed by the spec): round plank walls with an
arched window cut by boolean, swept beveled window frame, curved mullions, sill,
floor, conical roof with rafters, ring beam, wall posts, roof hatch and ladder.
Furniture and props are sourced separately (see CREDITS.md).

Blender axes: +Z up, +Y = north (the window). glTF export maps this to the game's
+Y up, -Z north.
"""
import bpy, bmesh, math
from mathutils import Vector

R = 2.7            # inner wall radius
T = 0.16           # wall thickness
H = 3.7            # wall height
APEX = H + 1.5     # roof apex height
W = 1.85           # half width of window (arc length)
AH = 1.18          # arch rise (elliptical arch, vertical semi-axis)
SILL = 0.85
SPRING = 2.25      # where the window arch starts
COLL = "Station_Room"


def collection():
    c = bpy.data.collections.get(COLL)
    if c is None:
        c = bpy.data.collections.new(COLL)
        bpy.context.scene.collection.children.link(c)
    for o in list(c.objects):
        bpy.data.objects.remove(o, do_unlink=True)
    return c


def material(name, color):
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    bsdf = next((n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
    if bsdf and not any(l.to_node == bsdf and l.to_socket.name == "Base Color" for l in m.node_tree.links):
        bsdf.inputs["Base Color"].default_value = (*color, 1)
        bsdf.inputs["Roughness"].default_value = 0.8
    return m


def cyl(s, h, r=R):
    """Arc length s along the wall (0 = window centre, + toward east) -> 3D point."""
    a = s / R
    return Vector((r * math.sin(a), r * math.cos(a), h))


def obj_from_bm(bm, name, coll, mat=None, bevel=0.0, smooth_angle=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    coll.objects.link(ob)
    if mat:
        me.materials.append(mat)
    if bevel > 0:
        b = ob.modifiers.new("Bevel", "BEVEL")
        b.width = bevel
        b.segments = 2
        b.limit_method = "ANGLE"
        b.angle_limit = math.radians(35)
        b.harden_normals = False
    for p in me.polygons:
        p.use_smooth = smooth_angle is not None
    return ob


def box_between(bm, corners):
    """corners: 8 Vectors [b0,b1,b2,b3,t0,t1,t2,t3] -> closed box."""
    v = [bm.verts.new(c) for c in corners]
    faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
    for f in faces:
        bm.faces.new([v[i] for i in f])


def arch_outline(w=W, sill=SILL, spring=SPRING, n_arc=56, n_sill=28):
    pts = []
    for i in range(n_sill):
        pts.append((-w + 2 * w * i / n_sill, sill))
    n_side = 8
    for i in range(n_side):
        pts.append((w, sill + (spring - sill) * i / n_side))
    for i in range(n_arc + 1):
        t = i / n_arc * math.pi
        pts.append((w * math.cos(t), spring + AH * (w / W) * math.sin(t)))
    for i in range(1, n_side):
        pts.append((-w, spring - (spring - sill) * i / n_side))
    return pts  # closed, counter-clockwise in (s, h)


def inside_opening(s, h, w=W):
    if abs(s) > w or h < SILL:
        return False
    return h <= SPRING or (s / w) ** 2 + ((h - SPRING) / (AH * w / W)) ** 2 <= 1.0


def build_walls(coll, mat):
    seg = 160
    bm = bmesh.new()
    rings = []
    for r in (R, R + T):
        ring = []
        for z in (0.0, H):
            ring.append([bm.verts.new((r * math.sin(2 * math.pi * i / seg), r * math.cos(2 * math.pi * i / seg), z)) for i in range(seg)])
        rings.append(ring)
    (ib, it), (ob_, ot) = rings
    for i in range(seg):
        j = (i + 1) % seg
        bm.faces.new((ib[i], it[i], it[j], ib[j]))   # inner (faces inward)
        bm.faces.new((ob_[i], ob_[j], ot[j], ot[i]))  # outer
        bm.faces.new((it[i], ot[i], ot[j], it[j]))    # top
        bm.faces.new((ib[i], ib[j], ob_[j], ob_[i]))  # bottom
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    wall = obj_from_bm(bm, "Room_Walls", coll, mat)

    # Cutter: arch outline extruded radially through the wall.
    pts = arch_outline()
    bm = bmesh.new()
    inner = [bm.verts.new(cyl(s, h, R - 0.4)) for s, h in pts]
    outer = [bm.verts.new(cyl(s, h, R + T + 1.6)) for s, h in pts]  # far out: flat cap chords must clear the wall
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((inner[i], inner[j], outer[j], outer[i]))
    bm.faces.new(inner)
    bm.faces.new(list(reversed(outer)))
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    cutter = obj_from_bm(bm, "_cutter", coll)
    mod = wall.modifiers.new("Window", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.solver = "EXACT"
    mod.object = cutter
    bpy.context.view_layer.update()
    with bpy.context.temp_override(object=wall, active_object=wall, selected_objects=[wall], selected_editable_objects=[wall]):
        bpy.ops.object.modifier_apply(modifier=mod.name)
    bpy.data.objects.remove(cutter, do_unlink=True)

    # Cylindrical UVs: vertical planks around the room.
    bm = bmesh.new()
    bm.from_mesh(wall.data)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for l in f.loops:
            x, y, z = l.vert.co
            a = math.atan2(x, y)
            l[uv].uv = (a * R / 1.5, z / 1.5)
    bm.to_mesh(wall.data)
    bm.free()
    return wall


def build_frame(coll, mat):
    pts = arch_outline()
    n = len(pts)
    FW = 0.15             # trim width around the opening
    r_in, r_out = R - 0.09, R + T + 0.03
    bm = bmesh.new()
    rings = []
    for i in range(n):
        p0, p1, p2 = Vector(pts[i - 1]), Vector(pts[i]), Vector(pts[(i + 1) % n])
        t1 = (p1 - p0).normalized()
        t2 = (p2 - p1).normalized()
        n1 = Vector((t1.y, -t1.x))
        n2 = Vector((t2.y, -t2.x))
        m = (n1 + n2).normalized()
        k = 1.0 / max(m.dot(n1), 0.35)
        ring = []
        for a in (0.0, FW):
            q = p1 + m * a * k
            for r in (r_in, r_out):
                ring.append(bm.verts.new(cyl(q.x, q.y, r)))
        rings.append(ring)  # [inner-edge/in, inner-edge/out, outer-edge/in, outer-edge/out]
    for i in range(n):
        a, b = rings[i], rings[(i + 1) % n]
        bm.faces.new((a[0], b[0], b[2], a[2]))  # room-facing face
        bm.faces.new((a[1], a[3], b[3], b[1]))  # outside face
        bm.faces.new((a[0], a[1], b[1], b[0]))  # reveal (faces the opening)
        bm.faces.new((a[2], b[2], b[3], a[3]))  # back (inside the wall)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for l in f.loops:
            x, y, z = l.vert.co
            l[uv].uv = (math.atan2(x, y) * R / 0.8 + y * 0.3, z / 0.8)
    return obj_from_bm(bm, "Window_Frame", coll, mat, bevel=0.012)


def build_mullions(coll, mat):
    bm = bmesh.new()
    rw, rd = 0.026, 0.035
    rc = R + T * 0.45
    for sx in (-1.11, -0.37, 0.37, 1.11):
        top = SPRING + AH * math.sqrt(max(1 - (sx / W) ** 2, 0)) + 0.02
        h0, h1 = SILL - 0.02, top
        c = [cyl(sx - rw, h0, rc - rd), cyl(sx + rw, h0, rc - rd), cyl(sx + rw, h0, rc + rd), cyl(sx - rw, h0, rc + rd)]
        c += [cyl(sx - rw, h1, rc - rd), cyl(sx + rw, h1, rc - rd), cyl(sx + rw, h1, rc + rd), cyl(sx - rw, h1, rc + rd)]
        box_between(bm, c)
    for hy in (1.55, SPRING, SPRING + 0.85):
        sw = W if hy <= SPRING else W * math.sqrt(max(1 - ((hy - SPRING) / AH) ** 2, 0))
        sw += 0.02
        steps = 16
        prev = None
        for i in range(steps + 1):
            s = -sw + 2 * sw * i / steps
            q = [bm.verts.new(cyl(s, hy - rw, rc - rd)), bm.verts.new(cyl(s, hy + rw, rc - rd)),
                 bm.verts.new(cyl(s, hy + rw, rc + rd)), bm.verts.new(cyl(s, hy - rw, rc + rd))]
            if prev is None:
                bm.faces.new(list(reversed(q)))
            else:
                for k in range(4):
                    bm.faces.new((prev[k], prev[(k + 1) % 4], q[(k + 1) % 4], q[k]))
            prev = q
        bm.faces.new(prev)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return obj_from_bm(bm, "Window_Mullions", coll, mat, bevel=0.008)


def build_glass(coll, mat):
    bm = bmesh.new()
    rg = R + T * 0.45 + 0.04
    ds, dh = 0.08, 0.08
    verts = {}

    def v(i, j):
        if (i, j) not in verts:
            verts[(i, j)] = bm.verts.new(cyl(-W - 0.1 + i * ds, SILL - 0.1 + j * dh, rg))
        return verts[(i, j)]

    ni = int((2 * W + 0.2) / ds) + 1
    nj = int((SPRING + AH - SILL + 0.2) / dh) + 1
    for i in range(ni):
        for j in range(nj):
            s = -W - 0.1 + (i + 0.5) * ds
            h = SILL - 0.1 + (j + 0.5) * dh
            if inside_opening(s, h, W + 0.09) or (abs(s) <= W + 0.09 and SILL - 0.09 <= h <= SPRING):
                bm.faces.new((v(i, j), v(i, j + 1), v(i + 1, j + 1), v(i + 1, j)))
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for l in f.loops:
            x, y, z = l.vert.co
            l[uv].uv = ((math.atan2(x, y) * R + W) / (2 * W), (z - SILL) / (SPRING + AH - SILL))
    return obj_from_bm(bm, "Window_Glass", coll, mat)


def build_sill(coll, mat):
    bm = bmesh.new()
    steps = 24
    s0, s1 = -W - 0.22, W + 0.22
    z0, z1 = SILL - 0.07, SILL - 0.005
    prev = None
    for i in range(steps + 1):
        s = s0 + (s1 - s0) * i / steps
        q = [bm.verts.new(cyl(s, z0, R - 0.34)), bm.verts.new(cyl(s, z1, R - 0.34)),
             bm.verts.new(cyl(s, z1, R + 0.02)), bm.verts.new(cyl(s, z0, R + 0.02))]
        if prev is None:
            bm.faces.new(list(reversed(q)))
        else:
            for k in range(4):
                bm.faces.new((prev[k], prev[(k + 1) % 4], q[(k + 1) % 4], q[k]))
        prev = q
    bm.faces.new(prev)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for l in f.loops:
            x, y, z = l.vert.co
            l[uv].uv = (x / 0.8, y / 0.8 + z)
    return obj_from_bm(bm, "Window_Sill", coll, mat, bevel=0.012)


def build_floor(coll, mat):
    bm = bmesh.new()
    seg = 96
    c = bm.verts.new((0, 0, 0))
    ring = [bm.verts.new(((R + 0.05) * math.sin(2 * math.pi * i / seg), (R + 0.05) * math.cos(2 * math.pi * i / seg), 0)) for i in range(seg)]
    for i in range(seg):
        bm.faces.new((c, ring[(i + 1) % seg], ring[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for f in bm.faces:
        if f.normal.z < 0:
            f.normal_flip()
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for l in f.loops:
            x, y, _ = l.vert.co
            l[uv].uv = (x / 1.6, y / 1.6)
    return obj_from_bm(bm, "Room_Floor", coll, mat)


def build_roof(coll, mat_in, mat_out):
    seg = 96
    bm = bmesh.new()
    rings = []
    rows = 8
    for k in range(rows + 1):
        t = k / rows
        r = (R + 0.02) * (1 - t) + 0.05 * t
        z = H + (APEX - H) * t
        rings.append([bm.verts.new((r * math.sin(2 * math.pi * i / seg), r * math.cos(2 * math.pi * i / seg), z)) for i in range(seg)])
    for k in range(rows):
        for i in range(seg):
            j = (i + 1) % seg
            bm.faces.new((rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]))
    top = bm.verts.new((0, 0, APEX))
    for i in range(seg):
        bm.faces.new((rings[-1][i], rings[-1][(i + 1) % seg], top))
    # normals point down/inward (seen from inside the room)
    for f in bm.faces:
        if f.normal.z > 0:
            f.normal_flip()
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for l in f.loops:
            x, y, z = l.vert.co
            l[uv].uv = (math.atan2(x, y) * 2.0, math.hypot(x, y) / 1.2)
    ceiling = obj_from_bm(bm, "Room_Ceiling", coll, mat_in, smooth_angle=0)

    # Outer roof skin (seen from the roof views): metal sheet, slightly above.
    bm = bmesh.new()
    rings = []
    for k in range(rows + 1):
        t = k / rows
        r = (R + T + 0.18) * (1 - t) + 0.06 * t
        z = H + 0.12 + (APEX - H) * t
        rings.append([bm.verts.new((r * math.sin(2 * math.pi * i / seg), r * math.cos(2 * math.pi * i / seg), z)) for i in range(seg)])
    for k in range(rows):
        for i in range(seg):
            j = (i + 1) % seg
            bm.faces.new((rings[k][i], rings[k + 1][i], rings[k + 1][j], rings[k][j]))
    top = bm.verts.new((0, 0, APEX + 0.12))
    for i in range(seg):
        bm.faces.new((rings[-1][i], top, rings[-1][(i + 1) % seg]))
    for f in bm.faces:
        if f.normal.z < 0:
            f.normal_flip()
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for l in f.loops:
            x, y, z = l.vert.co
            l[uv].uv = (math.atan2(x, y) * 3.0, math.hypot(x, y) / 1.0)
    roof = obj_from_bm(bm, "Roof_Outer", coll, mat_out, smooth_angle=0)
    return ceiling, roof


def slant_beam(bm, a, r0, z0, r1, z1, w, d):
    """Beam from (r0,z0) to (r1,z1) at azimuth a, width w, depth d below the line."""
    ca, sa = math.cos(a), math.sin(a)
    radial = Vector((sa, ca, 0))
    side = Vector((ca, -sa, 0))
    p0 = radial * r0 + Vector((0, 0, z0))
    p1 = radial * r1 + Vector((0, 0, z1))
    along = (p1 - p0).normalized()
    down = side.cross(along).normalized()
    if down.z > 0:
        down = -down
    corners = []
    for p in (p0, p1):
        corners += [p - side * w / 2, p + side * w / 2, p + side * w / 2 + down * d, p - side * w / 2 + down * d]
    v = [bm.verts.new(c) for c in corners]
    for f in [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]:
        bm.faces.new([v[i] for i in f])


def build_structure(coll, mat):
    bm = bmesh.new()
    # Rafters
    for i in range(12):
        a = 2 * math.pi * (i + 0.5) / 12
        slant_beam(bm, a, R - 0.02, H, 0.25, APEX - 0.15, 0.1, 0.14)
    # Wall posts (skip the window)
    for i in range(12):
        a = 2 * math.pi * (i + 0.5) / 12
        s = a * R if a <= math.pi else (a - 2 * math.pi) * R
        if abs(s) < W + 0.3:
            continue
        slant_beam(bm, a, R - 0.01, 0.0, R - 0.01, H, 0.12, 0.1)
    # Ring beam at the wall top and a lower chair rail, as segmented curved beams
    for (z0, z1, depth) in ((H - 0.24, H, 0.16), (0.0, 0.14, 0.04)):
        seg = 72
        prev = None
        for i in range(seg + 1):
            a = 2 * math.pi * i / seg
            ca, sa = math.cos(a), math.sin(a)
            q = [bm.verts.new(((R - depth) * sa, (R - depth) * ca, z0)), bm.verts.new(((R - depth) * sa, (R - depth) * ca, z1)),
                 bm.verts.new((R * sa, R * ca, z1)), bm.verts.new((R * sa, R * ca, z0))]
            if prev is not None:
                for k in range(4):
                    bm.faces.new((prev[k], prev[(k + 1) % 4], q[(k + 1) % 4], q[k]))
            prev = q
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        for l in f.loops:
            x, y, z = l.vert.co
            if abs(n.z) > 0.6:
                l[uv].uv = (x / 0.7, y / 0.7)
            else:
                l[uv].uv = ((x + y) / 0.7, z / 0.7)
    return obj_from_bm(bm, "Room_Beams", coll, mat, bevel=0.01)


def build_hatch_and_ladder(coll, wood, iron):
    # Hatch on the south roof slope.
    a = math.pi            # south
    r_mid = 1.75
    slope_z = lambda r: H + (R - r) / R * (APEX - H)
    bm = bmesh.new()
    slant_beam(bm, a, r_mid + 0.45, slope_z(r_mid + 0.45) - 0.02, r_mid - 0.45, slope_z(r_mid - 0.45) - 0.02, 0.9, 0.05)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for l in f.loops:
            x, y, z = l.vert.co
            l[uv].uv = (x / 0.6, (y + z) / 0.6)
    hatch = obj_from_bm(bm, "Roof_Hatch", coll, wood, bevel=0.008)

    # Ladder: two rails + rungs, leaning against the south wall up to the hatch.
    bm = bmesh.new()
    bottom_r, top_r = R - 0.45, r_mid + 0.2
    top_z = slope_z(top_r) - 0.1
    for side in (-0.24, 0.24):
        ca, sa = math.cos(a), math.sin(a)
        off = Vector((ca, -sa, 0)) * side
        p0 = Vector((sa * bottom_r, ca * bottom_r, 0)) + off
        p1 = Vector((sa * top_r, ca * top_r, top_z)) + off
        along = (p1 - p0).normalized()
        sidev = Vector((ca, -sa, 0))
        fwd = sidev.cross(along).normalized()
        w, d = 0.045, 0.07
        corners = []
        for p in (p0, p1):
            corners += [p - sidev * w / 2 - fwd * d / 2, p + sidev * w / 2 - fwd * d / 2, p + sidev * w / 2 + fwd * d / 2, p - sidev * w / 2 + fwd * d / 2]
        v = [bm.verts.new(c) for c in corners]
        for f in [(0, 1, 2, 3), (7, 6, 5, 4), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)]:
            bm.faces.new([v[i] for i in f])
    rails = obj_from_bm(bm, "Ladder", coll, wood, bevel=0.01)
    rungs = bpy.data.meshes.new("Ladder_Rungs")
    bm = bmesh.new()
    n_rungs = int(top_z / 0.3)
    for k in range(1, n_rungs):
        t = k / n_rungs
        r = bottom_r + (top_r - bottom_r) * t
        z = top_z * t
        c = Vector((math.sin(a) * r, math.cos(a) * r, z))
        geom = bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=0.019, radius2=0.019, depth=0.5)
        rot = __import__("mathutils").Matrix.Rotation(math.pi / 2, 4, "Y")
        bmesh.ops.transform(bm, matrix=rot, verts=geom["verts"])
        bmesh.ops.translate(bm, vec=c, verts=geom["verts"])
    bm.to_mesh(rungs)
    bm.free()
    ro = bpy.data.objects.new("Ladder_Rungs", rungs)
    coll.objects.link(ro)
    rungs.materials.append(iron)
    for p in rungs.polygons:
        p.use_smooth = True
    return hatch, rails, ro


def run():
    coll = collection()
    m_wall = material("M_WallPlanks", (0.45, 0.28, 0.18))
    m_floor = material("M_FloorPlanks", (0.4, 0.26, 0.16))
    m_beam = material("M_Beams", (0.3, 0.18, 0.11))
    m_frame = material("M_WindowFrame", (0.36, 0.22, 0.14))
    m_iron = material("M_Iron", (0.09, 0.08, 0.1))
    m_glass = material("M_Glass", (0.6, 0.7, 0.9))
    m_roof = material("M_RoofMetal", (0.22, 0.24, 0.3))
    out = [
        build_walls(coll, m_wall),
        build_frame(coll, m_frame),
        build_mullions(coll, m_iron),
        build_glass(coll, m_glass),
        build_sill(coll, m_frame),
        build_floor(coll, m_floor),
        *build_roof(coll, m_beam, m_roof),
        build_structure(coll, m_beam),
        *build_hatch_and_ladder(coll, m_beam, m_iron),
    ]
    return {o.name: (len(o.data.polygons), tuple(round(d, 2) for d in o.dimensions)) for o in out}


if __name__ == "__main__":
    print(run())
