"""
Lost Signals - export the Station scene to public/models/station.glb (quiet) and
validate it. Run inside Blender via BlenderMCP:
    import runpy; runpy.run_path(r"C:\\games\\lost-signals\\tools\\blender\\export_station.py")["run"]()
"""
import bpy, os, io, json, struct, contextlib, logging
from mathutils import Vector

OUT = r"C:\games\lost-signals\public\models\station.glb"


def lamp_bulb():
    lamp = bpy.data.objects.get("DeskLamp")
    if not lamp:
        return None
    pts = []
    for o in [lamp] + list(lamp.children_recursive):
        if o.type == "MESH":
            pts += [o.matrix_world @ v.co for v in o.data.vertices]
    zmax = max(p.z for p in pts)
    shade = [p for p in pts if p.z > zmax - 0.2]
    return sum(shade, Vector()) / len(shade) - Vector((0, 0, 0.06))


def validate(path):
    b = open(path, "rb").read()
    n = struct.unpack("<I", b[12:16])[0]
    j = json.loads(b[20:20 + n])
    bad = [i for i, t in enumerate(j.get("textures", [])) if "source" not in t and "EXT_texture_webp" not in t.get("extensions", {})]
    names = [nd.get("name", "") for nd in j["nodes"]]
    markers = sorted(n for n in names if n.startswith(("VP_", "Light_", "Anchor_")))
    return {"mb": round(len(b) / 1e6, 2), "textures": len(j.get("textures", [])), "bad_textures": bad,
            "meshes": len(j.get("meshes", [])), "markers": markers}


TEX_MAX = 1024
TEX_MAX_BY_PREFIX = {"wood_planks": 2048, "raw_plank_wall": 2048}


def texture_budget():
    """Downscale oversized textures in memory before export (sources stay full size on disk)."""
    done = []
    for img in bpy.data.images:
        if not img.users or "emissive" in img.name:
            continue
        # Packed FBX textures can still be lazy when the blend is opened headlessly.
        if not img.has_data and (img.packed_file or img.filepath):
            img.pixels[:1]
        if not img.has_data or img.size[0] == 0:
            continue
        cap = next((v for k, v in TEX_MAX_BY_PREFIX.items() if img.name.startswith(k)), TEX_MAX)
        if max(img.size) > cap:
            f = cap / max(img.size)
            img.scale(max(1, int(img.size[0] * f)), max(1, int(img.size[1] * f)))
            done.append(img.name)
    return done


def run(output=OUT):
    texture_budget()
    lb = bpy.data.objects.get("Light_DeskLamp")
    b = None if (lb and lb.get("manual")) else lamp_bulb()
    if b is not None and lb:
        lb.location = b
    glass = bpy.data.objects.get("Window_Glass")
    if glass:
        glass.hide_viewport = False
        glass.hide_render = False
    logging.getLogger().setLevel(logging.ERROR)
    for name in list(logging.root.manager.loggerDict):
        logging.getLogger(name).setLevel(logging.ERROR)
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(buf):
        bpy.ops.export_scene.gltf(
            filepath=output, export_format="GLB", use_active_scene=True, use_visible=False,
            export_cameras=False, export_lights=False, export_apply=True, export_extras=True,
            export_image_format="WEBP", export_image_quality=80,
            export_draco_mesh_compression_enable=True, export_draco_mesh_compression_level=6,
            export_yup=True)
    warnings = sorted({l.strip() for l in buf.getvalue().splitlines() if "WARNING" in l and "More than one shader node" not in l})
    res = validate(output)
    res["warnings"] = warnings
    return res
