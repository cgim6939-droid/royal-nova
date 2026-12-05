"""
카지노 3D 모델을 만들어 client/public/models/*.glb 로 내보낸다.

실행 (Blender 창 없이):
  blender -b --factory-startup --python tools/blender/build_models.py
미리보기 이미지도 만들려면 뒤에 `-- --preview` 를 붙인다 (tools/blender/previews/*.png).

규칙
- 모든 모델은 원점이 바닥 중심, 단위는 미터. 게임 크기는 shared/world.ts 의 TABLES 와 같다.
- 주사위 면 배치는 shared/dice.ts 의 FACE_AXES 와 같아야 한다 (glTF +Y=1, +X=2, +Z=3).
  Blender 좌표로는 +Z:1, -Z:6, +X:2, -X:5, -Y:3, +Y:4 (glTF 로 내보낼 때 Y-up 으로 바뀜).
- 식보 테이블에는 트레이를 넣지 않는다 (트레이는 물리와 크기가 같아야 해서 코드가 그린다).
"""

import math
import os
import sys
import json

import bpy
import bmesh
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(ROOT, "client", "public", "models")
PREVIEW_DIR = os.path.join(HERE, "previews")
PREVIEW = "--preview" in sys.argv

TABLE_TOP_Y = 0.9  # shared/dice.ts 와 같음: 펠트 윗면이 이 높이 바로 아래

# 게임별 크기와 펠트 색 (shared/world.ts, client/src/scene/world.ts 와 같음)
CARD_TABLES = {
    "blackjack": (3.0, 2.0, "#1f6b4f"),
    "baccarat": (3.2, 2.0, "#6b1f2e"),
    "holdem": (3.4, 2.2, "#1f6b4f"),
    "craps": (3.6, 2.0, "#1f5f7a"),
    "hilo": (2.2, 1.4, "#2a4d7a"),
    "keno": (2.2, 1.4, "#4a2a7a"),
    "mines": (2.2, 1.4, "#2a2a2a"),
    "sicbo": (2.4, 1.6, "#7a1f2b"),
}


# ───────── 기본 도구 ─────────

def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    _mats.clear()  # 이전 장면의 재질은 지워졌으니 캐시도 비운다


def hex_rgba(h, a=1.0):
    h = h.lstrip("#")
    srgb = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    lin = [c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb]
    return (*lin, a)


_mats = {}


