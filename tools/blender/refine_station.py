"""Apply the release room layout to the Station scene before exporting station.glb.

Run against the untouched station.blend with Blender's --background --python.
The script exports the revised Station scene and leaves the source .blend intact.
"""
import bpy
import bmesh
import math
import runpy
import sys
from pathlib import Path
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]


def roof_passage(scene, fixtures):
    # Cut the same shaft through the ceiling, roof skin and deck. Bisecting
    # keeps the original UVs on the open roof and ceiling meshes.
    for name in ("Room_Ceiling", "Roof_Outer", "Roof_Deck", "Room_Beams"):
        obj = scene.objects[name]
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        world, local = obj.matrix_world, obj.matrix_world.inverted()
        for axis, coordinate in ((0, -0.39), (0, 0.39), (1, -1.44), (1, -0.62), (2, 4.1)):
            p, n = Vector(), Vector()
            p[axis], n[axis] = coordinate, 1
            bmesh.ops.bisect_plane(
                bm, geom=list(bm.verts) + list(bm.edges) + list(bm.faces),
                dist=0.00001, plane_co=local @ p, plane_no=world.to_3x3().transposed() @ n,
            )
        faces = []
        for face in bm.faces:
            x, y, z = world @ face.calc_center_median()
            if abs(x) < 0.389 and -1.439 < y < -0.621 and z > 4.101:
                faces.append(face)
        bmesh.ops.delete(bm, geom=faces, context="FACES")
        bm.to_mesh(obj.data)
        bm.free()

    for name in ("Ladder", "Ladder_Rungs"):
        ladder = scene.objects[name]
        world, local = ladder.matrix_world, ladder.matrix_world.inverted()
        for vertex in ladder.data.vertices:
            p = world @ vertex.co
            rise = p.z / 4.0
            p.y += rise * 0.80
            p.z *= 1.36
            vertex.co = local @ p
        ladder.data.update()

    hatch = scene.objects["Roof_Hatch"]
    points = [hatch.matrix_world @ Vector(corner) for corner in hatch.bound_box]
    center = sum(points, Vector()) / len(points)
    hatch.matrix_world = (Matrix.Translation((0, -1.44, 5.81))
                          @ Matrix.Rotation(math.radians(62), 4, "X")
                          @ Matrix.Translation(-center) @ hatch.matrix_world)
    for side in (-1, 1):
        rail = fixtures["beveled_box"](
            f"Roof_Hatch_Rail_{side}", (0.06, 0.82, 0.14),
            hatch.users_collection[0], hatch.data.materials[0], 0.012,
        )
        rail.location = (0.41 * side, -1.03, 5.49)


def run():
    bpy.context.window.scene = bpy.data.scenes["Station"]
    scene = bpy.context.scene
    # Give the radio and the spectrum display separate sightlines from the chair.
    desk = scene.objects["Desk"]
    desk.matrix_world = Matrix.Diagonal((1.40, 1, 1, 1)) @ desk.matrix_world
    scene.objects["KettleMug"].location.x = -0.66
    scene.objects["Scan_Monitor"].location.x = 0.76
    scene.objects["Armillary"].location.x = 0.87
    scene.objects["Armillary"].location.y = 1.86
    scene.objects["Lantern_R"].location.x = 0.90
    scene.objects["Lantern_R"].location.y = 2.51
    surface = scene.objects["Corkboard_Surface"]
    frame = scene.objects["Corkboard"]
    board_transform = (Matrix.Translation((2.30, -0.39, 1.57))
                       @ Matrix.Rotation(math.pi / 2, 4, "Z")
                       @ Matrix.Diagonal((0.84, 1, 0.84, 1)))
    board_move = board_transform @ surface.matrix_world.inverted()
    frame.matrix_world = board_move @ frame.matrix_world
    surface.matrix_world = board_transform
    # A flat frame needs standoffs to meet the round wall.
    fixtures = runpy.run_path(str(ROOT / "tools/blender/build_fixtures.py"))
    roof_passage(scene, fixtures)
    backing = fixtures["beveled_box"](
        "Corkboard_Back", (0.027, 1.055, 0.695),
        frame.users_collection[0], frame.data.materials[0], 0.005,
    )
    backing.location = (2.307, -0.39, 1.57)
    for index, y in enumerate((-0.74, -0.04)):
        wall_x = math.sqrt(2.7 ** 2 - y ** 2) + 0.02
        length = wall_x - 2.315
        mount = fixtures["beveled_box"](
            f"Corkboard_Mount_{index}", (length, 0.12, 0.09),
            frame.users_collection[0], frame.data.materials[0], 0.012,
        )
        mount.location = (2.315 + length / 2, y, 1.57)
    # A shallow wall shelf and an existing station lantern light the sleeping nook.
    shelf = fixtures["beveled_box"]("Bedside_Shelf", (0.42, 0.30, 0.045),
                                    frame.users_collection[0], frame.data.materials[0], 0.012)
    shelf.location = (2.34, -0.96, 1.11)
    bracket = fixtures["beveled_box"]("Bedside_Bracket", (0.37, 0.07, 0.115),
                                      frame.users_collection[0], frame.data.materials[0], 0.012)
    bracket.location = (2.38, -0.96, 1.04)
    lantern = scene.objects["Lantern_L"].copy()
    lantern.name = "Lantern_Bedside"
    frame.users_collection[0].objects.link(lantern)
    lantern.location = (2.29, -0.96, 1.135)
    scene.objects["VP_Corkboard"].location = (1.20, -0.39, 1.55)
    scene.objects["VP_Corkboard_Target"].location = (2.30, -0.39, 1.57)

    bed = scene.objects["Bed"]
    bed.location.x, bed.location.y = (1.48, -1.19)
    bpy.context.view_layer.update()
    finish_names = {
        "blanket": "M_BedQuilt", "board": "M_BedFrame", "support": "M_BedFrame",
        "down": "M_BedFrame", "mattress": "M_BedCotton", "pillow": "M_BedPillow",
    }
    finishes = {}
    for fabric in bed.children_recursive:
        if fabric.type != "MESH":
            continue
        key = finish_names.get(fabric.name.split("_")[0])
        if not key:
            continue
        if key not in finishes:
            material = fabric.data.materials[0].copy()
            material.name = key
            finishes[key] = material
        fabric.data.materials[0] = finishes[key]
        if key == "M_BedQuilt":
            quilt = bpy.data.images.get("StationQuilt") or bpy.data.images.load(str(ROOT / "art/blender/textures/Rug_Plaid.png"))
            quilt.name = "StationQuilt"
            mat = finishes[key]
            node = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
            fabric_pattern = mat.node_tree.nodes.new("ShaderNodeTexImage")
            fabric_pattern.image = quilt
            mat.node_tree.links.new(fabric_pattern.outputs["Color"], node.inputs["Base Color"])
            # Planar projection in the bed's own frame keeps the weave aligned with the fabric.
            uv = fabric.data.uv_layers.active
            bed_from_fabric = bed.matrix_world.inverted() @ fabric.matrix_world
            for loop in fabric.data.loops:
                point = bed_from_fabric @ fabric.data.vertices[loop.vertex_index].co
                uv.data[loop.index].uv = ((point.x + 4.7) * 0.17, (point.z + 4.7) * 0.17)

    output = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else str(ROOT / "public/models/station.glb")
    print(runpy.run_path(str(ROOT / "tools/blender/export_station.py"))["run"](output))


if __name__ == "__main__":
    run()
