# Queen City — generic main battle tank (original design). Forward = -Y (glTF +Z). Turret and barrel are named groups.
import bpy, math, os, sys
OUT = sys.argv[-1]
bpy.ops.wm.read_factory_settings(use_empty=True)
def mat(n, c, m=0.2, r=0.7, e=None):
    x = bpy.data.materials.new(n); x.use_nodes = True; b = x.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Metallic'].default_value = m; b.inputs['Roughness'].default_value = r
    if e: b.inputs['Emission Color'].default_value = (*e, 1); b.inputs['Emission Strength'].default_value = 2
    return x
GREEN = mat('Paint', (0.22, 0.26, 0.16)); DARK = mat('Trim', (0.05, 0.05, 0.05), 0.3, 0.8); STEEL = mat('Chrome', (0.3, 0.3, 0.3), 0.8, 0.4)
LF = mat('LightF', (1, 0.95, 0.8), 0, 0.2, (1, 0.95, 0.8)); LR = mat('LightR', (0.8, 0.05, 0.05), 0, 0.3, (1, 0.05, 0.05))
def box(s, l, m, parent, bev=0.04, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=l, rotation=rot); o = bpy.context.active_object; o.scale = s; bpy.ops.object.transform_apply(scale=True)
    if bev: b = o.modifiers.new('b', 'BEVEL'); b.width = bev; b.segments = 2; bpy.ops.object.modifier_apply(modifier='b')
    o.data.materials.append(m); keep(o, parent); return o
def cyl(r, d, l, m, parent, rot=(0, math.pi / 2, 0), v=16):
    bpy.ops.mesh.primitive_cylinder_add(vertices=v, radius=r, depth=d, location=l, rotation=rot); o = bpy.context.active_object; o.data.materials.append(m); keep(o, parent)
    for p in o.data.polygons: p.use_smooth = True
    return o
def keep(o, parent):
    # parts are authored in world coordinates: keep them in place under their (moved) parent
    bpy.context.view_layer.update(); mw = o.matrix_world.copy(); o.parent = parent; o.matrix_world = mw
root = bpy.data.objects.new('Tank', None); bpy.context.collection.objects.link(root)
L, Wd = 7.4, 3.5
# hull with sloped glacis
box((Wd - 0.9, L * 0.92, 0.75), (0, 0.1, 1.15), GREEN, root, 0.08)
box((Wd - 1.0, 1.4, 0.5), (0, -L / 2 + 0.9, 1.05), GREEN, root, 0.06, rot=(0.45, 0, 0))
box((Wd - 1.0, 0.8, 0.5), (0, L / 2 - 0.3, 1.2), GREEN, root, 0.05)
for sx in (-1, 1):
    # track guards / skirts
    box((0.55, L, 0.12), (sx * (Wd / 2 - 0.25), 0, 1.38), GREEN, root, 0.03)
    box((0.08, L * 0.95, 0.55), (sx * (Wd / 2 - 0.02), 0, 1.05), GREEN, root, 0.02)
    # tracks + road wheels
    box((0.5, L * 0.98, 0.9), (sx * (Wd / 2 - 0.3), 0, 0.5), DARK, root, 0.18)
    for k in range(7):
        cyl(0.36, 0.42, (sx * (Wd / 2 - 0.3), -L / 2 + 0.75 + k * (L - 1.5) / 6, 0.45), STEEL, root)
    cyl(0.32, 0.42, (sx * (Wd / 2 - 0.3), -L / 2 + 0.25, 0.75), STEEL, root); cyl(0.32, 0.42, (sx * (Wd / 2 - 0.3), L / 2 - 0.25, 0.75), STEEL, root)
    box((0.22, 0.06, 0.12), (sx * 0.9, -L / 2 + 0.25, 1.2), LF, root, 0.02)
    box((0.2, 0.05, 0.1), (sx * 0.9, L / 2 + 0.11, 1.25), LR, root, 0.02)
# turret group (pivot at turret ring)
tur = bpy.data.objects.new('turret', None); bpy.context.collection.objects.link(tur); tur.location = (0, 0.4, 1.55); tur.parent = root
box((2.3, 2.8, 0.7), (0, 0.4, 1.9), GREEN, tur, 0.15)
box((1.9, 0.9, 0.55), (0, 2.0, 1.88), GREEN, tur, 0.1)
box((0.5, 0.5, 0.25), (0.55, 0.9, 2.35), GREEN, tur, 0.05); cyl(0.28, 0.12, (-0.55, 0.9, 2.3), GREEN, tur, rot=(0, 0, 0))
cyl(0.03, 1.2, (-0.8, 1.8, 2.9), STEEL, tur, rot=(0, 0, 0))
box((0.35, 0.5, 0.25), (0, -0.95, 1.85), GREEN, tur, 0.05)  # mantlet
# barrel group (child of turret, pivot at trunnion)
bar = bpy.data.objects.new('barrel', None); bpy.context.collection.objects.link(bar); bar.location = (0, -1.0, 1.85); bar.parent = tur
cyl(0.11, 4.2, (0, -3.2, 1.85), GREEN, bar, rot=(math.pi / 2, 0, 0))
cyl(0.16, 0.6, (0, -3.0, 1.85), GREEN, bar, rot=(math.pi / 2, 0, 0))
cyl(0.14, 0.35, (0, -5.15, 1.85), DARK, bar, rot=(math.pi / 2, 0, 0))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, 'car_tank.glb'), export_format='GLB', use_selection=True, export_apply=True)
print('tank', sum(len(o.data.polygons) for o in bpy.data.objects if o.type == 'MESH'))