def material(name, color, rough=0.5, metal=0.0, emit=None, emit_strength=0.0):
    key = (name, color, rough, metal, emit, emit_strength)
    if key in _mats:
        return _mats[key]
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = next(n for n in m.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = hex_rgba(color)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if emit:
        bsdf.inputs["Emission Color"].default_value = hex_rgba(emit)
        bsdf.inputs["Emission Strength"].default_value = emit_strength
    _mats[key] = m
    return m


def obj_from_bm(name, bm, mat=None, parent=None):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if mat:
        ob.data.materials.append(mat)
    if parent:
        ob.parent = parent
    for p in ob.data.polygons:
        p.use_smooth = True
    return ob


def add_bevel(ob, width, segments=3, limit_angle=50):
    mod = ob.modifiers.new("Bevel", "BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(limit_angle)
    mod.harden_normals = False
    # 부드러운 셰이딩 + 평평한 면은 각지게
    ws = ob.modifiers.new("Smooth", "WEIGHTED_NORMAL")
    ws.keep_sharp = True
    return mod


def rounded_rect_bm(w, d, r, z0, h, segments=10):
    """바닥 z0, 높이 h, 모서리 반지름 r 의 둥근 직사각형 기둥"""
    bm = bmesh.new()
    r = min(r, w / 2 - 1e-3, d / 2 - 1e-3)
    pts = []
    for cx, cy, a0 in ((w / 2 - r, d / 2 - r, 0), (-w / 2 + r, d / 2 - r, 90), (-w / 2 + r, -d / 2 + r, 180), (w / 2 - r, -d / 2 + r, 270)):
        for i in range(segments + 1):
            a = math.radians(a0 + 90 * i / segments)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    bottom = [bm.verts.new((x, y, z0)) for x, y in pts]
    top = [bm.verts.new((x, y, z0 + h)) for x, y in pts]
    bm.faces.new(list(reversed(bottom)))
    bm.faces.new(top)
    n = len(pts)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((bottom[i], bottom[j], top[j], top[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return bm


def cylinder_bm(r_bottom, r_top, z0, h, segments=48):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segments, radius1=r_bottom, radius2=r_top, depth=h)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, z0 + h / 2))
    return bm


def torus_bm(R, r, z, major=64, minor=12):
    bm = bmesh.new()
    verts = []
    for i in range(major):
        a = 2 * math.pi * i / major
        ring = []
        for j in range(minor):
            b = 2 * math.pi * j / minor
            x = (R + r * math.cos(b)) * math.cos(a)
            y = (R + r * math.cos(b)) * math.sin(a)
            ring.append(bm.verts.new((x, y, z + r * math.sin(b))))
        verts.append(ring)
    for i in range(major):
        for j in range(minor):
            a, b = verts[i][j], verts[(i + 1) % major][j]
            c, d = verts[(i + 1) % major][(j + 1) % minor], verts[i][(j + 1) % minor]
            bm.faces.new((a, b, c, d))
    return bm


def boolean_cut(ob, cutter):
    mod = ob.modifiers.new("Cut", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.solver = "EXACT"
    mod.object = cutter
    cutter.hide_render = True
    cutter.hide_viewport = True
    # 베벨보다 먼저 자르면 구멍 테두리는 또렷하게 남는다
    ob.modifiers.move(len(ob.modifiers) - 1, 0)
    return mod


def empty(name):
    e = bpy.data.objects.new(name, None)
    bpy.context.scene.collection.objects.link(e)
    return e


def export(name, root):
    """root 와 그 자식들만 GLB 로 내보낸다"""
    bpy.ops.object.select_all(action="DESELECT")
    stack = [root]
    while stack:
        o = stack.pop()
        if not o.hide_render:
            o.select_set(True)
        stack.extend(o.children)
    path = os.path.join(OUT, f"{name}.glb")
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True, export_apply=True, export_yup=True,
    )
    print(f"exported {name} → {os.path.relpath(path, ROOT)} ({os.path.getsize(path) // 1024} KB)")
    if PREVIEW:
        preview(name, root)


# ───────── 미리보기 렌더 ─────────

def preview(name, root):
    os.makedirs(PREVIEW_DIR, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE"
    scene.render.resolution_x, scene.render.resolution_y = 640, 420
    scene.render.film_transparent = False
    world = scene.world or bpy.data.worlds.new("W")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = hex_rgba("#efebe4")
    bg.inputs["Strength"].default_value = 1.0

    # 크기에 맞춰 카메라 배치
    pts = []
    stack = [root]
    while stack:
        o = stack.pop()
        stack.extend(o.children)
        if o.type == "MESH" and not o.hide_render:
            pts += [o.matrix_world @ Vector(c) for c in o.bound_box]
    lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
    hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
    center = (lo + hi) / 2
    size = (hi - lo).length

    cam_data = bpy.data.cameras.new("PreviewCam")
    cam = bpy.data.objects.new("PreviewCam", cam_data)
    scene.collection.objects.link(cam)
    cam.location = center + Vector((0.55, -1.0, 0.65)).normalized() * size * 1.25
    cam.rotation_euler = (center - cam.location).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam

    sun_data = bpy.data.lights.new("PreviewSun", "SUN")
    sun_data.energy = 3.5
    sun = bpy.data.objects.new("PreviewSun", sun_data)
    scene.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(45), math.radians(10), math.radians(30))

    floor = obj_from_bm("PreviewFloor", rounded_rect_bm(size * 4, size * 4, 0.01, -0.01, 0.01), material("PFloor", "#e9e4dc", 0.6))

    scene.render.filepath = os.path.join(PREVIEW_DIR, f"{name}.png")
    bpy.ops.render.render(write_still=True)
    for o in (cam, sun, floor):
        bpy.data.objects.remove(o, do_unlink=True)


# ───────── 주사위 ─────────

PIP_LAYOUT = {
    1: [(0, 0)],
    2: [(-1, -1), (1, 1)],
    3: [(-1, -1), (0, 0), (1, 1)],
    4: [(-1, -1), (1, -1), (-1, 1), (1, 1)],
    5: [(-1, -1), (1, -1), (0, 0), (-1, 1), (1, 1)],
    6: [(-1, -1), (1, -1), (-1, 0), (1, 0), (-1, 1), (1, 1)],
}
# Blender 축 → 눈 (glTF/three 로 바뀌면 shared/dice.ts 의 FACE_AXES 와 같아진다)
FACES = {
    1: (Vector((0, 0, 1)), Vector((1, 0, 0))),
    6: (Vector((0, 0, -1)), Vector((1, 0, 0))),
    2: (Vector((1, 0, 0)), Vector((0, 1, 0))),
    5: (Vector((-1, 0, 0)), Vector((0, 1, 0))),
    3: (Vector((0, -1, 0)), Vector((1, 0, 0))),
    4: (Vector((0, 1, 0)), Vector((1, 0, 0))),
}


def build_die():
    reset()
    ivory = material("DieIvory", "#f7f4ec", rough=0.25)
    red = material("PipRed", "#c8283a", rough=0.35)
    black = material("PipBlack", "#1d1d1f", rough=0.35)

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    # 모서리를 메시에서 직접 둥글린다 (물리의 roundCuboid 와 비슷한 느낌)
    bmesh.ops.bevel(bm, geom=list(bm.edges) + list(bm.verts), offset=0.09, segments=5, profile=0.5, affect="EDGES", clamp_overlap=True)
    die = obj_from_bm("die", bm, ivory)
    die.data.materials.append(red)
    die.data.materials.append(black)

    # 눈 구멍: 구 여러 개를 하나로 합친 커터 (재질이 잘린 면으로 옮겨감)
    cbm = bmesh.new()
    pip_r = 0.095
    for value, (n, u) in FACES.items():
        v = n.cross(u)
        spacing = 0.26
        mat_index = 1 if value in (1, 4) else 2
        r = pip_r * (1.45 if value == 1 else 1.0)
        for a, b in PIP_LAYOUT[value]:
            center = n * (0.5 + r * 0.45) + u * (a * spacing) + v * (b * spacing)
            sphere = bmesh.ops.create_uvsphere(cbm, u_segments=20, v_segments=12, radius=r)
            bmesh.ops.translate(cbm, verts=sphere["verts"], vec=center)
            faces = {f for vert in sphere["verts"] for f in vert.link_faces}
            for f in faces:
                f.material_index = mat_index
    cutter = obj_from_bm("die_pips", cbm)
    cutter.data.materials.append(ivory)
    cutter.data.materials.append(red)
    cutter.data.materials.append(black)

    boolean_cut(die, cutter)
    die.modifiers.new("Smooth", "WEIGHTED_NORMAL").keep_sharp = True
    root = empty("die_root")
    die.parent = root
    cutter.parent = root
    export("die", root)


# ───────── 테이블 ─────────

def card_table(name, w, d, felt_hex, parent):
    """가죽 팔걸이 + 원목 몸체 + 금장 받침. 펠트 윗면이 TABLE_TOP_Y 바로 아래에 온다."""
    leather = material("Leather", "#3a2a22", rough=0.55)
    wood = material("Wood", "#8a5a3b", rough=0.4)
    dark = material("Base", "#2b2b2e", rough=0.35, metal=0.25)
    gold = material("Gold", "#c9a24a", rough=0.22, metal=1.0)
    felt = material("Felt", felt_hex, rough=0.95)

    r = min(w, d) * 0.45
    felt_top = TABLE_TOP_Y - 0.004
    rail = 0.16  # 팔걸이 폭

    # 받침
    obj_from_bm(f"{name}_foot", cylinder_bm(0.48, 0.42, 0.0, 0.05), dark, parent)
    obj_from_bm(f"{name}_column", cylinder_bm(0.2, 0.26, 0.05, 0.66, 40), dark, parent)
    obj_from_bm(f"{name}_ring", torus_bm(0.235, 0.018, 0.16), gold, parent)
    obj_from_bm(f"{name}_ring2", torus_bm(0.27, 0.015, 0.68), gold, parent)

    # 원목 몸체 (테이블 가장자리 띠)
    body = obj_from_bm(f"{name}_body", rounded_rect_bm(w - 0.04, d - 0.04, r - 0.02, 0.7, felt_top - 0.03 - 0.7, 14), wood, parent)
    add_bevel(body, 0.015)

    # 펠트 (안쪽)
    felt_ob = obj_from_bm(f"{name}_felt", rounded_rect_bm(w - rail * 2 + 0.04, d - rail * 2 + 0.04, r - rail + 0.02, felt_top - 0.03, 0.03, 14), felt, parent)

    # 가죽 팔걸이: 바깥 둥근 판에서 안쪽을 도려낸 고리
    rail_ob = obj_from_bm(f"{name}_rail", rounded_rect_bm(w, d, r, felt_top - 0.03, 0.085, 16), leather, parent)
    hole = obj_from_bm(f"{name}_rail_hole", rounded_rect_bm(w - rail * 2, d - rail * 2, r - rail, felt_top - 0.1, 0.3, 16), None, parent)
    boolean_cut(rail_ob, hole)
    add_bevel(rail_ob, 0.035, segments=4, limit_angle=30)

    # 팔걸이 안쪽 금장 라인
    trim = obj_from_bm(f"{name}_trim", rounded_rect_bm(w - rail * 2 + 0.02, d - rail * 2 + 0.02, r - rail + 0.01, felt_top - 0.004, 0.006, 16), gold, parent)
    trim_hole = obj_from_bm(f"{name}_trim_hole", rounded_rect_bm(w - rail * 2 - 0.02, d - rail * 2 - 0.02, r - rail - 0.01, felt_top - 0.1, 0.3, 16), None, parent)
    boolean_cut(trim, trim_hole)
    return felt_ob


def build_card_tables():
    for game, (w, d, felt) in CARD_TABLES.items():
        reset()
        root = empty(f"{game}_root")
        card_table(game, w, d, felt, root)
        if game == "craps":
            # 크랩스: 주사위가 튕기는 높은 벽
            wall = material("CrapsWall", "#2b2b2e", rough=0.4)
            inner = obj_from_bm("craps_wall", rounded_rect_bm(w - 0.3, d - 0.3, min(w, d) * 0.3, TABLE_TOP_Y - 0.03, 0.22, 12), wall, root)
            cut = obj_from_bm("craps_wall_hole", rounded_rect_bm(w - 0.42, d - 0.42, min(w, d) * 0.26, TABLE_TOP_Y - 0.1, 0.5, 12), None, root)
            boolean_cut(inner, cut)
            add_bevel(inner, 0.01)
        export(game, root)


def build_roulette():
    reset()
    w, d = 3.2, 2.2
    root = empty("roulette_root")
    card_table("roulette", w, d, "#1f6b4f", root)

    wood = material("Wood", "#8a5a3b", rough=0.4)
    dark_wood = material("DarkWood", "#4a2e1f", rough=0.35)
    gold = material("Gold", "#c9a24a", rough=0.22, metal=1.0)
    red = material("PocketRed", "#b8232f", rough=0.4)
    black = material("PocketBlack", "#1d1d1f", rough=0.4)
    green = material("PocketGreen", "#1f7a4a", rough=0.4)

    base_z = TABLE_TOP_Y - 0.004
    wheel_x = -w / 2 + 0.75
    bowl = obj_from_bm("roulette_bowl", cylinder_bm(0.56, 0.58, base_z, 0.12, 64), dark_wood, root)
    bowl.location.x = wheel_x
    add_bevel(bowl, 0.02)
    track = obj_from_bm("roulette_track", torus_bm(0.5, 0.025, base_z + 0.12, 64, 10), wood, root)
    track.location.x = wheel_x

    # 회전하는 휠 머리 (이름 'wheel' — 코드에서 돌린다)
    wheel = empty("wheel")
    wheel.parent = root
    wheel.location = (wheel_x, 0, base_z + 0.09)

    order = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26]
    reds = {1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36}
    n = len(order)
    pocket_ring = bmesh.new()
    for i, num in enumerate(order):
        a0 = 2 * math.pi * i / n
        a1 = 2 * math.pi * (i + 1) / n
        r_in, r_out = 0.26, 0.42
        vs = [
            pocket_ring.verts.new((r_in * math.cos(a0), r_in * math.sin(a0), 0)),
            pocket_ring.verts.new((r_out * math.cos(a0), r_out * math.sin(a0), 0.02)),
            pocket_ring.verts.new((r_out * math.cos(a1), r_out * math.sin(a1), 0.02)),
            pocket_ring.verts.new((r_in * math.cos(a1), r_in * math.sin(a1), 0)),
        ]
        f = pocket_ring.faces.new(vs)
        f.material_index = 2 if num == 0 else (0 if num in reds else 1)
    ring = obj_from_bm("wheel_pockets", pocket_ring, red, wheel)
    ring.data.materials.append(black)
    ring.data.materials.append(green)
    for p in ring.data.polygons:
        p.use_smooth = False

    # 칸막이
    for i in range(n):
        a = 2 * math.pi * i / n
        sep = bmesh.new()
        bmesh.ops.create_cube(sep, size=1.0)
        bmesh.ops.scale(sep, vec=(0.16, 0.006, 0.03), verts=sep.verts)
        bmesh.ops.translate(sep, vec=(0.34, 0, 0.02), verts=sep.verts)
        bmesh.ops.rotate(sep, cent=(0, 0, 0), matrix=__import__("mathutils").Matrix.Rotation(a, 3, "Z"), verts=sep.verts)
        obj_from_bm(f"wheel_sep_{i}", sep, gold, wheel)

    cone = obj_from_bm("wheel_cone", cylinder_bm(0.27, 0.08, -0.01, 0.07, 48), wood, wheel)
    add_bevel(cone, 0.01)
    obj_from_bm("wheel_turret", cylinder_bm(0.03, 0.012, 0.06, 0.12, 24), gold, wheel)
    for k in range(4):
        arm = bmesh.new()
        bmesh.ops.create_cube(arm, size=1.0)
        bmesh.ops.scale(arm, vec=(0.16, 0.012, 0.012), verts=arm.verts)
        bmesh.ops.translate(arm, vec=(0.08, 0, 0.14), verts=arm.verts)
        bmesh.ops.rotate(arm, cent=(0, 0, 0), matrix=__import__("mathutils").Matrix.Rotation(k * math.pi / 2, 3, "Z"), verts=arm.verts)
        obj_from_bm(f"wheel_arm_{k}", arm, gold, wheel)
        knob = cylinder_bm(0.018, 0.018, 0.13, 0.02, 16)
        bmesh.ops.translate(knob, vec=(0.17 * math.cos(k * math.pi / 2), 0.17 * math.sin(k * math.pi / 2), 0), verts=knob.verts)
        obj_from_bm(f"wheel_knob_{k}", knob, gold, wheel)

    export("roulette", root)


def build_slots():
    reset()
    root = empty("slots_root")
    shell = material("SlotShell", "#f7f5f0", rough=0.35)
    trim = material("SlotTrim", "#2b2b2e", rough=0.3, metal=0.3)
    gold = material("Gold", "#c9a24a", rough=0.22, metal=1.0)
    glass = material("SlotGlass", "#0e1116", rough=0.08, emit="#26324a", emit_strength=0.6)
    reel = material("Reel", "#fbfaf7", rough=0.5, emit="#ffffff", emit_strength=0.25)
    topper_colors = ["#e8604c", "#4c9be8", "#5cc98a", "#e8b84c", "#a66be0"]
    knob_mat = material("Knob", "#d04437", rough=0.25)

    n = 5
    for i in range(n):
        x = (i - (n - 1) / 2) * 1.15
        m = empty(f"slot_{i}")
        m.parent = root
        m.location.x = x
        base = obj_from_bm(f"slot_{i}_base", rounded_rect_bm(0.84, 0.74, 0.08, 0.0, 0.12, 8), trim, m)
        add_bevel(base, 0.01)
        body = obj_from_bm(f"slot_{i}_body", rounded_rect_bm(0.8, 0.7, 0.1, 0.12, 1.5, 10), shell, m)
        add_bevel(body, 0.03, segments=4)
        # 화면 테두리와 유리
        frame = obj_from_bm(f"slot_{i}_frame", rounded_rect_bm(0.66, 0.04, 0.015, 1.0, 0.5, 4), trim, m)
        frame.location.y = -0.35
        screen = obj_from_bm(f"slot_{i}_screen", rounded_rect_bm(0.6, 0.02, 0.01, 1.03, 0.44, 4), glass, m)
        screen.location.y = -0.372
        # 릴 3개 (유리 안에 보이도록 살짝 앞)
        for k in range(3):
            rb = bmesh.new()
            bmesh.ops.create_cone(rb, cap_ends=True, segments=32, radius1=0.15, radius2=0.15, depth=0.16)
            bmesh.ops.rotate(rb, cent=(0, 0, 0), matrix=__import__("mathutils").Matrix.Rotation(math.pi / 2, 3, "Y"), verts=rb.verts)
            bmesh.ops.translate(rb, vec=((k - 1) * 0.18, -0.24, 1.25), verts=rb.verts)
            obj_from_bm(f"slot_{i}_reel_{k}", rb, reel, m)
        # 버튼 선반
        shelf = obj_from_bm(f"slot_{i}_shelf", rounded_rect_bm(0.8, 0.22, 0.03, 0.82, 0.06, 4), trim, m)
        shelf.location.y = -0.42
        for k in range(3):
            btn = cylinder_bm(0.035, 0.035, 0.88, 0.02, 20)
            bmesh.ops.translate(btn, vec=((k - 1) * 0.16, -0.45, 0), verts=btn.verts)
            obj_from_bm(f"slot_{i}_btn_{k}", btn, material(f"Btn{k}", ["#5cc98a", "#e8b84c", "#d04437"][k], 0.3, emit=["#5cc98a", "#e8b84c", "#d04437"][k], emit_strength=0.4), m)
        # 상단 조명
        top = obj_from_bm(f"slot_{i}_topper", rounded_rect_bm(0.72, 0.6, 0.12, 1.62, 0.2, 10), material(f"Topper{i}", topper_colors[i], 0.3, emit=topper_colors[i], emit_strength=1.2), m)
        add_bevel(top, 0.04, segments=4)
        # 레버
        lever = cylinder_bm(0.018, 0.018, 0.95, 0.42, 16)
        bmesh.ops.translate(lever, vec=(0.46, 0, 0), verts=lever.verts)
        obj_from_bm(f"slot_{i}_lever", lever, gold, m)
        hinge = cylinder_bm(0.045, 0.045, 0.92, 0.07, 20)
        bmesh.ops.translate(hinge, vec=(0.43, 0, 0), verts=hinge.verts)
        obj_from_bm(f"slot_{i}_hinge", hinge, trim, m)
        knob = bmesh.new()
        bmesh.ops.create_uvsphere(knob, u_segments=20, v_segments=12, radius=0.055)
        bmesh.ops.translate(knob, vec=(0.46, 0, 1.4), verts=knob.verts)
        obj_from_bm(f"slot_{i}_knob", knob, knob_mat, m)
    export("slots", root)


def write_manifest():
    names = sorted(f[:-4] for f in os.listdir(OUT) if f.endswith(".glb"))
    with open(os.path.join(OUT, "manifest.json"), "w", encoding="utf-8") as fp:
        json.dump({"models": names}, fp, indent=2)
        fp.write("\n")
    print("manifest:", names)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    build_die()
    build_card_tables()
    build_roulette()
    build_slots()
    write_manifest()
